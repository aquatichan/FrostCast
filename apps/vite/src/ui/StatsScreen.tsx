import { useEffect, useMemo, useState } from 'react';
import { EvidenceSection } from './EvidenceSection';
import type { Forecast, TimeStats } from '../model/forecast';
import {
  CLUMSY_C, FREEZE_C, FROSTBITE_C, GEAR_LABELS, PART_SPECS, PARTS, WIND_10M_TO_BODY,
  type Conditions, type PartId,
} from '../model/params';
import { CLO, heatBalance, sensitivity, type SensMetric } from '../model/analysis';
import type { Personal } from '../model/forecast';
import { windChillF } from '../model/stats';
import { fromF, toF, toMph, type UnitSystem } from '../services';
import { mins, num, pct, temp, tempDelta, wind, THIN } from '../fmt';

import { ENGINE_VERSION, H_NATURAL, H_RADIATIVE, H_WIND_COEF, H_WIND_EXP, T_ARTERIAL_C } from '@frostcast/engine';
const ENGINE_H = { nat: H_NATURAL, rad: H_RADIATIVE, coef: H_WIND_COEF, exp: H_WIND_EXP };
import { GRID, RefLine, SURFACE, Tip, useHoverX } from './chart';
import { Art, PartArt } from './LowPolyIcons';

export const PART_COLOR: Record<PartId, string> = { hands: '#257de0', feet: '#e76624', ears: '#00b894', nose: '#e8ac00' };

export type StatsTarget = PartId | 'times' | 'evidence';

interface Props {
  fc: Forecast;
  conditions: Conditions;
  personal: Personal;
  units: UnitSystem;
  elapsedMin: number;
  outside: boolean;
  statsTarget: StatsTarget | null;
  pending: boolean;
}

