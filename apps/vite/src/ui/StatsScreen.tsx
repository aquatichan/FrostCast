import { useEffect, useMemo, useState } from 'react';
import type { Forecast, TimeStats } from '../model/forecast';
import {
  BLOOD_C, CLUMSY_C, FROSTBITE_C, FROSTBITE_EARLY_C, GEAR_LABELS, H_RAD, PART_SPECS, PARTS, WIND_10M_TO_BODY,
  type Conditions, type PartId,
} from '../model/params';
import { CLO, heatBalance, sensitivity, type SensMetric } from '../model/analysis';
import type { Personal } from '../model/forecast';
import { windChillF } from '../model/stats';
import { fromF, toF, toMph, type UnitSystem } from '../services';
import { mins, num, pct, temp, tempDelta, wind, THIN } from '../fmt';
import { useNarrow } from './bits';
import { GRID, LegendKey, RefLine, SURFACE, Tip, barPath, useHoverX } from './chart';

export const PART_COLOR: Record<PartId, string> = { hands: '#257de0', feet: '#e76624', ears: '#00b894', nose: '#e8ac00' };

interface Props {
  fc: Forecast;
  conditions: Conditions;
  personal: Personal;
  units: UnitSystem;
  elapsedMin: number;
  outside: boolean;
  focusPart: PartId | null;
  pending: boolean;
}

