import { useEffect, useMemo, useRef, useState } from 'react';
import { HORIZON_MIN, remaining, shiftStats, type Band, type Forecast, type TimeStats } from '../model/forecast';
import { windChillF } from '../model/stats';
import { mins, num, pct, temp, THIN } from '../fmt';
import { minuteTicks } from './StatsScreen';
import { GEAR_LABELS, PART_SPECS, PARTS, type Conditions, type PartId } from '../model/params';
import type { AdviceResult } from '../advice/client';
import { fmtTemp, fmtWind, fromF, fromMph, tempUnit, toF, toMph, windUnit, type UnitSystem } from '../services';
import { Icon, Seg, Switch, fmtRange, urgencyOf, useNarrow } from './bits';
import { LowPolyFigure, tempColor } from './LowPolyFigure';

export interface PartView { part: PartId; impair: Band; frost: Band; impairStats: TimeStats; frostStats: TimeStats }

export function partViews(fc: Forecast, elapsedMin: number): Record<PartId, PartView> {
  const out = {} as Record<PartId, PartView>;
  for (const p of PARTS) {
    out[p] = {
      part: p,
      impair: remaining(fc.parts[p].impair, elapsedMin),
      frost: remaining(fc.parts[p].frost, elapsedMin),
      impairStats: shiftStats(fc.parts[p].impairStats, elapsedMin),
      frostStats: shiftStats(fc.parts[p].frostStats, elapsedMin),
    };
  }
  return out;
}

interface Props {
  fc: Forecast;
  views: Record<PartId, PartView>;
  conditions: Conditions;
  setConditions: (c: Conditions) => void;
  units: UnitSystem;
  elapsedMin: number;
  outside: boolean;
  onToggleOutside: () => void;
  advice: AdviceResult | null;
  adviceLoading: boolean;
  onSpeak: () => void;
  onShare: () => void;
  onWeather: () => void;
  weatherNote: string;
  perfusionMult: number;
  onOpenPart: (p: PartId) => void;
  pending: boolean;
}