export function StatsScreen(p: Props) {
  const { fc, conditions: c, units } = p;
  const wc = windChillF(toF(c.airC), toMph(c.windMs));
  const hb = useMemo(() => heatBalance(c, p.personal), [c, p.personal]);
  const sens = useMemo(() => sensitivity(c, p.personal), [c, p.personal]);

  useEffect(() => {
    if (p.statsTarget) document.getElementById(`stats-${p.statsTarget}`)?.scrollIntoView({ block: 'start' });
  }, [p.statsTarget]);

  return (
    <div className="grid stats-grid">
      <section className="slab t1 reveal span-all">
        <div className="eyebrow">Model statistics {p.pending && '· recomputing…'}</div>
        <h2 className="page-title">
          {fc.runs} simulated people, {PARTS.length} body parts, {fc.meta.horizonMin} minutes
        </h2>
        <div className="kpis">
          <Kpi k="Air (2 m)" v={temp(c.airC, units)} />
          <Kpi k="Wind (10 m)" v={wind(c.windMs, units)} sub={`${wind(c.windMs * WIND_10M_TO_BODY, units)} at face height (×${WIND_10M_TO_BODY})`} />
          <Kpi k="NWS wind chill" v={wc.defined ? temp(fromF(wc.value), units) : 'n/a'} sub={wc.defined ? '2001 JAG/TI formula' : 'defined for ≤ 50 °F and ≥ 3 mph'} />
          <Kpi k="Monte Carlo" v={`n${THIN}=${THIN}${fc.runs}`} sub={`seed ${fc.meta.seed} · Δt ${fc.meta.dtSec}${THIN}s · ${num(fc.meta.computeMs, 0)}${THIN}ms in a worker`} />
          <Kpi text k="Gear" v={`${GEAR_LABELS.gloves[c.gloves]} · ${GEAR_LABELS.boots[c.boots]}`} sub={`${GEAR_LABELS.headwear[c.headwear]} · ${GEAR_LABELS.activity[c.activity]} · ${c.wet ? 'wet' : 'dry'}`} />
        </div>
      </section>

      <section className="slab reveal span-all">
        <h2><Art name="people" /> <span>Out of 100 people dressed like you</span> <span className="hint">drag to change the time</span></h2>
        <PastChart fc={fc} elapsedMin={p.outside ? p.elapsedMin : null} />
      </section>

      <section className="slab reveal span-all">
        <h2><Art name="scales" /> <span>What would change it most</span> <span className="hint">minutes gained or lost, one change at a time</span></h2>
        <Tornado sens={sens} units={units} />
      </section>

      <section className="slab reveal span-all">
        <h2><Art name="thermometer" /> <span>How cold each part gets</span> <span className="hint">typical person · hover for numbers</span></h2>
        <div className="multiples">
          {PARTS.map((part) => <SkinPanel key={part} part={part} fc={fc} units={units} elapsedMin={p.outside ? p.elapsedMin : null} focus={p.statsTarget === part} />)}
        </div>
      </section>

      <EvidenceSection />

      <details className="internals span-all" open={p.statsTarget === 'times'}>
        <summary>Detailed times and model inputs</summary>
        <div className="grid">
      <section id="stats-times" className="slab reveal span-all">
        <h2><Art name="clock" /> Minutes to each threshold <span className="hint">from stepping outside · quantiles across n{THIN}={THIN}{fc.runs}</span></h2>
        <QuantileTable fc={fc} elapsedMin={p.outside ? p.elapsedMin : null} />
        <p className="footnote">
          P50 95% CI is the distribution-free order-statistic interval: Monte Carlo sampling error only. It does not include model error, which is larger.
          “Reached” = share of simulated people who cross the threshold within {fc.meta.horizonMin}{THIN}min; the rest never do (cold-induced vasodilation or enough insulation holds them above it).
        </p>
      </section>

      <section className="slab reveal span-all">
        <h2><Art name="thermometer" /> Heat balance at the start <span className="hint">typical person · SI units</span></h2>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Part</th><th>Wind at part<br />m/s</th><th>Gear R<br />clo (dry → eff.)</th><th>h<sub>conv</sub><br />W/m²K</th><th>h<sub>rad</sub></th><th>h<sub>evap</sub></th>
                <th>U<br />W/m²K</th><th>Heat loss t₀<br />W/m²</th><th>Skin at start<br />°</th><th>Skin at {fc.meta.horizonMin}{THIN}min</th>
              </tr>
            </thead>
            <tbody>
              {hb.map((h) => (
                <tr key={h.part}>
                  <td><Dot part={h.part} />{PART_SPECS[h.part].label}</td>
                  <td className="num">{num(h.vPart, 2)}</td>
                  <td className="num">{num(h.rDry / CLO, 2)} → {num(h.rEff / CLO, 2)}</td>
                  <td className="num">{num(h.hConv, 1)}</td>
                  <td className="num">{num(h.hRad, 1)}</td>
                  <td className="num">{num(h.hEvap, 1)}</td>
                  <td className="num"><b>{num(h.U, 2)}</b></td>
                  <td className="num">{num(h.q0, 0)}</td>
                  <td className="num">{temp(h.skin0, units)}</td>
                  <td className="num">{temp(h.skin240, units)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="footnote">
          U = 1 / (R<sub>eff</sub> + 1/(h<sub>conv</sub> + h<sub>rad</sub> + h<sub>evap</sub>)). Heat loss t₀ = U · (T<sub>skin,0</sub> − T<sub>air</sub>).
          h<sub>conv</sub> = {ENGINE_H.nat} + {ENGINE_H.coef}·v<sup>{ENGINE_H.exp}</sup>; wet gear loses part of its insulation and adds evaporative loss. All terms come from @frostcast/engine (shared with the API and the web app).
          1{THIN}clo = {CLO}{THIN}m²K/W.
        </p>
      </section>

      <section className="slab reveal">
        <h2><Art name="people" /> Random inputs <span className="hint">per simulated person</span></h2>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Input</th><th>P10</th><th>P50</th><th>P90</th><th>Distribution</th></tr></thead>
            <tbody>
              {fc.meta.draws.map((d) => (
                <tr key={d.name}>
                  <td>{d.name}</td>
                  <td className="num">{num(d.p10, 2)}</td><td className="num">{num(d.p50, 2)}</td><td className="num">{num(d.p90, 2)}</td>
                  <td className="muted" style={{ fontSize: 12 }}>{d.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="slab reveal">
        <h2><Art name="scales" /> Thresholds and constants</h2>
        <div className="table-wrap">
          <table>
            <tbody>
              <Row k="Clumsy hands (finger skin)" v={temp(CLUMSY_C, units)} s="Heus, Daanen & Havenith 1995" />
              <Row k="Numb toes / ears / nose" v={temp(PART_SPECS.feet.impairC, units)} s="general physiology; not calibrated" />
              <Row k="Frostbite risk (skin)" v={temp(FROSTBITE_C, units)} s="highest reported injury temp, Handford et al. 2014" />
              <Row k="Tissue freezes" v={temp(FREEZE_C, units, 2)} s="Handford et al. 2014" />
              <Row k="Arterial blood" v={temp(T_ARTERIAL_C, units)} s="engine constant" />
              <Row k="Radiative coefficient" v={`${num(ENGINE_H.rad, 1)}${THIN}W/m²K`} s="engine constant" />
              <Row k="Wind 10 m → body" v={`×${WIND_10M_TO_BODY}`} s="NWS 2001 wind chill (assumption)" />
              <Row k="Integration" v={`Euler, Δt = 5–10${THIN}s`} s={`@frostcast/engine v${ENGINE_VERSION}; crossings interpolated`} />
            </tbody>
          </table>
        </div>
        <p className="footnote">Temperatures shown in {units === 'us' ? '°F' : '°C'} convert from the model's °C; differences use ×1.8 (e.g. {tempDelta(5, units)} per 5{THIN}°C).</p>
      </section>
        </div>
      </details>
    </div>
  );
}

function Kpi({ k, v, sub, text }: { k: string; v: string; sub?: string; text?: boolean }) {
  return <div className="kpi"><div className="k">{k}</div><div className={`v${text ? ' text' : ''}`}>{v}</div>{sub && <div className="s">{sub}</div>}</div>;
}
function Row({ k, v, s }: { k: string; v: string; s: string }) {
  return <tr><td>{k}</td><td className="num"><b>{v}</b></td><td className="muted" style={{ fontSize: 12 }}>{s}</td></tr>;
}
export function Dot({ part }: { part: PartId }) {
  return <i className="dot-legend" style={{ background: PART_COLOR[part] }} />;
}

function QuantileTable({ fc, elapsedMin }: { fc: Forecast; elapsedMin: number | null }) {
  const row = (part: PartId, kind: 'impair' | 'frost', t: TimeStats) => (
    <tr key={part + kind} id={kind === 'impair' ? `q-${part}` : undefined}>
      {kind === 'impair' && <td rowSpan={2}><Dot part={part} /><b>{PART_SPECS[part].label}</b></td>}
      <td className={kind === 'frost' ? 'frost-txt' : 'impair-txt'}>{kind === 'impair' ? PART_SPECS[part].impairLabel : 'frostbite risk'}</td>
      <td className="num">{mins(t.p10)}</td>
      <td className="num">{mins(t.p25)}</td>
      <td className="num"><b>{mins(t.p50)}</b></td>
      <td className="num muted">{ciText(t.ci50)}</td>
      <td className="num">{mins(t.p75)}</td>
      <td className="num">{mins(t.p90)}</td>
      <td className="num">{pct(t.reached / t.n)}</td>
      {elapsedMin != null && <td className="num">{isFinite(t.p50) ? mins(Math.max(0, t.p50 - elapsedMin)) : '>240'}</td>}
    </tr>
  );
  return (
    <div className="table-wrap">
      <table className="qtable">
        <thead>
          <tr>
            <th>Part</th><th>Warning</th><th>P10</th><th>P25</th><th>P50</th><th>P50 95% CI</th><th>P75</th><th>P90</th><th>Reached</th>
            {elapsedMin != null && <th>P50 from now</th>}
          </tr>
        </thead>
        <tbody>
          {PARTS.flatMap((part) => [row(part, 'impair', fc.parts[part].impairStats), row(part, 'frost', fc.parts[part].frostStats)])}
        </tbody>
      </table>
      <div className="muted" style={{ fontSize: 12, marginTop: 8 }}>All values in minutes. &gt;240 = not reached within the horizon by that share of people.</div>
    </div>
  );
}

export function ciText([lo, hi]: [number, number]): string {
  if (!isFinite(lo)) return '–';
  if (!isFinite(hi)) return `≥${THIN}${mins(lo)}`;
  return `${mins(lo)}–${mins(hi)}`;
}

/** Tick values at a round step (5, 10, 15, 30, 60 min) with at most 7 ticks. */
export function minuteTicks(span: number): number[] {
  const step = [5, 10, 15, 30, 60].find((s) => span / s <= 6) ?? 60;
  return Array.from({ length: Math.floor(span / step) + 1 }, (_, i) => i * step);
}

function niceSpan(maxNeeded: number) {
  for (const s of [30, 60, 90, 120, 180, 240]) if (maxNeeded <= s) return s;
  return 240;
}

function PastChart({ fc, elapsedMin }: { fc: Forecast; elapsedMin: number | null }) {
  const finite = PARTS.flatMap((p) => [fc.parts[p].impairStats.p50, fc.parts[p].frostStats.p50]).filter(isFinite);
  const max = niceSpan(Math.max(30, ...finite, elapsedMin ?? 0));
  const [m, setM] = useState(() => Math.min(max, elapsedMin != null ? Math.round(elapsedMin) : 30));
  const mm = Math.min(m, max);
  return (
    <div className="people">
      <label className="people-slider">
        <span>After <b className="mono">{mm}{THIN}min</b> outside</span>
        <input type="range" min={0} max={max} step={1} value={mm} onChange={(e) => setM(+e.target.value)} aria-label="Minutes outside" />
      </label>
      <div className="legend chart-legend">
        <span><i className="pd fine" />fine</span>
        <span><i className="pd numb" />numb or clumsy</span>
        <span><i className="pd frost" />frostbite risk</span>
      </div>
      <ul className="people-list">
        {PARTS.map((part) => {
          const imp = fc.parts[part].pastImpair[mm], fr = fc.parts[part].pastFrost[mm];
          const nF = Math.round(fr * 100), nI = Math.max(nF, Math.round(imp * 100));
          return (
            <li key={part}>
              <div className="people-head"><b><PartArt part={part} color={PART_COLOR[part]} size={32} />{PART_SPECS[part].label}</b>
                <span>{nI === 0 ? 'everyone fine' : <><b>{nI}</b> of 100 numb or clumsy{nF > 0 ? <>, <b className="fr">{nF}</b> at frostbite risk</> : ''}</>}</span>
              </div>
              <div className="pdots" role="img" aria-label={`${PART_SPECS[part].label}: ${nI} of 100 numb or clumsy, ${nF} at frostbite risk`}>
                {Array.from({ length: 100 }, (_, i) => <i key={i} className={`pd ${i < nF ? 'frost' : i < nI ? 'numb' : 'fine'}`} />)}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function SkinPanel({ part, fc, units, elapsedMin, focus }: { part: PartId; fc: Forecast; units: UnitSystem; elapsedMin: number | null; focus: boolean }) {
  const { lo, mid, hi } = fc.parts[part].curve;
  const W = 320, H = 190, L = 40, R = 22, T = 10, B = 24;
  const st = fc.parts[part];
  const span = niceSpan(Math.max(30, isFinite(st.frostStats.p90) ? st.frostStats.p90 : 0, isFinite(st.impairStats.p90) ? st.impairStats.p90 * 1.5 : 60, elapsedMin ?? 0));
  const yMax = 35;
  let minLo = Infinity;
  for (let m = 0; m <= span; m++) minLo = Math.min(minLo, lo[m]);
  const yMin = Math.min(-5, Math.floor(minLo / 5) * 5);
  const x = (m: number) => L + (m / span) * (W - L - R);
  const y = (t: number) => T + ((yMax - t) / (yMax - yMin)) * (H - T - B);
  const pts = (arr: Float32Array) => Array.from({ length: span + 1 }, (_, m) => `${x(m).toFixed(1)},${y(arr[m]).toFixed(1)}`);
  const ticks = [30, 15, 0, -15, -30].filter((t) => t <= yMax && t >= yMin);
  const imp = PART_SPECS[part].impairC;
  const now = elapsedMin != null && elapsedMin <= span ? Math.round(elapsedMin) : null;
  const { hx, props } = useHoverX(W);
  const hm = hx == null ? null : Math.max(0, Math.min(span, Math.round(((hx - L) / (W - L - R)) * span)));
  const deg = (t: number) => `${num(units === 'us' ? toF(t) : t, 0)}°`;
  // Keep the two threshold labels from colliding when they sit close together.
  const close = Math.abs(y(imp) - y(FROSTBITE_C)) < 16;
  return (
    <figure className={`panel ${focus ? 'focus' : ''}`} id={`stats-${part}`}>
      <figcaption><PartArt part={part} color={PART_COLOR[part]} size={32} /><b>{PART_SPECS[part].label}</b>
        <span className="muted mono" style={{ marginLeft: 'auto', fontSize: 12 }}>
          {now != null ? <>now P50 {temp(mid[now], units)} ({temp(lo[now], units, 1)}–{temp(hi[now], units, 1)})</> : <>t{THIN}={THIN}{span}: P50 {temp(mid[span], units)}</>}
        </span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${PART_SPECS[part].label} skin temperature forecast`} {...props}>
        <g className="axis">
          {ticks.map((t) => <g key={t}><line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke={GRID} /><text x={L - 5} y={y(t) + 4} textAnchor="end">{deg(t)}</text></g>)}
          {minuteTicks(span).map((m) => <text key={m} x={x(m)} y={H - 6} textAnchor="middle">{m}{m === span ? `${THIN}min` : ''}</text>)}
        </g>
        <RefLine x1={L} x2={W - R} y={y(imp)} label={`${part === 'hands' ? 'clumsy' : 'numb'} below ${deg(imp)}`} />
        <RefLine x1={L} x2={W - R} y={y(FROSTBITE_C)} label={`risk below ${deg(FROSTBITE_C)}`} below={close} />
        <path d={`M${pts(mid).join('L')}`} fill="none" stroke={PART_COLOR[part]} strokeWidth={2} strokeLinejoin="round" />
        {now != null && <circle cx={x(now)} cy={y(mid[now])} r={4.5} fill="var(--ink)" stroke={SURFACE} strokeWidth={2} />}
        {hm != null && (
          <g pointerEvents="none">
            <line x1={x(hm)} x2={x(hm)} y1={T} y2={H - B} stroke="var(--ink)" strokeOpacity={0.35} />
            <circle cx={x(hm)} cy={y(mid[hm])} r={4} fill={PART_COLOR[part]} stroke={SURFACE} strokeWidth={2} />
            <Tip x={x(hm)} y={T} minX={L} maxX={W - R} lines={[`after ${hm} min`, `skin ${deg(mid[hm])}`]} />
          </g>
        )}
      </svg>
    </figure>
  );
}

function Tornado({ sens, units }: { sens: ReturnType<typeof sensitivity>; units: UnitSystem }) {
  const [metric, setMetric] = useState<'handsImpair' | 'earliestFrost'>('handsImpair');
  const H_CAP = 240;
  const v = (m: SensMetric) => Math.min(H_CAP, m[metric]);
  const base = v(sens.base);
  const lbl = (l: string) => (units === 'us' ? l.replace('−5 °C', `−9${THIN}°F`).replace('+5 °C', `+9${THIN}°F`).replace('+3 m/s', `+6.7${THIN}mph`).replace('−3 m/s', `−6.7${THIN}mph`) : l);
  const items = sens.rows.flatMap((r) => [r.down, r.up].filter(Boolean).map((o) => ({
    factor: r.factor, label: lbl(o!.label), d: v(o!.m) - base, capped: o!.m[metric] >= H_CAP,
  }))).filter((x) => Math.abs(x.d) >= 0.5);
  const helps = items.filter((x) => x.d > 0).sort((a, b) => b.d - a.d);
  const hurts = items.filter((x) => x.d < 0).sort((a, b) => a.d - b.d);
  const what = metric === 'handsImpair' ? 'clumsy hands' : 'the first frostbite risk';
  const row = (x: (typeof items)[number], i: number) => (
    <li key={i}><span>{x.factor}: <b>{x.label}</b></span><span className="mono">{x.d > 0 ? '+' : '−'}{mins(Math.abs(x.d))}{THIN}min{x.capped ? '+' : ''}</span></li>
  );
  return (
    <>
      <div className="seg" style={{ maxWidth: 520, marginBottom: 12 }}>
        <button aria-pressed={metric === 'handsImpair'} onClick={() => setMetric('handsImpair')}>Clumsy hands</button>
        <button aria-pressed={metric === 'earliestFrost'} onClick={() => setMetric('earliestFrost')}>Frostbite risk</button>
      </div>
      <p className="plain-sub" style={{ marginBottom: 12 }}>Right now a typical person gets {what} after about <b>{mins(base)}{THIN}min</b>{base >= H_CAP ? '+' : ''}.</p>
      <div className="effects">
        <div><h3>Gives you more time</h3>{helps.length ? <ul className="effect-list good">{helps.map(row)}</ul> : <p className="muted">Nothing on the list helps much.</p>}</div>
        <div><h3>Takes time away</h3>{hurts.length ? <ul className="effect-list bad">{hurts.map(row)}</ul> : <p className="muted">Nothing on the list makes it worse.</p>}</div>
      </div>
    </>
  );
}
