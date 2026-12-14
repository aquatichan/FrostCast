"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  BODY_PARTS,
  GEAR_LEVELS,
  RISK_FACTORS,
  displayBand,
  fallbackAdvice,
  fallbackSummary,
  forecast,
  formatBand,
  makeDigest,
  makeScenario,
  voiceCuePlan,
  type Activity,
  type BodyPart,
  type GearLevel,
  type RiskFactor,
} from "@frostcast/engine";
import type { AppState, ValidatorEvent } from "../lib/state";

interface AdviceView {
  summary: string;
  advice: Array<{ id: string; text: string }>;
  reasoning: string | null;
  source: "llm" | "fallback";
}

const PART_LABEL: Record<BodyPart, string> = { hands: "Hands", feet: "Feet", ears: "Ears", nose: "Nose" };

export function useForecast(state: AppState) {
  return useMemo(() => {
    const scenario = makeScenario({
      env: state.env,
      gear: state.gear,
      riskFactors: state.riskFactors,
      perfusionMultiplier: state.estimator.enabled ? state.estimator.multiplier : 1,
    });
    const f = forecast(scenario);
    return { scenario, f, digest: makeDigest(f, scenario) };
  }, [state.env, state.gear, state.riskFactors, state.estimator.multiplier, state.estimator.enabled]);
}

function Trajectory({ p10, p50, p90 }: { p10: number[]; p50: number[]; p90: number[] }) {
  const W = 640, H = 200, pad = 28;
  const n = p50.length;
  const lo = Math.min(-2, ...p10), hi = Math.max(36, ...p90);
  const x = (i: number) => pad + (i / Math.max(1, n - 1)) * (W - pad * 2);
  const y = (v: number) => H - pad - ((v - lo) / (hi - lo)) * (H - pad * 2);
  const line = (a: number[]) => a.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const band = `${line(p90)}${p10.map((v, i) => `L${x(n - 1 - i).toFixed(1)},${y(p10[n - 1 - i]!).toFixed(1)}`).join("")}Z`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Hand skin temperature forecast over time">
      <path d={band} fill="#6fd0ff" opacity="0.2" />
      <path d={line(p50)} fill="none" stroke="#6fd0ff" strokeWidth="2.5" />
      {[{ t: 15, c: "#ffb454", l: "clumsy 15 °C" }, { t: 2, c: "#ff6b6b", l: "frostbite risk 2 °C" }].map((th) => (
        <g key={th.t}>
          <line x1={pad} x2={W - pad} y1={y(th.t)} y2={y(th.t)} stroke={th.c} strokeDasharray="5 4" />
          <text x={W - pad} y={y(th.t) - 4} fill={th.c} fontSize="11" textAnchor="end">{th.l}</text>
        </g>
      ))}
      <text x={pad} y={H - 6} fill="#9db8d0" fontSize="11">0 min</text>
      <text x={W - pad} y={H - 6} fill="#9db8d0" fontSize="11" textAnchor="end">{n - 1} min</text>
    </svg>
  );
}