export function ForecastScreen(p: Props) {
  const { views, conditions: c, units } = p;
  const soonest = useMemo(() => soonestEvent(views), [views]);

  const wc = windChillF(toF(c.airC), toMph(c.windMs));
  const frostiness = isFinite(soonest.frost.band.lo) ? Math.max(0.15, Math.min(0.85, 1 - soonest.frost.band.lo / 120)) : 0.12;
  const set = (patch: Partial<Conditions>) => p.setConditions({ ...c, ...patch });

  return (
    <div className="grid forecast-grid">
      <section className="slab strong hero reveal span-all" style={{ ['--frostiness' as string]: frostiness }} aria-live="polite">
        <div className="eyebrow">
          {p.outside ? `Outside for ${fmtClock(p.elapsedMin)}` : 'If you head out now'} · {temp(c.airC, units, 0)}, wind {fmtWind(c.windMs, units)}{THIN}{windUnit(units)}
          {wc.defined && <> · NWS wind chill {temp(fromF(wc.value), units, 1)}</>}
        </div>
        {isFinite(soonest.band.lo) ? (
          <h2 className="headline">
            {soonest.kind === 'impair' ? 'Clumsy hands' : `${PART_SPECS[soonest.part].label}: frostbite risk`}{' '}
            {soonest.band.lo <= 0 ? 'likely ' : 'in '}
            <span className={`range ${soonest.kind === 'impair' ? 'impair' : ''}`}>{fmtRange(soonest.band)}</span>
          </h2>
        ) : (
          <h2 className="headline">No risk forecast in the next 4 hours</h2>
        )}
        <p className="sub">
          {soonest.kind === 'impair' && isFinite(soonest.frost.band.lo)
            ? <>Frostbite risk ({PART_SPECS[soonest.frost.part].label.toLowerCase()}) follows in {fmtRange(soonest.frost.band)}. </>
            : null}
          Ranges cover the middle 80% (P10–P90) of {p.fc.runs} simulated people{p.perfusionMult !== 1 ? `, tuned by your hand checks (perfusion ×${num(p.perfusionMult, 2)})` : ''}.
        </p>
        {isFinite(soonest.stats.p50) && (
          <div className="hero-stats">
            <Stat k="Median (P50)" v={`${mins(soonest.stats.p50)}${THIN}min`} sub={`95% CI ${mins(soonest.stats.ci50[0])}–${mins(soonest.stats.ci50[1])}`} />
            <Stat k="P10 – P90" v={`${mins(soonest.stats.p10)}–${mins(soonest.stats.p90)}${THIN}min`} sub={`IQR ${mins(soonest.stats.p25)}–${mins(soonest.stats.p75)}`} />
            <Stat k="Reach it ≤ 4 h" v={pct(soonest.stats.reached / soonest.stats.n)} sub={`${soonest.stats.reached} of ${soonest.stats.n} runs`} />
            {p.outside && <Stat k="Fingers now (P50)" v={temp(p.fc.parts.hands.curve.mid[Math.min(HORIZON_MIN, Math.round(p.elapsedMin))], units)} sub={`P10–P90 ${temp(p.fc.parts.hands.curve.lo[Math.min(HORIZON_MIN, Math.round(p.elapsedMin))], units)} – ${temp(p.fc.parts.hands.curve.hi[Math.min(HORIZON_MIN, Math.round(p.elapsedMin))], units)}`} />}
          </div>
        )}
        <div className="hero-meta">
          {p.fc.runs} runs × 4 parts · Δt {p.fc.meta.dtSec}{THIN}s · computed in {num(p.fc.meta.computeMs, 0)}{THIN}ms{p.pending ? ' · updating' : ''}
        </div>
        <div className="hero-actions">
          <button className={`btn ${p.outside ? 'ghost' : 'primary'}`} onClick={p.onToggleOutside}>
            <Icon name="door" /> {p.outside ? "I'm back inside" : "I'm heading out"}
          </button>
          <button className="btn ghost" onClick={p.onShare}><Icon name="share" /> Share my forecast</button>
        </div>
      </section>

      <section className="slab reveal" style={{ animationDelay: '60ms' }}>
        <h2>Each body part <span className="hint">P50 min (P10–P90) · tap for stats</span></h2>
        <BodyMap views={views} onOpen={p.onOpenPart} fc={p.fc} units={units} nowMin={p.outside ? p.elapsedMin : null} />
      </section>

      <section className="slab reveal" style={{ animationDelay: '120ms' }}>
        <h2>Conditions <span className="hint">{p.weatherNote}</span></h2>
        <Controls c={c} set={set} units={units} onWeather={p.onWeather} />
      </section>

      <section className="slab reveal timeline" style={{ animationDelay: '180ms' }}>
        <h2>Timeline <span className="hint">shaded = middle 80%, tick = median</span></h2>
        <Timeline views={views} />
      </section>

      <section className="slab reveal curve" style={{ animationDelay: '240ms' }}>
        <h2>Finger skin temperature <span className="hint">forecast from when you step out</span></h2>
        <HandCurve fc={p.fc} elapsedMin={p.outside ? p.elapsedMin : null} units={units} />
      </section>

      <section className="slab reveal advice span-all" style={{ animationDelay: '300ms' }}>
        <h2>What to do</h2>
        {p.advice ? (
          <>
            <p className="text">{p.advice.text}</p>
            <p className="why">{p.advice.reason}</p>
            <div className="meta">
              <span className={`chip ${p.advice.source === 'claude' ? 'ok' : ''}`}>
                {p.advice.source === 'claude' ? 'Picked by Claude · passed checker' : 'On-device advice'}
              </span>
              {p.advice.fallbackWhy && <span>{p.advice.fallbackWhy}</span>}
              {p.adviceLoading && <span>Updating…</span>}
              <button className="btn ghost small" onClick={p.onSpeak}><Icon name="speak" /> Read aloud</button>
            </div>
          </>
        ) : <p className="why">Working out advice…</p>}
        <p className="notice" style={{ marginTop: 16 }}>
          FrostCast is a screening aid, not clinically validated, and it never diagnoses. If skin turns white, grey or waxy, or stays numb after rewarming, get medical help.
        </p>
      </section>
    </div>
  );
}

