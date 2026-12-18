import { useState } from 'react';
import type { Personal } from '../model/forecast';
import type { Conditions, PartId } from '../model/params';
import { BREAK_MIN, SHIFT_MIN, acgihCell, type AcgihCell, type ShiftNeed, type ShiftPlan } from '../model/shift';
import { useWorkerResult } from '../model/usePlan';
import { temp, THIN } from '../fmt';
import { toF, toMph, type UnitSystem } from '../services';
import { Art } from './LowPolyIcons';

export const acgihText = (cell: AcgihCell) =>
  cell === 'none' ? 'no special schedule at this temperature and wind'
    : cell === 'stop' ? 'non-emergency work should stop'
      : `work up to ${cell.work}${THIN}min, with ${cell.breaks} ten-minute warm-up break${cell.breaks === 1 ? '' : 's'}`;

const LIMIT_TIP: Record<PartId, string> = {
  hands: 'Your hands set the limit. Warmer gloves or mittens would let you stay out longer.',
  feet: 'Your feet set the limit. Warmer boots or dry socks would let you stay out longer.',
  ears: 'Your ears set the limit. A hat that covers your ears would let you stay out longer.',
  nose: 'Your nose sets the limit. A face mask or neck gaiter over the nose would let you stay out longer.',
};

function scheduleText(p: ShiftPlan) {
  if (p.workMin >= SHIFT_MIN) return 'You can work the whole 4 hours. Take your usual breaks.';
  if (p.workMin === 0) return "Don't plan work out here dressed like this. Even 5-minute stints put most people at risk.";
  return null;
}

export function ShiftSection({ conditions: c, personal, units }: { conditions: Conditions; personal: Personal; units: UnitSystem }) {
  const [need, setNeed] = useState<ShiftNeed>('injury');
  const { result, pending } = useWorkerResult<{ typical: ShiftPlan; cautious: ShiftPlan }>({ kind: 'shift', c, personal, need });
  const ac = acgihCell(toF(c.airC), toMph(c.windMs));
  const t = result?.typical, k = result?.cautious;
  const windy = toMph(c.windMs) >= 5;
  return (
    <section className="slab reveal" style={{ animationDelay: '90ms' }}>
      <h2><Art name="clock" /> <span>Snow crews and drivers</span> <span className="hint">{pending ? 'working it out…' : `4 hours of outdoor work · ${BREAK_MIN}-minute warm-ups indoors`}</span></h2>
      <div className="seg" style={{ maxWidth: 440, marginBottom: 16 }}>
        <button aria-pressed={need === 'injury'} onClick={() => setNeed('injury')}>Avoid frostbite</button>
        <button aria-pressed={need === 'dexterity'} onClick={() => setNeed('dexterity')}>Keep hands nimble too</button>
      </div>
      {t && k ? (
        <>
          <p className="plain-lead">
            {scheduleText(t) ?? <>Work <b>{t.workMin}{THIN}min</b>, then warm up {BREAK_MIN}{THIN}min indoors. Repeat {t.breaks} times.</>}
          </p>
          <p className="plain-sub">
            {k.workMin === t.workMin ? 'That also protects the 1 in 10 people who get cold fastest.'
              : k.workMin === 0 ? 'For the 1 in 10 people who get cold fastest, even short stints are risky here.'
                : <>To also protect the 1 in 10 who get cold fastest: work <b>{k.workMin >= SHIFT_MIN ? 'the full 4 hours' : `${k.workMin}${THIN}min`}</b> at a time.</>}
          </p>
          <ul className="shift-facts">
            {t.limitPart && t.workMin < 60 && (
              <li>
                <b>What would let you work longer</b>
                <span>{LIMIT_TIP[t.limitPart]}</span>
              </li>
            )}
            {t.rewarmMin != null && t.handsAfterWorkC != null && (
              <li>
                <b>Is a 10-minute break enough?</b>
                <span>
                  After {t.workMin || 5}{THIN}min out, a typical person's fingers are about {temp(t.handsAfterWorkC, units)}. Indoors they take about {t.rewarmMin}{THIN}min to warm back up,
                  {t.rewarmMin <= BREAK_MIN ? ' so a 10-minute break is enough.' : ' so a 10-minute break is not enough: take longer breaks, or the next stint starts colder.'}
                </span>
              </li>
            )}
            <li>
              <b>Official guideline</b>
              <span>ACGIH's 4-hour schedule for heavy work at {temp(c.airC, units, 0)} and {Math.round(toMph(c.windMs))}{THIN}mph wind says: {acgihText(ac.cell)}.</span>
            </li>
            {windy && (
              <li>
                <b>Why we may be stricter in wind</b>
                <span>Our model cools an exposed nose faster in wind than both ACGIH and the National Weather Service chart suggest. Details on the Stats tab under Evidence.</span>
              </li>
            )}
          </ul>
        </>
      ) : <p className="plain-lead muted">Working it out…</p>}
      <p className="footnote">
        Simulates the whole shift (work, warm room at 20{THIN}°C, work, …) for 64 simulated people dressed like you, with the shared FrostCast engine.
        &ldquo;Typical&rdquo; = at least half get no warning all shift; &ldquo;1 in 10&rdquo; = at least 9 in 10 do. Warnings: frostbite risk (skin at 2{THIN}°C) on any part{need === 'dexterity' ? ', plus clumsy hands (finger skin 15 °C, Heus et al. 1995)' : ''}.
        ACGIH values from the ACGIH 2012 TLVs work/warm-up schedule (moderate to heavy work), as adapted by the University of Maryland. A model result, not a safety standard.
      </p>
    </section>
  );
}