export function StatsScreen(p: Props) {
  const { fc, conditions: c, units } = p;
  const wc = windChillF(toF(c.airC), toMph(c.windMs));
  const hb = useMemo(() => heatBalance(c, p.personal), [c, p.personal]);
  const sens = useMemo(() => sensitivity(c, p.personal), [c, p.personal]);

  useEffect(() => {
    if (p.focusPart) document.getElementById(`stats-${p.focusPart}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [p.focusPart]);

  return (
    <div className="grid stats-grid">
      <section className="slab strong reveal span-all">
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
        <h2>Minutes to each threshold <span className="hint">from stepping outside · quantiles across n{THIN}={THIN}{fc.runs}</span></h2>
        <QuantileTable fc={fc} elapsedMin={p.outside ? p.elapsedMin : null} />
        <p className="footnote">
          P50 95% CI is the distribution-free order-statistic interval: Monte Carlo sampling error only. It does not include model error, which is larger.
          “Reached” = share of simulated people who cross the threshold within {fc.meta.horizonMin}{THIN}min; the rest never do (cold-induced vasodilation or enough insulation holds them above it).
        </p>
      </section>

      <section className="slab reveal span-all">
        <h2>Share of people past each threshold <span className="hint">hover or drag to read values</span></h2>
        <PastChart fc={fc} elapsedMin={p.outside ? p.elapsedMin : null} />
      </section>

      <section className="slab reveal span-all">
        <h2>Skin temperature by body part <span className="hint">P10–P90 band and P50 line</span></h2>
        <div className="multiples">
          {PARTS.map((part) => <SkinPanel key={part} part={part} fc={fc} units={units} elapsedMin={p.outside ? p.elapsedMin : null} focus={p.focusPart === part} />)}
        </div>
      </section>

      <section className="slab reveal span-all">
        <h2>What moves the forecast <span className="hint">typical person, one input at a time</span></h2>
        <Tornado sens={sens} units={units} />
      </section>

      <section className="slab reveal span-all">
        <h2>Heat balance at the start <span className="hint">typical person · SI units</span></h2>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Part</th><th>Wind at part<br />m/s</th><th>Gear R<br />clo (dry → eff.)</th><th>h<sub>conv</sub><br />W/m²K</th><th>h<sub>rad</sub></th><th>h<sub>evap</sub></th>
                <th>U<br />W/m²K</th><th>Heat loss t₀<br />W/m²</th><th>Blood heat t₀<br />W/m²</th><th>Skin at {fc.meta.horizonMin}{THIN}min</th>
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
                  <td className="num">{num(h.qBlood0, 0)}</td>
                  <td className="num">{temp(h.skin240, units)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="footnote">
          U = 1 / (R<sub>eff</sub> + 1/(h<sub>conv</sub> + h<sub>rad</sub> + h<sub>evap</sub>)). Heat loss t₀ = U · (T<sub>skin,0</sub> − T<sub>air</sub>).
          Blood heat t₀ = w<sub>warm</sub> · ({num(BLOOD_C, 1)}{THIN}°C − T<sub>core,0</sub>), before vasoconstriction cuts it by up to {num((1 - PART_SPECS.hands.wMinFrac) * 100, 0)}% in the fingers.
          1{THIN}clo = {CLO}{THIN}m²K/W.
        </p>
      </section>

      <section className="slab reveal">
        <h2>Random inputs <span className="hint">per simulated person</span></h2>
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
        <h2>Thresholds and constants</h2>
        <div className="table-wrap">
          <table>
            <tbody>
              <Row k="Clumsy hands (finger skin)" v={temp(CLUMSY_C, units)} s="Heus, Daanen & Havenith 1995" />
              <Row k="Numb toes / ears / nose" v={temp(PART_SPECS.feet.impairC, units)} s="general physiology; not calibrated" />
              <Row k="Tissue freezes" v={temp(FROSTBITE_C, units, 2)} s="Handford et al. 2014" />
              <Row k="Earliest reported injury" v={temp(FROSTBITE_EARLY_C, units)} s="Handford et al. 2014" />
              <Row k="Arterial blood" v={temp(BLOOD_C, units)} s="model constant" />
              <Row k="Radiative coefficient" v={`${num(H_RAD, 1)}${THIN}W/m²K`} s="linearized near 0 °C, ε ≈ 0.95" />
              <Row k="Wind 10 m → face height" v={`×${WIND_10M_TO_BODY}`} s="NWS 2001 wind chill" />
              <Row k="Integration" v={`Euler, Δt = ${fc.meta.dtSec}${THIN}s`} s="crossings interpolated within step" />
            </tbody>
          </table>
        </div>
        <p className="footnote">Temperatures shown in {units === 'us' ? '°F' : '°C'} convert from the model's °C; differences use ×1.8 (e.g. {tempDelta(5, units)} per 5{THIN}°C).</p>
      </section>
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
      <td className={kind === 'frost' ? 'frost-txt' : 'impair-txt'}>{kind === 'impair' ? `${PART_SPECS[part].impairLabel} (${num(PART_SPECS[part].impairC, 0)}${THIN}°C)` : `frostbite risk (${num(FROSTBITE_C, 2)}${THIN}°C)`}</td>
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
            <th>Part</th><th>Threshold (skin)</th><th>P10</th><th>P25</th><th>P50</th><th>P50 95% CI</th><th>P75</th><th>P90</th><th>Reached</th>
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
  const narrow = useNarrow();
  const W = narrow ? 380 : 900, H = narrow ? 260 : 300, L = 50, R = 30, T = 14, B = 30;
  const finite = PARTS.flatMap((p) => [fc.parts[p].impairStats.p90, fc.parts[p].frostStats.p90]).filter(isFinite);
  const span = niceSpan(Math.max(30, ...finite, elapsedMin ?? 0));
  const x = (m: number) => L + (m / span) * (W - L - R);
  const y = (f: number) => T + (1 - f) * (H - T - B);
  const { hx, props } = useHoverX(W);
  const hover = hx == null ? null : Math.max(0, Math.min(span, Math.round(((hx - L) / (W - L - R)) * span)));
  const path = (arr: Float32Array) => `M${Array.from({ length: span + 1 }, (_, m) => `${x(m).toFixed(1)},${y(arr[m]).toFixed(1)}`).join('L')}`;
  const m = hover ?? (elapsedMin != null && elapsedMin <= span ? Math.round(elapsedMin) : span);
  return (
    <div className="chart-wrap">
      <div>
        <div className="legend chart-legend">
          {PARTS.map((part) => <LegendKey key={part} kind="line" color={PART_COLOR[part]} label={PART_SPECS[part].label} />)}
          <LegendKey kind="line" color="var(--ink-2)" label="frostbite risk" />
          <LegendKey kind="dash" color="var(--ink-2)" label="impaired" />
        </div>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Share of simulated people past each threshold over time" {...props}>
          <g className="axis">
            {[0, 0.25, 0.5, 0.75, 1].map((f) => (
              <g key={f}><line x1={L} x2={W - R} y1={y(f)} y2={y(f)} stroke={GRID} /><text x={L - 6} y={y(f) + 4} textAnchor="end">{f * 100}%</text></g>
            ))}
            {minuteTicks(span).map((t) => <text key={t} x={x(t)} y={H - 8} textAnchor="middle">{t}{t === span ? `${THIN}min` : ''}</text>)}
          </g>
          {PARTS.map((part) => (
            <g key={part}>
              <path d={path(fc.parts[part].pastImpair)} fill="none" stroke={PART_COLOR[part]} strokeWidth={2} strokeDasharray="6 4" strokeLinecap="round" opacity={0.8} />
              <path d={path(fc.parts[part].pastFrost)} fill="none" stroke={PART_COLOR[part]} strokeWidth={2} strokeLinejoin="round" />
            </g>
          ))}
          {elapsedMin != null && elapsedMin <= span && (
            <g>
              <line x1={x(elapsedMin)} x2={x(elapsedMin)} y1={T} y2={H - B} stroke="var(--ink-2)" />
              <text className="now-label" x={x(elapsedMin) + 4} y={T + 10}>you, now</text>
            </g>
          )}
          <line x1={x(m)} x2={x(m)} y1={T} y2={H - B} stroke="var(--ink)" strokeOpacity={hover != null ? 0.35 : 0} pointerEvents="none" />
          {hover != null && PARTS.map((part) => (
            <g key={part} pointerEvents="none">
              <circle cx={x(m)} cy={y(fc.parts[part].pastImpair[m])} r={3.5} fill={SURFACE} stroke={PART_COLOR[part]} strokeWidth={2} />
              <circle cx={x(m)} cy={y(fc.parts[part].pastFrost[m])} r={4} fill={PART_COLOR[part]} stroke={SURFACE} strokeWidth={2} />
            </g>
          ))}
        </svg>
      </div>
      <div className="readout">
        <div className="readout-head">At <b className="mono">{m}{THIN}min</b>{hover == null ? ' · hover the chart to move' : ''}</div>
        <table>
          <thead><tr><th></th><th>Impaired</th><th>Frostbite risk</th></tr></thead>
          <tbody>
            {PARTS.map((part) => (
              <tr key={part}>
                <td><Dot part={part} />{PART_SPECS[part].label}</td>
                <td className="num">{pct(fc.parts[part].pastImpair[m], 1)}</td>
                <td className="num"><b>{pct(fc.parts[part].pastFrost[m], 1)}</b></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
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
      <figcaption><Dot part={part} /><b>{PART_SPECS[part].label}</b>
        <span className="muted mono" style={{ marginLeft: 'auto', fontSize: 12 }}>
          {now != null ? <>now P50 {temp(mid[now], units)} ({temp(lo[now], units, 1)}–{temp(hi[now], units, 1)})</> : <>t{THIN}={THIN}{span}: P50 {temp(mid[span], units)}</>}
        </span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${PART_SPECS[part].label} skin temperature forecast`} {...props}>
        <g className="axis">
          {ticks.map((t) => <g key={t}><line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke={GRID} /><text x={L - 5} y={y(t) + 4} textAnchor="end">{deg(t)}</text></g>)}
          {minuteTicks(span).map((m) => <text key={m} x={x(m)} y={H - 6} textAnchor="middle">{m}{m === span ? `${THIN}min` : ''}</text>)}
        </g>
        <path d={`M${pts(hi).join('L')}L${pts(lo).reverse().join('L')}Z`} fill={PART_COLOR[part]} opacity={0.14} />
        <RefLine x1={L} x2={W - R} y={y(imp)} label={`impaired ${deg(imp)}`} />
        <RefLine x1={L} x2={W - R} y={y(FROSTBITE_C)} label={`frostbite ${deg(FROSTBITE_C)}`} below={close} />
        <path d={`M${pts(mid).join('L')}`} fill="none" stroke={PART_COLOR[part]} strokeWidth={2} strokeLinejoin="round" />
        {now != null && <circle cx={x(now)} cy={y(mid[now])} r={4.5} fill="var(--ink)" stroke={SURFACE} strokeWidth={2} />}
        {hm != null && (
          <g pointerEvents="none">
            <line x1={x(hm)} x2={x(hm)} y1={T} y2={H - B} stroke="var(--ink)" strokeOpacity={0.35} />
            <circle cx={x(hm)} cy={y(mid[hm])} r={4} fill={PART_COLOR[part]} stroke={SURFACE} strokeWidth={2} />
            <Tip x={x(hm)} y={T} minX={L} maxX={W - R} lines={[`${hm} min`, `P50 ${deg(mid[hm])}`, `${deg(lo[hm])} to ${deg(hi[hm])}`]} />
          </g>
        )}
      </svg>
    </figure>
  );
}

function Tornado({ sens, units }: { sens: ReturnType<typeof sensitivity>; units: UnitSystem }) {
  const [metric, setMetric] = useState<'handsImpair' | 'earliestFrost'>('handsImpair');
  const narrow = useNarrow();
  const H_CAP = 240;
  const v = (m: SensMetric) => Math.min(H_CAP, m[metric]);
  const base = v(sens.base);
  const rows = sens.rows
    .map((r) => ({ ...r, dn: r.down ? v(r.down.m) - base : null, upd: r.up ? v(r.up.m) - base : null }))
    .sort((a, b) => Math.max(Math.abs(b.dn ?? 0), Math.abs(b.upd ?? 0)) - Math.max(Math.abs(a.dn ?? 0), Math.abs(a.upd ?? 0)));
  const maxAbs = Math.max(1, ...rows.flatMap((r) => [Math.abs(r.dn ?? 0), Math.abs(r.upd ?? 0)]));
  const W = narrow ? 360 : 900, labelW = narrow ? 96 : 170, rowH = 30, T = 24;
  const H = T + rows.length * rowH + 8;
  const cx = labelW + (W - labelW) / 2;
  const sx = (d: number) => (d / maxAbs) * ((W - labelW) / 2 - (narrow ? 70 : 150));
  const lbl = (l: string) => (units === 'us' ? l.replace('−5 °C', `−9${THIN}°F`).replace('+5 °C', `+9${THIN}°F`).replace('+3 m/s', `+6.7${THIN}mph`).replace('−3 m/s', `−6.7${THIN}mph`) : l);
  const baseLabel = metric === 'handsImpair' ? 'clumsy hands' : `earliest frostbite risk (${PART_SPECS[sens.base.earliestPart].label.toLowerCase()})`;
  const fmtD = (d: number) => `${d > 0 ? '+' : ''}${num(d, 1)}`;
  return (
    <>
      <div className="seg" style={{ maxWidth: 520, marginBottom: 10 }}>
        <button aria-pressed={metric === 'handsImpair'} onClick={() => setMetric('handsImpair')}>Clumsy hands</button>
        <button aria-pressed={metric === 'earliestFrost'} onClick={() => setMetric('earliestFrost')}>Earliest frostbite risk</button>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Sensitivity of the forecast to each input" className="tornado">
        <text x={cx} y={14} textAnchor="middle" className="tlabel">{narrow ? `baseline ${mins(base)}${THIN}min · ← earlier | later →` : `baseline ${mins(base)}${THIN}min to ${baseLabel} · ← earlier | later →`}</text>
        <line x1={cx} x2={cx} y1={T - 4} y2={H} stroke="var(--ink)" />
        {rows.map((r, i) => {
          const yy = T + i * rowH;
          const bar = (d: number | null, label: string | undefined, capped: boolean) => {
            if (d == null || !label) return null;
            const w = sx(d);
            const x0 = w < 0 ? cx + w : cx;
            return (
              <g>
                <path d={barPath(cx, cx + (Math.abs(w) < 1.5 ? Math.sign(w || 1) * 1.5 : w), yy + 6, 16)} fill={d < 0 ? 'var(--frost)' : 'var(--glacier)'} opacity={0.85} />
                <text x={w < 0 ? x0 - 4 : cx + Math.abs(w) + 4} y={yy + 18} textAnchor={w < 0 ? 'end' : 'start'} className="tval">
                  {lbl(label)} {capped ? '≥240' : fmtD(d)}
                </text>
              </g>
            );
          };
          return (
            <g key={r.factor}>
              <text x={0} y={yy + 18} className="tlabel">{r.factor}</text>
              {Math.abs(r.dn ?? 0) < 0.05 && Math.abs(r.upd ?? 0) < 0.05
                ? <text x={cx + 6} y={yy + 18} className="tval">no change{narrow ? '' : ` (${[r.down?.label, r.up?.label].filter(Boolean).map((l) => lbl(l!)).join(' / ')})`}</text>
                : <>
                  {bar(r.dn, r.down?.label, !!r.down && r.down.m[metric] >= H_CAP)}
                  {bar(r.upd, r.up?.label, !!r.up && r.up.m[metric] >= H_CAP)}
                </>}
            </g>
          );
        })}
      </svg>
      <p className="footnote">Bars show the change in minutes for a typical person when one input moves one notch, others held fixed. Ranked by largest effect. Values beyond {H_CAP}{THIN}min are capped.</p>
    </>
  );
}