/** The headline event: clumsy hands if they come first, else the earliest frostbite risk. */
export function soonestEvent(views: Record<PartId, PartView>) {
  let best: { part: PartId; kind: 'impair' | 'frost'; band: Band; stats: TimeStats } | null = null;
  for (const part of PARTS) {
    const f = views[part].frost;
    if (!best || f.lo < best.band.lo) best = { part, kind: 'frost', band: f, stats: views[part].frostStats };
  }
  const hands = views.hands.impair;
  if (best && hands.lo < best.band.lo) return { part: 'hands' as PartId, kind: 'impair' as const, band: hands, stats: views.hands.impairStats, frost: best };
  return { ...best!, frost: best! };
}

/** Median skin temperature and its color for each part at a minute since stepping out. */
export function skinAt(fc: Forecast, minute: number) {
  const ti = Math.max(0, Math.min(HORIZON_MIN, Math.round(minute)));
  const skin = Object.fromEntries(PARTS.map((p) => [p, fc.parts[p].curve.mid[ti]])) as Record<PartId, number>;
  const colors = Object.fromEntries(PARTS.map((p) => [p, tempColor(skin[p], PART_SPECS[p].impairC)])) as Record<PartId, [number, number, number]>;
  return { ti, skin, colors };
}

export function fmtClock(min: number) {
  const s = Math.floor(min * 60);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
}

const SCRUB_MAX = 120;