export function ForecastTab({ state, update }: { state: AppState; update: (p: Partial<AppState> | ((s: AppState) => Partial<AppState>)) => void }) {
  const { f, scenario, digest } = useForecast(state);
  const [advice, setAdvice] = useState<AdviceView | null>(null);
  const [adviceBusy, setAdviceBusy] = useState(false);
  const [wxMsg, setWxMsg] = useState<string | null>(null);
  const timers = useRef<number[]>([]);

  // Advice: local fallback is always available instantly; the network upgrades it when it can.
  const key = JSON.stringify([state.env, state.gear, state.riskFactors, state.estimator.multiplier]);
  useEffect(() => {
    const local: AdviceView = {
      summary: fallbackSummary(digest),
      advice: fallbackAdvice(digest).map((a) => ({ id: a.id, text: a.text })),
      reasoning: null,
      source: "fallback",
    };
    setAdvice(local);
    const ctrl = new AbortController();
    const t = window.setTimeout(async () => {
      setAdviceBusy(true);
      try {
        const res = await fetch("/api/advice", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ scenario }), signal: ctrl.signal });
        if (!res.ok) throw new Error(String(res.status));
        const j = (await res.json()) as AdviceView & { validator: { fallbackReason: string | null; rejections: Array<{ code: string; detail: string }>; rejectedExcerpt: string | null } };
        setAdvice({ summary: j.summary, advice: j.advice, reasoning: j.reasoning, source: j.source });
        if (j.source === "fallback" && j.validator.fallbackReason === "checker_rejected") {
          const ev: ValidatorEvent = { at: Date.now(), source: "fallback", reason: j.validator.fallbackReason, rejections: j.validator.rejections, excerpt: j.validator.rejectedExcerpt };
          update((s) => ({ validatorFeed: [ev, ...s.validatorFeed].slice(0, 20) }));
        }
      } catch {
        /* offline or server error: the local advice already on screen stays */
      } finally {
        setAdviceBusy(false);
      }
    }, 600);
    return () => { ctrl.abort(); window.clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const speak = (text: string) => {
    if (typeof speechSynthesis === "undefined") return;
    speechSynthesis.cancel();
    speechSynthesis.speak(new SpeechSynthesisUtterance(text));
  };

  const clearTimers = () => { timers.current.forEach((t) => window.clearTimeout(t)); timers.current = []; };
  useEffect(() => clearTimers, []);

  const startExposure = () => {
    clearTimers();
    const now = Date.now();
    update({ startedAt: now });
    speak(f.headline.text);
    if (state.voice) {
      const label = f.headline.part ? PART_LABEL[f.headline.part].toLowerCase() : "hands";
      for (const cue of voiceCuePlan(f.headline.actWithinMin, label)) {
        timers.current.push(window.setTimeout(() => speak(cue.text), cue.atMin * 60_000));
      }
    }
  };
  const stopExposure = () => { clearTimers(); speechSynthesis?.cancel?.(); update({ startedAt: null }); };

  const useWeather = () => {
    setWxMsg("Locating…");
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const r = await fetch(`/api/weather?lat=${pos.coords.latitude}&lon=${pos.coords.longitude}`);
          if (!r.ok) throw new Error(String(r.status));
          const w = (await r.json()) as { tempC: number; windBodyMs: number };
          update((s) => ({ env: { ...s.env, airTempC: Math.round(w.tempC), windMs: Math.round(w.windBodyMs * 10) / 10 } }));
          setWxMsg("Filled from live weather. Check it against what you feel outside.");
        } catch {
          setWxMsg("Weather unavailable (offline?). Enter conditions by hand.");
        }
      },
      () => setWxMsg("Location not shared. Enter conditions by hand."),
    );
  };

  const setEnv = (patch: Partial<AppState["env"]>) => update((s) => ({ env: { ...s.env, ...patch } }));
  const toggleRisk = (r: RiskFactor) => update((s) => ({ riskFactors: s.riskFactors.includes(r) ? s.riskFactors.filter((x) => x !== r) : [...s.riskFactors, r] }));
  const elapsed = state.startedAt ? Math.floor((Date.now() - state.startedAt) / 60000) : null;
  const left = f.headline.actWithinMin !== null && elapsed !== null ? Math.max(0, f.headline.actWithinMin - elapsed) : null;

  return (
    <>
      <div className="card">
        <p className="mute small" style={{ margin: 0 }}>Forecast</p>
        {f.headline.actWithinMin !== null ? (
          <div className="big">{left ?? f.headline.actWithinMin} min</div>
        ) : (
          <div className="headline">No threshold within {f.horizonMin} min</div>
        )}
        <div className="headline" style={{ fontSize: "1.05rem" }}>{f.headline.text}</div>
        <div className="row" style={{ marginTop: 10 }}>
          {state.startedAt === null ? <button onClick={startExposure}>Start exposure and voice cues</button> : <button className="ghost" onClick={stopExposure}>Stop</button>}
          <label style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <input type="checkbox" checked={state.voice} onChange={(e) => update({ voice: e.target.checked })} /> Spoken warnings
          </label>
        </div>
        {state.estimator.multiplier !== 1 && state.estimator.enabled && (
          <p className="small mute">Personalized from your tap tests (circulation factor {state.estimator.multiplier.toFixed(2)}).</p>
        )}
      </div>

      <div className="card">
        <h2>Per body part</h2>
        {BODY_PARTS.map((p) => (
          <div className="part" key={p}>
            <strong>{PART_LABEL[p]}</strong>
            <span style={{ textAlign: "right" }}>
              {p === "hands" && <div className="small">Clumsy: {formatBand(displayBand(f.parts[p].clumsy), f.horizonMin)}</div>}
              <div className="small">Frostbite risk: {formatBand(displayBand(f.parts[p].frostbiteRisk), f.horizonMin)}</div>
            </span>
          </div>
        ))}
        <p className="small mute">Ranges are the 10th to 90th percentile of {f.runs} simulated runs. Minutes are rounded down.</p>
      </div>

      <div className="card">
        <h2>Hand skin temperature</h2>
        <Trajectory {...f.parts.hands.trajectory} />
      </div>

      {advice && (
        <div className="card">
          <div className="row" style={{ justifyContent: "space-between" }}>
            <h2 style={{ margin: 0 }}>What to do</h2>
            <span className={`pill ${advice.source === "llm" ? "llm" : "fb"}`}>{adviceBusy ? "checking…" : advice.source === "llm" ? "AI sentence, checked" : "built-in advice"}</span>
          </div>
          <p>{advice.summary}</p>
          <ul>{advice.advice.map((a) => <li key={a.id}>{a.text}</li>)}</ul>
          {advice.reasoning && <p className="small mute">Why: {advice.reasoning}</p>}
          <button className="ghost" onClick={() => speak([advice.summary, ...advice.advice.map((a) => a.text)].join(" "))}>Read aloud</button>
        </div>
      )}

      <div className="card">
        <h2>Conditions</h2>
        <div className="row"><button className="ghost" onClick={useWeather}>Use live weather</button><span className="small mute">{wxMsg}</span></div>
        <div className="grid" style={{ marginTop: 10 }}>
          <label>Air temp {state.env.airTempC} °C<input type="range" min={-40} max={15} value={state.env.airTempC} onChange={(e) => setEnv({ airTempC: +e.target.value })} /></label>
          <label>Wind at body {state.env.windMs} m/s<input type="range" min={0} max={20} step={0.5} value={state.env.windMs} onChange={(e) => setEnv({ windMs: +e.target.value })} /></label>
          <label>Wetness {Math.round(state.env.wetness * 100)}%<input type="range" min={0} max={1} step={0.1} value={state.env.wetness} onChange={(e) => setEnv({ wetness: +e.target.value })} /></label>
          <label>Activity
            <select value={state.env.activity} onChange={(e) => setEnv({ activity: e.target.value as Activity })}>
              <option value="rest">Resting</option><option value="light">Light</option><option value="heavy">Heavy</option>
            </select>
          </label>
        </div>
        <h2 style={{ marginTop: 16 }}>Gear</h2>
        <div className="grid">
          {BODY_PARTS.map((p) => (
            <label key={p}>{PART_LABEL[p]}
              <select value={state.gear[p]} onChange={(e) => update((s) => ({ gear: { ...s.gear, [p]: e.target.value as GearLevel } }))}>
                {GEAR_LEVELS.map((g) => <option key={g} value={g}>{g}</option>)}
              </select>
            </label>
          ))}
        </div>
        <h2 style={{ marginTop: 16 }}>Risk factors</h2>
        <div className="row">
          {RISK_FACTORS.map((r) => (
            <label key={r} style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
              <input type="checkbox" checked={state.riskFactors.includes(r)} onChange={() => toggleRisk(r)} /> {r.replaceAll("_", " ")}
            </label>
          ))}
        </div>
      </div>

      <div className="card">
        <h2>Validator feed</h2>
        <p className="small mute">The AI may only pick approved advice and write one sentence. Anything the checker rejects is listed here, and the built-in advice is used instead.</p>
        {state.validatorFeed.length === 0 ? <p className="small">No rejections yet.</p> : (
          <ul className="feed small">
            {state.validatorFeed.map((v) => (
              <li key={v.at}>{new Date(v.at).toLocaleTimeString()}: rejected ({v.rejections.map((r) => r.code).join(", ")}){v.excerpt ? ` "${v.excerpt}"` : ""}</li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
