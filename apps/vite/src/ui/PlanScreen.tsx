import { useMemo, useState } from 'react';
import { PLAN_HORIZON_MIN, DAY_RUNS, MAX_CREW, bestHour, type CrewMember, type HourPlan } from '../model/plan';
import { useCrewPlan, useDayPlan } from '../model/usePlan';
import { GEAR_LABELS, GEAR_PHRASE, PART_SPECS, RISK_FACTORS, type Conditions, type RiskFactor } from '../model/params';
import type { Personal } from '../model/forecast';
import { mins, temp, wind, THIN } from '../fmt';
import { FORECAST_HOURS, upcomingHours, type UnitSystem, type WeatherReading } from '../services';
import { planDays } from './planDays';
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
  weather: WeatherReading | null;
  now: number;
}

const H = PLAN_HORIZON_MIN;
const fm = (x: number) => (isFinite(x) ? `${mins(x)}${THIN}min` : `>${H}${THIN}min`);
const duration = (m: number) => Number.isFinite(m) ? `${m < 1 ? '<1' : Math.round(m)}${THIN}min` : `${H / 60}${THIN}h+`;

export function PlanScreen(p: Props) {
  return (
    <div className="grid">
      <DayPlanSection key={p.weather?.fetchedAt} {...p} />
      <ShiftSection conditions={p.conditions} personal={p.personal} units={p.units} />
      <CrewSection {...p} />
    </div>
  );
}

function DayPlanSection({ conditions, personal, units, online, onWeather, weather, now }: Props) {
  const hours = upcomingHours(weather, FORECAST_HOURS, now);
  const { plan, done } = useDayPlan(hours, conditions, personal);
  const [dayKey, setDayKey] = useState<number | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const timeZone = weather?.timeZone;
  const clock = useMemo(() => new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' }), [timeZone]);
  const stamp = useMemo(() => new Intl.DateTimeFormat('en-US', {
    timeZone, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  }).format, [timeZone]);

  if (!hours || !weather) {
    return (
      <section className="slab t1 reveal day-plan">
        <h2><Art name="calendar" /> <span>Plan the next 48 hours</span></h2>
        <p className="plain-lead">{weather?.hourly ? 'Your saved hours have passed.' : 'Get the hourly weather to compare today and tomorrow.'}</p>
        <p className="plain-sub">{online ? 'Choose a city on Forecast or get weather here. The saved hours work offline.' : 'Connect once to save new hours. You can still plan breaks and group trips below.'}</p>
        {online && <button className="btn ghost small" onClick={onWeather}><Icon name="locate" /> {weather ? 'Refresh saved forecast' : 'Get local weather'}</button>}
      </section>
    );
  }

  const days = planDays(hours, now, timeZone);
  const day = days.find(d => d.key === dayKey) ?? days[0];
  const entries = day.indices.map(i => plan[i]?.t === hours[i].t ? plan[i] : null);
  const ready = entries.filter((h): h is HourPlan => !!h);
  const best = ready.length === entries.length ? ready[bestHour(ready)] : null;
  const shown = ready.find(h => h.t === selected) ?? best;
  const hour = (t: number) => t <= now ? 'Now' : clock.format(t).replace(':00', '');
  const place = weather.place?.split(',')[0] || 'your location';

  return (
    <section className="slab t1 reveal day-plan">
      <h2><Art name="calendar" /> <span>Best time to go out</span></h2>
      <p className="plain-lead" aria-live="polite">
        {best ? <>
          <b>{best.t <= now ? 'Now' : `${day.label} at ${hour(best.t)}`}</b>
          {ready.length > 1 ? ` looks best${best.t <= now ? ' today' : ''}` : ' is the only hour saved for this day'}.
          {' '}Expect <b>{isFinite(best.warn.stats.p50) ? duration(best.warn.stats.p50) : 'over 3 hours'}</b> before the first warning.
        </>
          : <>Comparing hours for {day.label.toLowerCase()}…</>}
      </p>
      <p className="plain-sub">Each box shows the time until clumsy hands or frostbite risk for a typical person in your gear.</p>
      <div className="seg plan-days" role="group" aria-label="Choose a day">
        {days.map(d => (
          <button key={d.key} type="button" aria-pressed={d === day} onClick={() => { setDayKey(d.key); setSelected(null); }}>
            {d.label}<small>{d.date}</small>
          </button>
        ))}
      </div>
      <p className="plan-place">{place} · {timeZone ? 'local time' : 'device time'} · {done ? `${hours.length} of ${FORECAST_HOURS} hours available` : `Checking ${hours.length} hours…`}</p>
      {shown && (
        <div className="readout day-readout" aria-live="polite">
          <b>{stamp(Math.max(now, shown.t))}</b>
          <span>{temp(shown.airC, units)}, wind {wind(shown.windMs, units, 0)}{shown.precipMm > 0 ? ', rain or snow' : shown.wet ? ', wet gear' : ''}</span>
          <span>{isFinite(shown.warn.stats.p10) ? `People who get cold fastest may get a warning in ${fm(shown.warn.stats.p10)}.` : 'No early warning expected within 3 hours.'}</span>
          {shown.warn.first && <span>{shown.warn.first.kind === 'impair' ? 'Watch for clumsy hands first.' : `Watch for frostbite risk on your ${PART_SPECS[shown.warn.first.part].label.toLowerCase()} first.`}</span>}
        </div>
      )}
      <div className="hour-grid" role="group" aria-label={`Start times for ${day.date}`}>
        {entries.map((h, i) => {
          if (!h) return <div key={hours[day.indices[i]].t} className="hour-box pending" />;
          const warning = h.warn.first?.kind === 'frost' && h.warn.stats.p50 < 20;
          return (
            <button key={h.t} type="button" className={`hour-box${warning ? ' frost' : ''}${h === best ? ' best' : ''}`}
              onClick={() => setSelected(h.t)} aria-pressed={h === shown} aria-label={`${stamp(h.t)}, ${duration(h.warn.stats.p50)} until a warning${h === best ? ', best' : ''}${h.wet ? ', wet' : ''}`}>
              <span className="hb-time">{hour(h.t)}</span>
              <span className="hb-num">{duration(h.warn.stats.p50)}</span>
              <span className="hb-word">{h === best ? 'Best' : ''}{h.wet ? h === best ? ' · Wet' : 'Wet' : ''}</span>
            </button>
          );
        })}
      </div>
      <div className="row-gap">
        <span className="trip-sub">Open-Meteo · saved {stamp(weather.fetchedAt)}{!online && ' · offline'}</span>
        {online && <button className="btn ghost small" onClick={onWeather}>Refresh hours</button>}
      </div>
      <p className="footnote">Each hour starts a separate trip in that hour’s weather. Rain or snow counts as wet gear. We compare {DAY_RUNS} simulated people per hour.</p>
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