function BodyMap({ views, onOpen, fc, units, nowMin }: {
  views: Record<PartId, PartView>; onOpen: (p: PartId) => void; fc: Forecast; units: UnitSystem; nowMin: number | null;
}) {
  const urg = Object.fromEntries(PARTS.map((p) => [p, urgencyOf(views[p].impair.lo, views[p].frost.lo)])) as Record<PartId, ReturnType<typeof urgencyOf>>;
  // Scrub time, in minutes since stepping out. Follows "now" while you're outside unless you grab it.
  const [scrub, setScrub] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const raf = useRef(0);
  const t = Math.min(SCRUB_MAX, Math.max(0, scrub ?? (nowMin != null ? nowMin : 30)));
  const ti = Math.round(t);
  useEffect(() => {
    if (!playing) return;
    const t0 = performance.now(), from = 0, dur = 6000;
    const step = (now: number) => {
      const f = Math.min(1, (now - t0) / dur);
      setScrub(from + (SCRUB_MAX - from) * (1 - Math.pow(1 - f, 2)));
      if (f < 1) raf.current = requestAnimationFrame(step); else setPlaying(false);
    };
    raf.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf.current);
  }, [playing]);
  const { skin, colors } = skinAt(fc, ti);
  const labels = Object.fromEntries(PARTS.map((p) => [p, `${PART_SPECS[p].label} skin ${temp(skin[p], units)} at ${ti} min`])) as Record<PartId, string>;
  const card = (part: PartId) => {
    const v = views[part];
    const u = urg[part];
    return (
      <button type="button" className={`part-card ${u === 'act' ? 'alert' : ''}`} key={part} onClick={() => onOpen(part)}
        aria-label={`${PART_SPECS[part].label}: open statistics`}>
        <div className="name">
          {PART_SPECS[part].label}
          <span className={`chip ${u === 'act' ? 'warn' : u === 'calm' ? 'ok' : ''}`}>{u === 'act' ? 'Act now' : u === 'watch' ? 'Watch' : 'OK'}</span>
        </div>
        <div className="row impair"><span>{cap(PART_SPECS[part].impairLabel)}</span><b>{fmtP50(v.impairStats)}{isFinite(v.impair.lo) && <span className="num-sub">{fmtRange(v.impair)}</span>}</b></div>
        <div className="row frost"><span>Frostbite risk</span><b>{fmtP50(v.frostStats)}{isFinite(v.frost.lo) && <span className="num-sub">{fmtRange(v.frost)}</span>}</b></div>
        <div className="row skin"><span>Skin</span><b><i className="swatch" style={{ background: `rgb(${colors[part].map(Math.round).join(',')})` }} />{temp(skin[part], units)}</b></div>
      </button>
    );
  };
  return (
    <>
      <div className="bodymap">
        <div className="col">{card('ears')}{card('hands')}</div>
        <div className="figure"><LowPolyFigure colors={colors} labels={labels} onPick={onOpen} /></div>
        <div className="col">{card('nose')}{card('feet')}</div>
        <div className="scrub-block">
          <div className="scrubber">
            <button type="button" className="btn ghost small" onClick={() => { if (playing) setPlaying(false); else { setScrub(0); setPlaying(true); } }} aria-label={playing ? 'Stop' : 'Play the first two hours'}>
              <Icon name={playing ? 'stop' : 'play'} />
            </button>
            <label className="scrub-track">
              <span className="sr-only">Minutes outside</span>
              <input type="range" min={0} max={SCRUB_MAX} step={1} value={ti}
                onChange={(e) => { setPlaying(false); setScrub(+e.target.value); }} />
            </label>
            <span className="scrub-val mono">{ti}{THIN}min{nowMin != null && Math.abs(ti - nowMin) < 0.5 ? ' · now' : ''}</span>
          </div>
          <div className="temp-legend" aria-hidden="true">
            <i />
            <div><span>warm</span><span>numb / clumsy</span><span>near freezing</span><span>frostbite risk</span></div>
          </div>
        </div>
      </div>
      <p className="footnote" style={{ marginTop: 12 }}>
        Drag or play to see the median simulated person's skin temperature, minute by minute since stepping out. Colors are relative to each part's own threshold.
      </p>
    </>
  );
}

const fmtP50 = (t: TimeStats) => (isFinite(t.p50) ? (t.p50 <= 0 ? 'now' : `${mins(t.p50)}${THIN}min`) : `>240${THIN}min`);

