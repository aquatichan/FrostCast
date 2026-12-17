import { useMemo, useState } from 'react';
import { PLAN_HORIZON_MIN, DAY_RUNS, MAX_CREW, bestHour, type CrewMember, type HourPlan } from '../model/plan';
import { useCrewPlan, useDayPlan } from '../model/usePlan';
import { GEAR_LABELS, GEAR_PHRASE, PART_SPECS, RISK_FACTORS, type Conditions, type RiskFactor } from '../model/params';
import type { Personal } from '../model/forecast';
import { mins, temp, wind, THIN } from '../fmt';
import { cachedWeather, upcomingHours, type UnitSystem } from '../services';
import { Icon } from './bits';
import { ShiftSection } from './ShiftSection';
import { Art } from './LowPolyIcons';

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

export function PlanScreen(p: Props) {
  return (
    <div className="grid">
      <section className="slab t1 reveal">
        <div className="eyebrow">Plan</div>
        <h2 className="page-title">Pick your window, plan for the group</h2>
        <p style={{ margin: 0, color: 'var(--ink-2)', maxWidth: '62ch' }}>
          Both plans count minutes until each simulated person's first warning: clumsy hands or frostbite risk on any part, whichever comes first for them.
          They use your gear and settings from the Forecast tab.
        </p>
      </section>
      <DayPlanSection {...p} />
      <ShiftSection conditions={p.conditions} personal={p.personal} units={p.units} />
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
  const ready = plan.filter(Boolean) as HourPlan[];
  const best = done && ready.length === plan.length ? bestHour(ready) : -1;
  const shown = sel ?? (best >= 0 ? best : 0);

  if (!hours) {
    return (
      <section className="slab reveal" style={{ animationDelay: '60ms' }}>
        <h2><Art name="calendar" /> <span>Today, hour by hour</span></h2>
        <p className="muted" style={{ marginTop: 0 }}>This needs the hourly forecast for where you are. It's saved on the device, so it keeps working offline afterwards.</p>
        <button className="btn ghost small" onClick={onWeather} disabled={!online}><Icon name="locate" /> Get the hourly forecast</button>
      </section>
    );
  }

  const h0 = plan[shown];
  const level = (h: HourPlan) => {
    const m = h.warn.stats.p50;
    return !isFinite(m) || m >= 60 ? 'long' : m >= 20 ? 'ok' : m >= 10 ? 'short' : 'vshort';
  };
  const word = { long: 'Plenty of time', ok: 'Fine for a while', short: 'Keep it short', vshort: 'Quick trips only' } as const;
  const big = (h: HourPlan) => (isFinite(h.warn.stats.p50) ? `${Math.round(h.warn.stats.p50)}${THIN}min` : `${H / 60}${THIN}h+`);
  const bestH = best >= 0 ? ready[best] : null;

  return (
    <section className="slab reveal" style={{ animationDelay: '60ms' }}>
      <h2><Art name="calendar" /> <span>Best time to go out</span></h2>
      {bestH ? (
        <p className="plain-lead">
          Go at <b>{hourLabel(bestH.t)}</b>. A typical person has about <b>{big(bestH)}</b> before their first warning
          {plan[0] && best !== 0 ? <>, compared with <b>{big(plan[0])}</b> right now.</> : '.'}
        </p>
      ) : <p className="plain-lead muted">Working it out… {ready.length}/{plan.length} hours</p>}
      <p className="muted plain-sub">Each box is one hour. The number is how long a typical person can stay out before their hands get clumsy or skin risks frostbite. Bigger is better.</p>
      <div className="hour-grid">
        {plan.map((h, i) => {
          if (!h) return <div key={i} className="hour-box pending" />;
          const lv = level(h);
          return (
            <button key={i} type="button" className={`hour-box lv-${lv}${i === best ? ' best' : ''}${i === shown ? ' sel' : ''}`} onClick={() => setSel(i)} aria-pressed={i === shown}>
              <span className="hb-time">{i === 0 ? 'Now' : hourLabel(h.t)}{i === best ? <em>Best</em> : null}</span>
              <span className="hb-num">{big(h)}</span>
              <span className="hb-word">{h.wet ? 'Wet · ' : ''}{word[lv]}</span>
            </button>
          );
        })}
      </div>
      {h0 && (
        <div className="readout day-readout">
          <b>{shown === 0 ? 'Now' : hourLabel(h0.t)}</b>
          <span>{temp(h0.airC, units)}, wind {wind(h0.windMs, units, 0)}{h0.wet ? `, rain or snow (${h0.precipMm.toFixed(1)}${THIN}mm)` : ''}</span>
          <span>Typical person: about {fm(h0.warn.stats.p50)}. The coldest 1 in 10: about {fm(h0.warn.stats.p10)}.</span>
          <span>{h0.warn.first ? (h0.warn.first.kind === 'impair' ? 'Hands get clumsy first.' : `${PART_SPECS[h0.warn.first.part].label} is first to risk frostbite.`) : 'Most people get no warning within 3 hours.'}</span>
        </div>
      )}
      <p className="footnote">
        Hourly weather from Open-Meteo{weatherStamp ? `, fetched ${new Date(weatherStamp).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : ''}. Rain or snow counts as wet clothes. {DAY_RUNS} simulated people per hour; more detail on the Stats tab.
      </p>
    </section>
  );
}

// ---------- Crew ----------
let nextId = 0;
const newMember = (n: number): CrewMember => ({
  id: `m${Date.now().toString(36)}${nextId++}`, name: `Person ${n}`,
  gloves: 'insulated', boots: 'winter', headwear: 'hat', activity: 'walking', riskFactors: [],
});

function CrewSection({ conditions, personal, units, crew, setCrew }: Props) {
  // "You" always mirrors the Forecast tab's gear and your personalization.
  const you: CrewMember = { id: 'you', name: 'You', gloves: conditions.gloves, boots: conditions.boots, headwear: conditions.headwear, activity: conditions.activity, riskFactors: personal.riskFactors, isYou: true };
  const members = [you, ...crew];
  const env = { airC: conditions.airC, windMs: conditions.windMs, wet: conditions.wet };
  const { plan, pending } = useCrewPlan(members, env, personal.perfusionMult);
  const byId = new Map(plan?.members.map((m) => [m.id, m.warn]) ?? []);
  const weakest = plan?.weakestId ? members.find((m) => m.id === plan.weakestId) : null;
  const weakFirst = plan?.weakestId ? byId.get(plan.weakestId)?.first : null;
  const update = (id: string, patch: Partial<CrewMember>) => setCrew(crew.map((m) => (m.id === id ? { ...m, ...patch } : m)));

  return (
    <section className="slab reveal" style={{ animationDelay: '120ms' }}>
      <h2><Art name="crew" /> <span>Going as a group</span> <span className="hint">{pending ? 'updating' : 'same weather for everyone'}</span></h2>
      <div className="crew-head">
        {plan?.turnaroundMin != null && weakest ? (
          <>
            <div className="crew-big">Turn back within <span className="mono">{mins(plan.turnaroundMin)}{THIN}min</span></div>
            <div className="muted">{weakest.isYou ? 'You get' : `${weakest.name} gets`} cold first: {weakFirst?.kind === 'frost' ? `${PART_SPECS[weakFirst.part].label.toLowerCase()} could start to freeze` : 'hands get numb and clumsy'}. Plan the whole trip around this.</div>
          </>
        ) : (
          <div className="crew-big">{plan ? `No one reaches a warning within ${H}${THIN}min` : 'Computing…'}</div>
        )}
      </div>



      <ul className="crew-list">
        {members.map((m) => {
          const w = byId.get(m.id);
          return (
            <li key={m.id}>
              <div className="crew-row-top">
                {m.isYou ? <span className="crew-you">You</span> : (
                  <input className="crew-input" aria-label="Name" value={m.name} maxLength={24} onChange={(e) => update(m.id, { name: e.target.value })} />
                )}
                <span className={`crew-val${m.id === plan?.weakestId ? ' weak' : ''}`}>{w ? (isFinite(w.stats.p10) ? <>head in after <b className="mono">{mins(w.stats.p10)}{THIN}min</b></> : 'fine for 3 h+') : '…'}</span>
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
        Times are cautious: they're when the coldest 1 in 10 people like that person would get a first warning. Everyone has the same weather, so differences come from clothing and activity. {temp(conditions.airC, units)}, wind {wind(conditions.windMs, units, 0)}.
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
