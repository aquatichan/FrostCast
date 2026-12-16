import { useMemo, useState } from 'react';
import { PLAN_HORIZON_MIN, DAY_RUNS, PLAN_RUNS, MAX_CREW, bestHour, type CrewMember, type HourPlan } from '../model/plan';
import { useCrewPlan, useDayPlan } from '../model/usePlan';
import { GEAR_LABELS, GEAR_PHRASE, PART_SPECS, RISK_FACTORS, type Conditions, type RiskFactor } from '../model/params';
import type { Personal } from '../model/forecast';
import { mins, pct, temp, wind, THIN } from '../fmt';
import { cachedWeather, upcomingHours, type UnitSystem } from '../services';
import { Icon, useNarrow } from './bits';
import { minuteTicks } from './StatsScreen';

interface Props {
  conditions: Conditions;
  personal: Personal;
  units: UnitSystem;
  online: boolean;
  crew: CrewMember[];
  setCrew: (c: CrewMember[]) => void;
  onWeather: () => void;
  weatherStamp: number | null;
}

const H = PLAN_HORIZON_MIN;
const fm = (x: number) => (isFinite(x) ? `${mins(x)}${THIN}min` : `>${H}${THIN}min`);
const hourLabel = (t: number) => new Date(t).toLocaleTimeString([], { hour: 'numeric' }).replace(':00', '').replace(/\s/g, THIN);
const firstText = (f: HourPlan['warn']['first']) =>
  !f ? 'no warning within 3 h' : f.kind === 'impair' ? 'clumsy hands first' : `frostbite risk first (${PART_SPECS[f.part].label.toLowerCase()})`;

export function PlanScreen(p: Props) {
  return (
    <div className="grid">
      <section className="slab strong reveal">
        <div className="eyebrow">Plan</div>
        <h2 className="page-title">Pick your window, plan for the group</h2>
        <p style={{ margin: 0, color: 'var(--ink-2)', maxWidth: '62ch' }}>
          Both plans count minutes until each simulated person's first warning: clumsy hands or frostbite risk on any part, whichever comes first for them.
          They use your gear and settings from the Forecast tab.
        </p>
      </section>
      <DayPlanSection {...p} />
      <CrewSection {...p} />
    </div>
  );
}