function Stat({ k, v, sub }: { k: string; v: string; sub?: string }) {
  return <div className="kpi"><div className="k">{k}</div><div className="v">{v}</div>{sub && <div className="s">{sub}</div>}</div>;
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

function axisMax(values: number[]) {
  const finite = values.filter(isFinite);
  const m = finite.length ? Math.max(...finite) : 60;
  for (const step of [30, 60, 90, 120, 180, 240]) if (m <= step) return step;
  return HORIZON_MIN;
}

function Timeline({ views }: { views: Record<PartId, PartView> }) {
  const max = axisMax(PARTS.flatMap((p) => [views[p].impair.hi, views[p].frost.hi, views[p].frost.lo, views[p].impair.lo]));
  const narrow = useNarrow();
  const W = narrow ? 380 : 640, L = 62, R = 34, rowH = 38, top = 8;
  const H = top + rowH * PARTS.length + 26;
  const x = (m: number) => L + (Math.min(m, max) / max) * (W - L - R);
  const ticks = minuteTicks(max);
  const bandRect = (b: Band, y: number, fill: string, stroke: string, key: string) => {
    if (!isFinite(b.lo)) return null;
    const x0 = x(b.lo), x1 = isFinite(b.hi) ? x(b.hi) : W - R;
    return (
      <g key={key}>
        <rect x={x0} y={y} width={Math.max(3, x1 - x0)} height={12} rx={3} fill={fill} />
        {isFinite(b.mid) && b.mid <= max && <rect x={x(b.mid) - 1.5} y={y - 3} width={3} height={18} rx={1.5} fill={stroke} />}
      </g>
    );
  };
  return (
    <>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Timeline of forecast ranges for each body part">
        <g className="axis">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={x(t)} x2={x(t)} y1={top} y2={H - 22} stroke="rgba(11,36,66,.1)" />
              <text x={x(t)} y={H - 6} textAnchor="middle">{t}{t === max ? `${THIN}min` : ''}</text>
            </g>
          ))}
        </g>
        {PARTS.map((p, i) => {
          const y = top + i * rowH;
          return (
            <g key={p}>
              <text className="label" x={0} y={y + 22}>{PART_SPECS[p].label}</text>
              {bandRect(views[p].impair, y + 6, 'rgba(29,99,176,.32)', 'var(--glacier)', 'i')}
              {bandRect(views[p].frost, y + 20, 'rgba(224,83,58,.32)', 'var(--frost-ink)', 'f')}
              {!isFinite(views[p].frost.lo) && <text x={W - R} y={y + 30} textAnchor="end" style={{ font: '11px var(--mono)', fill: 'var(--ink-3)' }}>no frostbite risk ≤ 4 h</text>}
            </g>
          );
        })}
      </svg>
      <div className="legend">
        <span><i style={{ background: 'rgba(29,99,176,.5)' }} />Clumsy hands / numbness</span>
        <span><i style={{ background: 'rgba(224,83,58,.5)' }} />Frostbite risk (skin near freezing)</span>
      </div>
    </>
  );
}

function HandCurve({ fc, elapsedMin, units }: { fc: Forecast; elapsedMin: number | null; units: UnitSystem }) {
  const { lo, mid, hi } = fc.handCurve;
  const narrow = useNarrow();
  const W = narrow ? 380 : 640, H = narrow ? 230 : 240, L = 46, R = 26, T = 12, B = 26;
  // Show until the median curve flattens out, at least 30 min.
  let span = 30;
  for (const s of [30, 60, 90, 120, 180, 240]) { span = s; if (s >= 240 || Math.abs(mid[s] - mid[Math.min(240, s + 30)]) < 0.4) break; }
  if (elapsedMin != null) span = Math.max(span, Math.min(240, Math.ceil(elapsedMin / 30) * 30 + 30));
  const yMax = 34;
  const yMin = Math.min(-5, Math.floor(Math.min(...Array.from(lo.slice(0, span + 1))) / 5) * 5);
  const x = (m: number) => L + (m / span) * (W - L - R);
  const y = (t: number) => T + ((yMax - t) / (yMax - yMin)) * (H - T - B);
  const pts = (arr: Float32Array) => Array.from({ length: span + 1 }, (_, m) => `${x(m)},${y(arr[m])}`);
  const area = `M${pts(hi).join('L')}L${pts(lo).reverse().join('L')}Z`;
  const line = `M${pts(mid).join('L')}`;
  const lbl = (c: number) => `${fmtTemp(c, units)}${THIN}${tempUnit(units)}`;
  const yTicks = [30, 20, 10, 0, -10, -20, -30].filter((t) => t <= yMax && t >= yMin);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Forecast finger skin temperature over time">
      <g className="axis">
        {yTicks.map((t) => (
          <g key={t}>
            <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="rgba(11,36,66,.08)" />
            <text x={L - 6} y={y(t) + 4} textAnchor="end">{lbl(t)}</text>
          </g>
        ))}
        {minuteTicks(span).map((m) => <text key={m} x={x(m)} y={H - 6} textAnchor="middle">{m}{m === span ? `${THIN}min` : ''}</text>)}
      </g>
      <line x1={L} x2={W - R} y1={y(15)} y2={y(15)} stroke="var(--glacier)" strokeDasharray="5 4" />
      <text x={W - R} y={y(15) - 6} textAnchor="end" style={{ font: '500 12px var(--sans)', fill: 'var(--glacier)' }}>clumsy hands ({lbl(15)})</text>
      <line x1={L} x2={W - R} y1={y(0)} y2={y(0)} stroke="var(--frost)" strokeDasharray="5 4" />
      <text x={W - R} y={y(0) - 6} textAnchor="end" style={{ font: '500 12px var(--sans)', fill: 'var(--frost-ink)' }}>freezing ({lbl(0)})</text>
      <path d={area} fill="var(--glacier)" opacity={0.2} />
      <path d={line} fill="none" stroke="var(--ink)" strokeWidth="2" strokeLinejoin="round" />
      {elapsedMin != null && elapsedMin <= span && (
        <g>
          <line x1={x(elapsedMin)} x2={x(elapsedMin)} y1={T} y2={H - B} stroke="var(--ink)" strokeWidth="1.2" />
          <circle cx={x(elapsedMin)} cy={y(mid[Math.round(elapsedMin)])} r={5} fill="var(--ink)" stroke="white" strokeWidth="2" />
          <text x={x(elapsedMin) + 6} y={T + 10} style={{ font: '500 11px var(--mono)', fill: 'var(--ink)' }}>now</text>
        </g>
      )}
    </svg>
  );
}

