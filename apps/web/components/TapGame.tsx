"use client";
import { useEffect, useRef, useState } from "react";
import {
  PLACEHOLDER_MAPPING,
  baselineScore,
  classifyTapRun,
  dropFraction,
  tapScore,
  updateEstimator,
  type TapRun,
} from "@frostcast/engine";
import type { AppState } from "../lib/state";

const DURATION_MS = 20_000;
type Mode = "baseline" | "check";

export function TapTab({ state, update }: { state: AppState; update: (p: Partial<AppState> | ((s: AppState) => Partial<AppState>)) => void }) {
  const [mode, setMode] = useState<Mode>("baseline");
  const [running, setRunning] = useState(false);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [left, setLeft] = useState(DURATION_MS / 1000);
  const [gloves, setGloves] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const acc = useRef({ shown: 0, taps: 0, hits: 0, start: 0 });
  const arena = useRef<HTMLDivElement>(null);
  const posRef = useRef<{ x: number; y: number } | null>(null);
  const baselineAt = useRef<number>(Date.now());

  const place = () => {
    const p = { x: 10 + Math.random() * 80, y: 12 + Math.random() * 76 };
    posRef.current = p; setPos(p); acc.current.shown++;
  };

  const finish = () => {
    setRunning(false); setPos(null); posRef.current = null;
    const a = acc.current;
    const durationMs = Math.min(DURATION_MS, Date.now() - a.start);
    const score = tapScore({ hits: a.hits, targetsShown: a.shown, durationMs });
    if (mode === "baseline") {
      update((s) => ({ baselineScores: [...s.baselineScores, score] }));
      baselineAt.current = Date.now();
      setResult(`Baseline run recorded (score ${score.toFixed(2)}). Do 4 runs indoors with your warm bare hand; the first counts as practice.`);
      return;
    }
    const run: TapRun = {
      plannedDurationMs: DURATION_MS, durationMs, targetsShown: a.shown, taps: a.taps, hits: a.hits,
      glovesOn: gloves, sameHandAsBaseline: true,
      baselineAgeMin: (Date.now() - baselineAt.current) / 60000, highMotion: false,
    };
    const q = classifyTapRun(run);
    const scores = state.baselineScores.slice(1); // first run is practice
    if (scores.length < 2) { setResult("Record at least 3 baseline runs first (the first is practice)."); return; }
    const drop = dropFraction(baselineScore(scores), score);
    const tMin = state.startedAt ? (Date.now() - state.startedAt) / 60000 : 0;
    const next = updateEstimator(state.estimator, { tMin, quality: q.quality, dropFraction: drop }, state.gear.hands, [{ fromMin: 0, env: state.env }], PLACEHOLDER_MAPPING);
    update({ estimator: next });
    const ev = next.history[next.history.length - 1]!;
    setResult(`Run quality: ${q.quality}${q.reasons.length ? ` (${q.reasons.join(" ")})` : ""}. ${ev.note} Circulation factor ${ev.multiplierBefore.toFixed(2)} to ${ev.multiplierAfter.toFixed(2)}.`);
  };

  useEffect(() => {
    if (!running) return;
    const tick = window.setInterval(() => {
      const remain = DURATION_MS - (Date.now() - acc.current.start);
      setLeft(Math.max(0, Math.ceil(remain / 1000)));
      if (remain <= 0) { window.clearInterval(tick); finish(); }
    }, 200);
    const hop = window.setInterval(() => place(), 900);
    return () => { window.clearInterval(tick); window.clearInterval(hop); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  const start = () => {
    acc.current = { shown: 0, taps: 0, hits: 0, start: Date.now() };
    setResult(null); setLeft(DURATION_MS / 1000); setRunning(true); place();
  };

  const onArenaTap = (e: React.PointerEvent) => {
    if (!running || !arena.current || !posRef.current) return;
    acc.current.taps++;
    const r = arena.current.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * 100, py = ((e.clientY - r.top) / r.height) * 100;
    const dx = ((px - posRef.current.x) / 100) * r.width, dy = ((py - posRef.current.y) / 100) * r.height;
    if (Math.hypot(dx, dy) <= 40) { acc.current.hits++; place(); }
  };

  return (
    <>
      <div className="card">
        <h2>20-second tap test</h2>
        <p className="small mute">Compares your cold-hand tapping with your own warm baseline. It adjusts the forecast; it never diagnoses. Bare hand, same hand each time.</p>
        <div className="row">
          <label>Mode
            <select value={mode} onChange={(e) => setMode(e.target.value as Mode)} disabled={running}>
              <option value="baseline">Baseline (indoors, warm)</option>
              <option value="check">Cold check (outside)</option>
            </select>
          </label>
          <label style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
            <input type="checkbox" checked={gloves} onChange={(e) => setGloves(e.target.checked)} /> Gloves on
          </label>
          <span className="pill">Baseline runs saved: {state.baselineScores.length}</span>
          <button className="ghost" onClick={() => update({ baselineScores: [] })} disabled={running}>Clear baseline</button>
        </div>
      </div>
      <div className="arena" ref={arena} onPointerDown={onArenaTap}>
        {running && pos && <div className="target" style={{ left: `${pos.x}%`, top: `${pos.y}%` }} />}
        {!running && <div className="row" style={{ height: "100%", justifyContent: "center" }}><button onClick={start}>Start</button></div>}
        {running && <div style={{ position: "absolute", top: 8, right: 12 }} className="pill">{left}s</div>}
      </div>
      {result && <div className="card"><p style={{ margin: 0 }}>{result}</p></div>}
      {state.estimator.history.length > 0 && (
        <div className="card">
          <h2>Personalization log</h2>
          <ul className="small">{state.estimator.history.map((h, i) => <li key={i}>{h.quality}: {h.note} ({h.multiplierBefore.toFixed(2)} to {h.multiplierAfter.toFixed(2)})</li>)}</ul>
          <div className="row">
            <label style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
              <input type="checkbox" checked={state.estimator.enabled} onChange={(e) => update((s) => ({ estimator: { ...s.estimator, enabled: e.target.checked } }))} /> Use personalization
            </label>
            <button className="ghost" onClick={() => update((s) => ({ estimator: { ...s.estimator, multiplier: 1, history: [] } }))}>Reset</button>
          </div>
          <p className="small mute">The tap-to-temperature mapping is a placeholder until our bench test replaces it.</p>
        </div>
      )}
    </>
  );
}