// ---------- Today, hour by hour ----------
function DayPlanSection({ conditions, personal, units, online, onWeather, weatherStamp }: Props) {
  // Re-read the cache whenever a new reading lands.
  const hours = useMemo(() => upcomingHours(cachedWeather(), 24), [weatherStamp]); // eslint-disable-line react-hooks/exhaustive-deps
  const { plan, done } = useDayPlan(hours, conditions, personal);
  const [sel, setSel] = useState<number | null>(null);
  const narrow = useNarrow();
  const ready = plan.filter(Boolean) as HourPlan[];
  const best = done && ready.length === plan.length ? bestHour(ready) : -1;
  const worst = done && ready.length ? ready.reduce((w, h, i) => (h.warn.stats.p50 < ready[w].warn.stats.p50 ? i : w), 0) : -1;
  const shown = sel ?? (best >= 0 ? best : 0);

  if (!hours) {
    return (
      <section className="slab reveal" style={{ animationDelay: '60ms' }}>
        <h2>Today, hour by hour</h2>
        <p className="muted" style={{ marginTop: 0 }}>This needs the hourly forecast for where you are. It's saved on the device, so it keeps working offline afterwards.</p>
        <button className="btn ghost small" onClick={onWeather} disabled={!online}><Icon name="locate" /> Get the hourly forecast</button>
      </section>
    );
  }

  const W = narrow ? 380 : 760, CH = narrow ? 200 : 220, L = 40, R = 8, T = 16, B = 28;
  // Scale to the numbers people will read: the medians and P10s. Longer ranges run off the top.
  const need = Math.max(10, ...ready.flatMap((h) => [h.warn.stats.p50, h.warn.stats.p10]).filter(isFinite).map((v) => v * 1.25));
  const top = [15, 30, 60, 90, 120, 180].find((v) => v >= need) ?? H;
  const clipped = ready.some((h) => !(h.warn.stats.p90 <= top));
  const bw = (W - L - R) / plan.length;
  const y = (m: number) => T + (1 - Math.min(m, top) / top) * (CH - T - B);
  const h0 = plan[shown];

  return (
    <section className="slab reveal" style={{ animationDelay: '60ms' }}>
      <h2>Today, hour by hour <span className="hint">next 24 h · n{THIN}={THIN}{DAY_RUNS} per hour{done ? '' : ` · ${ready.length}/${plan.length}`}</span></h2>
      <div className="kpis" style={{ marginBottom: 16 }}>
        <Kpi k="Best hour" v={best >= 0 ? hourLabel(ready[best].t) : '…'} s={best >= 0 ? `median ${fm(ready[best].warn.stats.p50)} to first warning` : 'computing'} accent />
        <Kpi k="Right now" v={plan[0] ? fm(plan[0].warn.stats.p50) : '…'} s={plan[0] ? `P10–P90 ${fm(plan[0].warn.stats.p10)} – ${fm(plan[0].warn.stats.p90)}` : 'computing'} />
        <Kpi k="Worst hour" v={worst >= 0 ? hourLabel(ready[worst].t) : '…'} s={worst >= 0 ? `median ${fm(ready[worst].warn.stats.p50)}` : 'computing'} />
      </div>
      <svg viewBox={`0 0 ${W} ${CH}`} className="dayplan" role="img" aria-label="Median minutes to first warning for each of the next 24 hours">
        <g className="axis">
          {minuteTicks(top).filter((m) => m <= top).map((m) => (
            <g key={m}>
              <line x1={L} x2={W - R} y1={y(m)} y2={y(m)} stroke="rgba(11,36,66,.08)" />
              <text x={L - 6} y={y(m) + 4} textAnchor="end">{m}</text>
            </g>
          ))}
        </g>
        {plan.map((h, i) => {
          const x = L + i * bw + bw * 0.16, w = bw * 0.68;
          if (!h) return <rect key={i} x={x} y={T} width={w} height={CH - T - B} rx={2} fill="rgba(11,36,66,.04)" />;
          const st = h.warn.stats;
          const fill = i === best ? 'var(--glacier)' : i === shown ? 'rgba(11,36,66,.42)' : 'rgba(11,36,66,.2)';
          return (
            <g key={i} onPointerEnter={() => setSel(i)} onClick={() => setSel(i)} style={{ cursor: 'pointer' }}>
              <rect x={L + i * bw} y={T} width={bw} height={CH - T - B} fill="transparent" />
              <rect x={x} y={y(st.p50)} width={w} height={Math.max(1, y(0) - y(st.p50))} rx={2} fill={fill} />
              {isFinite(st.p10) && <line x1={x + w / 2} x2={x + w / 2} y1={y(st.p10)} y2={y(st.p90)} stroke="var(--ink)" strokeOpacity={0.5} strokeWidth={1} />}
              {isFinite(st.p10) && !(st.p90 <= top) && <path d={`M${x + w / 2 - 3},${T + 4} L${x + w / 2},${T} L${x + w / 2 + 3},${T + 4}`} fill="none" stroke="var(--ink)" strokeOpacity={0.5} />}
              {h.wet && <circle cx={x + w / 2} cy={CH - B + 6} r={2} fill="var(--glacier)" />}
              {(i % (narrow ? 4 : 3) === 0) && <text className="hour" x={x + w / 2} y={CH - 4} textAnchor="middle">{i === 0 ? 'now' : hourLabel(h.t)}</text>}
            </g>
          );
        })}
      </svg>
      {h0 && (
        <div className="readout day-readout">
          <b>{shown === 0 ? 'Now' : hourLabel(h0.t)}</b>
          <span>{temp(h0.airC, units)} · wind {wind(h0.windMs, units, 0)}{h0.wet ? ` · wet (${h0.precipMm.toFixed(1)}${THIN}mm)` : ''}</span>
          <span className="mono">median {fm(h0.warn.stats.p50)} · P10–P90 {fm(h0.warn.stats.p10)} – {fm(h0.warn.stats.p90)}</span>
          <span>{firstText(h0.warn.first)}{h0.warn.first ? ` in ${pct(h0.warn.first.share, 0)} of people who get one` : ''} · {pct(h0.warn.stats.reached / h0.warn.stats.n, 0)} reach a warning within 3{THIN}h</span>
        </div>
      )}
      <p className="footnote">
        Bars are the median minutes to first warning if you step out at the start of that hour, with lines for the middle 80%{clipped ? `; a line with a cap at the top keeps going past ${top}${THIN}min` : ''}. A bar at full height means most people get no warning within 3{THIN}h. A dot means the forecast has precipitation, which counts as wet gear.
        Hourly air temperature and 10{THIN}m wind from Open-Meteo{weatherStamp ? `, fetched ${new Date(weatherStamp).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : ''}.
      </p>
    </section>
  );
}

function Kpi({ k, v, s, accent }: { k: string; v: string; s: string; accent?: boolean }) {
  return <div className="kpi"><div className="k">{k}</div><div className="v" style={accent ? { color: 'var(--glacier)' } : undefined}>{v}</div><div className="s">{s}</div></div>;
}

// ---------- Crew ----------
let nextId = 0;
const newMember = (n: number): CrewMember => ({
  id: `m${Date.now().toString(36)}${nextId++}`, name: `Person ${n}`,
  gloves: 'insulated', boots: 'winter', headwear: 'hat', activity: 'walking', riskFactors: [],
});

function CrewSection({ conditions, personal, units, crew, setCrew }: Props) {
  const narrow = useNarrow();
  // "You" always mirrors the Forecast tab's gear and your personalization.
  const you: CrewMember = { id: 'you', name: 'You', gloves: conditions.gloves, boots: conditions.boots, headwear: conditions.headwear, activity: conditions.activity, riskFactors: personal.riskFactors, isYou: true };
  const members = [you, ...crew];
  const env = { airC: conditions.airC, windMs: conditions.windMs, wet: conditions.wet };
  const { plan, pending } = useCrewPlan(members, env, personal.perfusionMult);
  const byId = new Map(plan?.members.map((m) => [m.id, m.warn]) ?? []);
  const weakest = plan?.weakestId ? members.find((m) => m.id === plan.weakestId) : null;
  const weakFirst = plan?.weakestId ? byId.get(plan.weakestId)?.first : null;
  const update = (id: string, patch: Partial<CrewMember>) => setCrew(crew.map((m) => (m.id === id ? { ...m, ...patch } : m)));

  // Range chart on a shared axis.
  const W = narrow ? 380 : 760, rowH = 28, L = narrow ? 84 : 120, R = 16, T = 8;
  const CH = T + members.length * rowH + 24;
  const vals = [...byId.values()].flatMap((w) => [w.stats.p10, w.stats.p50, w.stats.p90]).filter(isFinite);
  const span = [15, 30, 60, 90, 120, 180].find((s) => s >= Math.max(10, ...vals)) ?? H;
  const x = (m: number) => L + (Math.min(m, span) / span) * (W - L - R);

  return (
    <section className="slab reveal" style={{ animationDelay: '120ms' }}>
      <h2>Crew <span className="hint">same air, wind and wetness · n{THIN}={THIN}{PLAN_RUNS} each{pending ? ' · updating' : ''}</span></h2>
      <div className="crew-head">
        {plan?.turnaroundMin != null && weakest ? (
          <>
            <div className="crew-big">Turn back within <span className="mono">{mins(plan.turnaroundMin)}{THIN}min</span></div>
            <div className="muted">Set by {weakest.isYou ? 'you' : weakest.name}: {weakFirst?.kind === 'frost' ? `frostbite risk (${PART_SPECS[weakFirst.part].label.toLowerCase()})` : 'clumsy hands'} reaches 1 in 10 people by then.</div>
          </>
        ) : (
          <div className="crew-big">{plan ? `No one reaches a warning within ${H}${THIN}min` : 'Computing…'}</div>
        )}
      </div>

      {plan && (
        <svg viewBox={`0 0 ${W} ${CH}`} className="crewchart" role="img" aria-label="Minutes to first warning for each person">
          <g className="axis">
            {minuteTicks(span).map((m) => (
              <g key={m}>
                <line x1={x(m)} x2={x(m)} y1={T} y2={CH - 20} stroke="rgba(11,36,66,.08)" />
                <text x={x(m)} y={CH - 4} textAnchor="middle">{m}{m === span ? `${THIN}min` : ''}</text>
              </g>
            ))}
          </g>
          {members.map((m, i) => {
            const w = byId.get(m.id);
            const yy = T + i * rowH;
            const isWeak = m.id === plan.weakestId;
            const color = w?.first?.kind === 'frost' ? 'var(--frost)' : 'var(--glacier)';
            return (
              <g key={m.id}>
                <text className="crew-name" x={0} y={yy + 18}>{m.isYou ? 'You' : m.name || 'Unnamed'}</text>
                {w && isFinite(w.stats.p10) ? (
                  <>
                    <rect x={x(w.stats.p10)} y={yy + 8} width={Math.max(3, (isFinite(w.stats.p90) ? x(w.stats.p90) : W - R) - x(w.stats.p10))} height={12} rx={3}
                      fill={color} opacity={isWeak ? 0.55 : 0.25} />
                    {isFinite(w.stats.p50) && <rect x={x(w.stats.p50) - 1.5} y={yy + 4} width={3} height={20} rx={1.5} fill={color} />}
                  </>
                ) : <text x={W - R} y={yy + 18} textAnchor="end" className="axis-note">no warning within {H}{THIN}min</text>}
              </g>
            );
          })}
          {plan.turnaroundMin != null && (
            <g>
              <line x1={x(plan.turnaroundMin)} x2={x(plan.turnaroundMin)} y1={T - 4} y2={CH - 20} stroke="var(--ink)" strokeDasharray="3 3" />
            </g>
          )}
        </svg>
      )}

      <ul className="crew-list">
        {members.map((m) => {
          const w = byId.get(m.id);
          return (
            <li key={m.id}>
              <div className="crew-row-top">
                {m.isYou ? <span className="crew-you">You</span> : (
                  <input className="crew-input" aria-label="Name" value={m.name} maxLength={24} onChange={(e) => update(m.id, { name: e.target.value })} />
                )}
                <span className="mono crew-val">{w ? fm(w.stats.p50) : "…"}<span className="muted"> median</span></span>
                {!m.isYou && (
                  <button type="button" className="icon-btn" aria-label={`Remove ${m.name}`} onClick={() => setCrew(crew.filter((x) => x.id !== m.id))}><Icon name="x" /></button>
                )}
              </div>
              {m.isYou ? (
                <div className="muted crew-gear">
                  {[GEAR_PHRASE.gloves[m.gloves], GEAR_PHRASE.boots[m.boots], GEAR_PHRASE.headwear[m.headwear], GEAR_PHRASE.activity[m.activity]].join(' · ')}
                  {' '}· from the Forecast tab{personal.perfusionMult !== 1 ? `, tuned by your hand checks (×${personal.perfusionMult.toFixed(2)})` : ''}
                </div>
              ) : (
                <div className="crew-selects">
                  <Select label="Hands" value={m.gloves} options={GEAR_LABELS.gloves} onChange={(gloves) => update(m.id, { gloves })} />
                  <Select label="Feet" value={m.boots} options={GEAR_LABELS.boots} onChange={(boots) => update(m.id, { boots })} />
                  <Select label="Head" value={m.headwear} options={GEAR_LABELS.headwear} onChange={(headwear) => update(m.id, { headwear })} />
                  <Select label="Activity" value={m.activity} options={GEAR_LABELS.activity} onChange={(activity) => update(m.id, { activity })} />
                  <Select label="Risk factor" value={(m.riskFactors[0] ?? '') as RiskFactor | ''}
                    options={{ '': 'None', ...Object.fromEntries(Object.entries(RISK_FACTORS).map(([k, v]) => [k, v.label])) } as Record<RiskFactor | '', string>}
                    onChange={(rf) => update(m.id, { riskFactors: rf ? [rf] : [] })} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <div className="row-gap" style={{ marginTop: 12 }}>
        <button className="btn ghost small" disabled={members.length >= MAX_CREW} onClick={() => setCrew([...crew, newMember(members.length + 1)])}>
          <Icon name="plus" /> Add person
        </button>
        <span className="muted" style={{ fontSize: 12 }}>{members.length} of {MAX_CREW} · stays on this device</span>
      </div>
      <p className="footnote">
        The turnaround is the earliest P10 across the group: by then 1 in 10 people dressed like the weakest member has a first warning.
        Everyone is simulated with the same random bodies, so differences between rows come from gear, activity and risk factors. {temp(conditions.airC, units)} air, wind {wind(conditions.windMs, units, 0)}.
      </p>
    </section>
  );
}

function Select<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: Record<T, string>; onChange: (v: T) => void }) {
  return (
    <label className="crew-select">
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value as T)}>
        {(Object.keys(options) as T[]).map((k) => <option key={k} value={k}>{options[k]}</option>)}
      </select>
    </label>
  );
}