function Controls({ c, set, units, onWeather }: { c: Conditions; set: (p: Partial<Conditions>) => void; units: UnitSystem; onWeather: () => void }) {
  const us = units === 'us';
  const tVal = fmtTemp(c.airC, units);
  const wVal = fmtWind(c.windMs, units);
  return (
    <div>
      <div className="control">
        <div className="top"><label htmlFor="air">Air temperature</label><span className="val">{tVal}{tempUnit(units)}</span></div>
        <input id="air" type="range" min={us ? -40 : -40} max={us ? 50 : 10} step={1} value={tVal}
          onChange={(e) => set({ airC: us ? fromF(+e.target.value) : +e.target.value })} />
      </div>
      <div className="control">
        <div className="top"><label htmlFor="wind">Wind</label><span className="val">{wVal} {windUnit(units)}</span></div>
        <input id="wind" className="wind" type="range" min={0} max={us ? 50 : 80} step={1} value={wVal}
          onChange={(e) => set({ windMs: us ? fromMph(+e.target.value) : +e.target.value / 3.6 })} />
        <div className="muted mono" style={{ fontSize: 12 }}>
          {(() => { const w = windChillF(toF(c.airC), toMph(c.windMs)); return w.defined ? <>NWS wind chill {temp(fromF(w.value), units)} · </> : null; })()}
          {num(c.windMs, 1)}{THIN}m/s at 10{THIN}m → {num(c.windMs * 0.67, 1)}{THIN}m/s at face height
        </div>
      </div>
      <div className="control">
        <Switch label="Wet gloves or socks" desc="Snow, sweat or rain soaking through" checked={c.wet} onChange={(wet) => set({ wet })} />
      </div>
      <div className="control"><span className="lbl">Hands</span><Seg label="Gloves" value={c.gloves} options={GEAR_LABELS.gloves} onChange={(gloves) => set({ gloves })} /></div>
      <div className="control"><span className="lbl">Feet</span><Seg label="Boots" value={c.boots} options={GEAR_LABELS.boots} onChange={(boots) => set({ boots })} /></div>
      <div className="control"><span className="lbl">Head</span><Seg label="Headwear" value={c.headwear} options={GEAR_LABELS.headwear} onChange={(headwear) => set({ headwear })} /></div>
      <div className="control"><span className="lbl">Activity</span><Seg label="Activity" value={c.activity} options={GEAR_LABELS.activity} onChange={(activity) => set({ activity })} /></div>
      <div className="control"><button className="btn ghost small" onClick={onWeather}><Icon name="locate" /> Use weather where I am</button></div>
    </div>
  );
}
