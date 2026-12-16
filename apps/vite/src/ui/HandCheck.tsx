import { useEffect, useRef, useState } from 'react';
import { PRACTICE_ROUNDS, ROUND_MS, scoreDrop, scoreSession, type TapEvent, type TapScore, type TapSession, type TapTarget } from '../tap/scoring';
import type { EstimatorUpdate } from '../model/estimator';
import { NUDGE, TAP_MAP } from '../model/estimator';
import { histogram, welch } from '../model/stats';
import { num, pct, temp, THIN } from '../fmt';
import { Icon } from './bits';
import { GRID, LegendKey, SURFACE } from './chart';
import type { UnitSystem } from '../services';

const TARGET_R = 28; // px; 56 px targets are bigger than Apple's 44 pt minimum
const TARGET_TTL = 1400; // ms before an untapped target jumps

interface Props {
  practiceRounds: number;
  baseline: { score: TapScore; sessionId: string } | null;
  sessions: TapSession[];
  checks: (EstimatorUpdate & { at: number; sessionId: string })[];
  elapsedMin: number;
  outside: boolean;
  units: UnitSystem;
  onFinish: (s: TapSession, score: TapScore) => EstimatorUpdate | null;
  onResetBaseline: () => void;
}

type Phase = 'idle' | 'countdown' | 'running' | 'result' | 'replay';

export function HandCheck(p: Props) {
  const nextKind: TapSession['kind'] = p.practiceRounds < PRACTICE_ROUNDS ? 'practice' : !p.baseline ? 'baseline' : 'check';
  const [phase, setPhase] = useState<Phase>('idle');
  const [count, setCount] = useState(3);
  const [current, setCurrent] = useState<TapTarget | null>(null);
  const [marks, setMarks] = useState<{ id: number; x: number; y: number; hit: boolean }[]>([]);
  const [elapsed, setElapsed] = useState(0);
  const [result, setResult] = useState<{ session: TapSession; score: TapScore; update: EstimatorUpdate | null } | null>(null);
  const [glovesOn, setGlovesOn] = useState(false);
  const [minutesOut, setMinutesOut] = useState<string>('');
  const arena = useRef<HTMLDivElement>(null);
  const run = useRef<{ start: number; taps: TapEvent[]; targets: TapTarget[]; current: TapTarget | null; kind: TapSession['kind']; timer?: number; jump?: number; replay?: number[] }>({ start: 0, taps: [], targets: [], current: null, kind: 'practice' });

  useEffect(() => () => stopTimers(), []);
  // Hide the floating tab bar during a round so it can't cover targets or catch a stray tap.
  useEffect(() => {
    const playing = phase === 'running' || phase === 'countdown' || phase === 'replay';
    if (playing) document.body.dataset.playing = '1';
    else delete document.body.dataset.playing;
    return () => { delete document.body.dataset.playing; };
  }, [phase]);
  useEffect(() => { if (p.outside) setMinutesOut(String(Math.round(p.elapsedMin))); }, [p.outside, Math.round(p.elapsedMin)]);

  function stopTimers() {
    const r = run.current;
    if (r.timer) cancelAnimationFrame(r.timer);
    if (r.jump) clearTimeout(r.jump);
    r.replay?.forEach(clearTimeout);
    r.replay = [];
  }

  function spawn() {
    const r = run.current;
    const el = arena.current;
    if (!el) return;
    const w = el.clientWidth, h = el.clientHeight;
    const m = TARGET_R + 14;
    const t: TapTarget = {
      id: r.targets.length,
      x: (m + Math.random() * (w - 2 * m)) / w,
      y: (m + 36 + Math.random() * (h - 2 * m - 36)) / h,
      r: TARGET_R,
      shownAt: performance.now() - r.start,
    };
    r.targets.push(t);
    r.current = t;
    setCurrent(t);
    if (r.jump) clearTimeout(r.jump);
    r.jump = window.setTimeout(spawn, TARGET_TTL);
  }

  function start() {
    stopTimers();
    setResult(null);
    setMarks([]);
    setPhase('countdown');
    setCount(3);
    arena.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    let n = 3;
    const tick = () => {
      n -= 1;
      if (n > 0) { setCount(n); window.setTimeout(tick, 700); return; }
      run.current = { start: performance.now(), taps: [], targets: [], current: null, kind: nextKind };
      setPhase('running');
      spawn();
      const loop = () => {
        const e = performance.now() - run.current.start;
        setElapsed(e);
        if (e >= ROUND_MS) { finish(ROUND_MS); return; }
        run.current.timer = requestAnimationFrame(loop);
      };
      run.current.timer = requestAnimationFrame(loop);
    };
    window.setTimeout(tick, 700);
  }

  function onPointerDown(e: React.PointerEvent) {
    if (phase !== 'running' || !arena.current) return;
    const r = run.current;
    const rect = arena.current.getBoundingClientRect();
    const px = e.clientX - rect.left, py = e.clientY - rect.top;
    const cur = r.current;
    let hit = false;
    if (cur) {
      const dx = px - cur.x * rect.width, dy = py - cur.y * rect.height;
      hit = Math.hypot(dx, dy) <= cur.r + 6;
    }
    const contact = e.pointerType === 'touch' && e.width > 1 ? Math.max(e.width, e.height) : null;
    r.taps.push({ t: performance.now() - r.start, x: px / rect.width, y: py / rect.height, hit, targetId: hit && cur ? cur.id : null, contact });
    const id = r.taps.length;
    setMarks((m) => [...m.slice(-12), { id, x: px, y: py, hit }]);
    if (hit) spawn();
  }

  function finish(durationMs: number) {
    stopTimers();
    const r = run.current;
    const session: TapSession = {
      id: `s${Date.now().toString(36)}`,
      kind: r.kind,
      startedAt: Date.now() - durationMs,
      durationMs,
      targets: r.targets,
      taps: r.taps,
      outdoorMin: r.kind === 'check' && minutesOut !== '' ? Number(minutesOut) : null,
      glovesOn,
      arenaW: arena.current?.clientWidth,
      arenaH: arena.current?.clientHeight,
    };
    const score = scoreSession(session, p.baseline?.score);
    const update = p.onFinish(session, score);
    setCurrent(null);
    setResult({ session, score, update });
    setPhase('result');
  }

  function replay(s: TapSession) {
    stopTimers();
    setPhase('replay');
    setMarks([]);
    setResult(null);
    const el = arena.current;
    const w = el?.clientWidth ?? 300, h = el?.clientHeight ?? 400;
    const timers: number[] = [];
    run.current.start = performance.now();
    for (const t of s.targets) timers.push(window.setTimeout(() => setCurrent(t), t.shownAt));
    s.taps.forEach((tap, i) => timers.push(window.setTimeout(() => {
      setMarks((m) => [...m.slice(-12), { id: i + 1, x: tap.x * w, y: tap.y * h, hit: tap.hit }]);
    }, tap.t)));
    const loop = () => {
      const e = performance.now() - run.current.start;
      setElapsed(Math.min(e, s.durationMs));
      if (e < s.durationMs) run.current.timer = requestAnimationFrame(loop);
    };
    run.current.timer = requestAnimationFrame(loop);
    timers.push(window.setTimeout(() => {
      setCurrent(null);
      // Same scoring pipeline as live runs.
      setResult({ session: s, score: scoreSession(s, p.baseline?.score), update: null });
      setPhase('result');
    }, s.durationMs + 100));
    run.current.replay = timers;
  }

  const exportData = () => {
    const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), tapMap: TAP_MAP, baseline: p.baseline, sessions: p.sessions, checks: p.checks }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `frostcast-sessions-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
  };

  const roundLabel = nextKind === 'practice' ? `Practice round ${p.practiceRounds + 1} of ${PRACTICE_ROUNDS}` : nextKind === 'baseline' ? 'Warm baseline' : 'Hand check';
  const sLeft = Math.max(0, Math.ceil((ROUND_MS - elapsed) / 1000));
  const running = phase === 'running' || phase === 'replay';

  return (
    <div className="grid" style={{ gap: 16 }}>
      <section className="slab strong reveal">
        <div className="eyebrow">Hand check · 20 seconds</div>
        <h2 className="page-title">
          Your own hands check the forecast
        </h2>
        <p style={{ margin: 0, maxWidth: '60ch', color: 'var(--ink-2)' }}>
          Tap the targets as fast and accurately as you can. Indoors, with warm hands, do {PRACTICE_ROUNDS} practice rounds and then a baseline. Outside, a check that drops more than the model expected moves the forecast earlier. Only take a glove off briefly, during a warm break.
        </p>
        <div className="steps" style={{ marginTop: 16 }} aria-label="Progress">
          {Array.from({ length: PRACTICE_ROUNDS }, (_, i) => <span key={i} className={i < p.practiceRounds ? 'done' : ''} />)}
          <span className={p.baseline ? 'done' : ''} />
        </div>
        <div className="muted" style={{ fontSize: 12, marginTop: 8 }}>
          {p.practiceRounds}/{PRACTICE_ROUNDS} practice · baseline {p.baseline ? <b className="mono">{num(p.baseline.score.score, 1)}</b> : 'not set'}
        </div>
      </section>

      <div
        className="arena"
        ref={arena}
        onPointerDown={onPointerDown}
        role="application"
        aria-label="Tap game area"
      >
        {running && (
          <div className="hud">
            <span>{phase === 'replay' ? 'REPLAY' : roundLabel}</span>
            <span>{sLeft}s</span>
          </div>
        )}
        {current && running && (
          <div className="target" style={{ left: `${current.x * 100}%`, top: `${current.y * 100}%`, width: current.r * 2, height: current.r * 2 }} key={current.id} />
        )}
        {marks.map((m) => <span key={m.id} className={`tapmark ${m.hit ? 'hit' : 'miss'}`} style={{ left: m.x, top: m.y }} />)}
        {phase === 'countdown' && <div className="center"><div className="countdown">{count}</div></div>}
        {(phase === 'idle' || phase === 'result') && (
          <div className="center">
            <div style={{ display: 'grid', gap: 12, justifyItems: 'center' }}>
              <div className="round-title">{roundLabel}</div>
              {nextKind === 'check' && (
                <label className="muted" style={{ fontSize: 14 }}>
                  Minutes outside so far{' '}
                  <input className="mono" inputMode="numeric" value={minutesOut} onChange={(e) => setMinutesOut(e.target.value.replace(/[^\d]/g, ''))}
                    style={{ width: 64, padding: '6px 8px', borderRadius: 8, border: '1px solid var(--line)' }} onPointerDown={(e) => e.stopPropagation()} />
                </label>
              )}
              <label className="muted" style={{ fontSize: 14, display: 'flex', gap: 8, alignItems: 'center' }} onPointerDown={(e) => e.stopPropagation()}>
                <input type="checkbox" checked={glovesOn} onChange={(e) => setGlovesOn(e.target.checked)} /> I'm tapping with a glove on
              </label>
              <button className="btn primary" onPointerDown={(e) => e.stopPropagation()} onClick={start}><Icon name="play" /> Start</button>
            </div>
          </div>
        )}
      </div>
      {phase === 'running' && (
        <div className="row-gap">
          <div className="progress" style={{ flex: 1 }}><i style={{ width: `${(elapsed / ROUND_MS) * 100}%` }} /></div>
          <button className="btn ghost small" onClick={() => finish(performance.now() - run.current.start)}><Icon name="stop" /> Stop</button>
        </div>
      )}

      {result && <Result {...result} baseline={p.baseline} baselineSession={p.sessions.find((x) => x.id === p.baseline?.sessionId) ?? null} units={p.units} />}

      {p.checks.length > 0 && <CheckHistory checks={p.checks} units={p.units} />}

      <section className="slab reveal">
        <h2>Saved runs <span className="hint">replay runs the same scoring on saved taps</span></h2>
        {p.sessions.length === 0 ? <p className="muted">No runs yet.</p> : (
          <div className="list">
            {[...p.sessions].reverse().slice(0, 12).map((s) => {
              const sc = scoreSession(s, p.baseline?.score);
              return (
                <div className="item" key={s.id}>
                  <div className="top">
                    <span style={{ textTransform: 'capitalize', fontWeight: 500 }}>{s.kind}</span>
                    <span className={`chip ${sc.label}`}>{sc.label}</span>
                    <span className="mono">{num(sc.score, 1)}</span>
                    <span className="mono muted" style={{ fontSize: 12 }}>{pct(sc.accuracy)} · {sc.rtMedian == null ? '–' : `${num(sc.rtMedian, 0)}${THIN}ms`} median RT{s.glovesOn ? ' · glove' : ''}</span>
                    <span className="when">{new Date(s.startedAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span>
                    <button className="btn ghost small" onClick={() => replay(s)}><Icon name="play" /> Replay</button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <div className="row-gap" style={{ marginTop: 12 }}>
          <button className="btn ghost small" onClick={exportData} disabled={!p.sessions.length}>Export runs (JSON) for the bench test</button>
          {p.baseline && <button className="btn ghost small" onClick={p.onResetBaseline}>Redo baseline</button>}
        </div>
      </section>
    </div>
  );
}

function Result({ session, score, update, baseline, baselineSession, units }: {
  session: TapSession; score: TapScore; update: EstimatorUpdate | null; baseline: Props['baseline']; baselineSession: TapSession | null; units: UnitSystem;
}) {
  const drop = baseline && session.kind === 'check' ? scoreDrop(score.score, baseline.score.score) : null;
  const baseScore = baselineSession ? scoreSession(baselineSession) : null;
  const w = baseScore && session.kind === 'check' && session.id !== baselineSession?.id ? welch(score.rts, baseScore.rts) : null;
  const rtMax = 1400;
  const bins = histogram(score.rts, 0, rtMax, 14);
  const peak = Math.max(1, ...bins);
  const ms = (x: number | null) => (x == null ? '–' : `${num(x, 0)}${THIN}ms`);
  return (
    <section className="slab strong reveal" aria-live="polite">
      <h2>
        {session.kind === 'practice' ? 'Practice round' : session.kind === 'baseline' ? 'Baseline' : 'Hand check'} result
        <span className={`chip ${score.label}`}>{score.label}</span>
        <span className="hint">{num(session.durationMs / 1000, 1)}{THIN}s · {score.hits + score.misses} taps · {session.targets.length} targets</span>
      </h2>
      <div className="stats">
        <Box k="Score" v={num(score.score, 1)} sub="hits/min × accuracy" />
        <Box k="Hits / min" v={num(score.hitsPerMin, 1)} sub={`${score.hits} hits`} />
        <Box k="Accuracy" v={pct(score.accuracy)} sub={`${score.misses} misses`} />
        <Box k="Throughput" v={score.fittsTP == null ? '–' : `${num(score.fittsTP, 2)}${THIN}bit/s`} sub="Fitts, Shannon ID" />
        <Box k="Reaction mean ± SD" v={score.meanReactionMs == null ? '–' : `${num(score.meanReactionMs, 0)} ± ${num(score.rtSd, 0)}`} sub="ms, target shown → hit" />
        <Box k="Reaction median / P90" v={`${num(score.rtMedian, 0)} / ${num(score.rtP90, 0)}`} sub={`ms · CV ${score.rtCv == null ? '–' : pct(score.rtCv, 0)}`} />
        <Box k="Tap interval" v={ms(score.itiMean)} sub="mean, any tap" />
        <Box k="Miss error" v={score.missErrPx == null ? '–' : `${num(score.missErrPx, 1)}${THIN}px`} sub={`from target centre · ${score.expired} expired`} />
        {drop != null && <Box k="Score vs baseline" v={`${drop > 0 ? '−' : '+'}${num(Math.abs(drop) * 100, 1)}${THIN}%`} sub={`baseline ${num(baseline!.score.score, 1)}`} tone={drop > TAP_MAP.NOISE ? 'bad' : 'good'} />}
      </div>
      {score.rts.length > 2 && (
        <div style={{ marginTop: 16 }}>
          <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>Reaction time histogram (n{THIN}={THIN}{score.rts.length}, 100{THIN}ms bins)</div>
          <div className="hist" aria-hidden="true">{bins.map((b, i) => <i key={i} style={{ height: `${(b / peak) * 100}%` }} title={`${i * 100}–${i * 100 + 100} ms: ${b}`} />)}</div>
          <div className="hist-axis"><span>0</span><span>700</span><span>≥1400{THIN}ms</span></div>
        </div>
      )}
      {w && (
        <p className="notice" style={{ marginTop: 12 }}>
          Reaction time vs baseline: Δ = {w.diff > 0 ? '+' : ''}{num(w.diff, 0)}{THIN}ms (SE {num(w.se, 0)}), Welch t = {num(w.t, 2)}, df = {num(w.df, 1)},
          p {w.p < 0.001 ? '< 0.001' : `= ${num(w.p, 3)}`} (two-sided, normal approx.; n = {w.na} vs {w.nb}).
          {w.p < 0.05 ? (w.diff > 0 ? ' Slower than baseline beyond chance.' : ' Faster than baseline beyond chance.') : ' Not distinguishable from baseline at α = 0.05.'}
        </p>
      )}
      {score.reasons.length > 0 && <ul style={{ margin: '12px 0 0', paddingLeft: 18, color: 'var(--ink-2)' }}>{score.reasons.map((r) => <li key={r}>{r}</li>)}</ul>}
      {update && (
        <div className="notice" style={{ marginTop: 12 }}>
          <b>{update.note}</b><br />
          Model P50 finger skin at {num(session.outdoorMin ?? 0, 0)}{THIN}min: {temp(update.predictedFingerC, units)} → expected score drop {pct(update.expectedDrop)}.
          Observed {pct(update.observedDrop)}{update.impliedFingerC != null ? <> (implies ≈{THIN}{temp(update.impliedFingerC, units)})</> : null}; noise band ±{pct(TAP_MAP.NOISE, 0)}.
          Perfusion multiplier {num(update.before, 3)} → {num(update.after, 3)} (log-space nudge, weight {num(NUDGE, 2)}).
          <br /><span className="muted">Score-to-temperature mapping: {TAP_MAP.source}, slope {num(TAP_MAP.SLOPE * 100, 1)}{THIN}%/°C below {num(TAP_MAP.KNEE_C, 0)}{THIN}°C.</span>
        </div>
      )}
      {session.kind === 'check' && score.label === 'Full' && !update && (
        <p className="muted" style={{ marginBottom: 0 }}>Enter minutes outside (or tap “I'm heading out” first) so this check can move the forecast.</p>
      )}
    </section>
  );
}

function Box({ k, v, sub, tone }: { k: string; v: string; sub?: string; tone?: 'good' | 'bad' }) {
  return (
    <div className="stat">
      <div className="k">{k}</div>
      <div className="v" style={tone ? { color: tone === 'bad' ? 'var(--frost)' : 'var(--ok)' } : undefined}>{v}</div>
      {sub && <div className="muted" style={{ fontSize: 12 }}>{sub}</div>}
    </div>
  );
}

function CheckHistory({ checks, units }: { checks: Props['checks']; units: UnitSystem }) {
  const W = 1000, H = 190, L = 48, R = 30, T = 12, B = 12;
  const n = checks.length;
  const x = (i: number) => (n === 1 ? (L + W - R) / 2 : L + 30 + (i / (n - 1)) * (W - L - R - 60));
  const yMax = Math.max(0.3, ...checks.flatMap((c) => [c.observedDrop, c.expectedDrop])) + 0.05;
  const yMin = Math.min(0, ...checks.map((c) => c.observedDrop)) - 0.02;
  const y = (v: number) => T + ((yMax - v) / (yMax - yMin)) * (H - T - B);
  return (
    <section className="slab reveal">
      <h2>Hand checks so far <span className="hint">observed vs model-expected score drop</span></h2>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto' }} role="img" aria-label="Observed and expected score drop per check">
        <g className="axis">
          {[0, 0.1, 0.2, 0.3, 0.4, 0.5].filter((v) => v <= yMax && v >= yMin).map((v) => (
            <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke={GRID} /><text x={L - 6} y={y(v) + 4} textAnchor="end" style={{ font: '11px var(--mono)', fill: 'var(--ink-3)' }}>{v * 100}%</text></g>
          ))}
        </g>
        {checks.map((c, i) => (
          <g key={c.at}>
            <rect x={x(i) - 10} y={y(c.expectedDrop + TAP_MAP.NOISE)} width={20} height={y(c.expectedDrop - TAP_MAP.NOISE) - y(c.expectedDrop + TAP_MAP.NOISE)} fill="rgba(29,99,176,.15)" rx={4} />
            <line x1={x(i) - 10} x2={x(i) + 10} y1={y(c.expectedDrop)} y2={y(c.expectedDrop)} stroke="var(--glacier)" strokeWidth={2} />
            <circle cx={x(i)} cy={y(c.observedDrop)} r={5} fill={c.verdict === 'faster' ? 'var(--frost)' : c.verdict === 'slower' ? 'var(--ok)' : 'var(--ink)'} stroke={SURFACE} strokeWidth={2}><title>{`Check ${i + 1}: observed ${pct(c.observedDrop)}, expected ${pct(c.expectedDrop)}`}</title></circle>
          </g>
        ))}
      </svg>
      <div className="legend chart-legend">
        <LegendKey kind="line" color="var(--glacier)" label="Expected drop at the model's finger temperature" />
        <LegendKey kind="band" color="rgba(29,99,176,.15)" label="Noise band" />
        <LegendKey kind="dot" color="var(--frost)" label="Cooling faster" />
        <LegendKey kind="dot" color="var(--ok)" label="Slower" />
        <LegendKey kind="dot" color="var(--ink)" label="As forecast" />
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>#</th><th>When</th><th>Model finger P50</th><th>Expected drop</th><th>Observed</th><th>Multiplier</th></tr></thead>
          <tbody>
            {checks.map((c, i) => (
              <tr key={c.at}>
                <td className="num">{i + 1}</td>
                <td>{new Date(c.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</td>
                <td className="num">{temp(c.predictedFingerC, units)}</td>
                <td className="num">{pct(c.expectedDrop)}</td>
                <td className="num"><b>{pct(c.observedDrop)}</b></td>
                <td className="num">{num(c.before, 3)} → {num(c.after, 3)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="footnote">The noise band is ±{pct(TAP_MAP.NOISE, 0)}: a check inside it doesn't move your personal multiplier. Each dot is one check, oldest on the left.</p>
    </section>
  );
}
