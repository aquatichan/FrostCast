import { describe, expect, it } from 'vitest';
import { bestHour, dayPlan, firstWarning, planCrew, type CrewMember } from '../src/model/plan';
import { forecast } from '../src/model/forecast';
import type { Conditions } from '../src/model/params';

const base: Conditions = { airC: -12, windMs: 6, wet: false, gloves: 'liner', boots: 'insulated', headwear: 'hat', activity: 'walking' };
const P = { perfusionMult: 1, riskFactors: [] };
const member = (id: string, patch: Partial<CrewMember> = {}): CrewMember =>
  ({ id, name: id, gloves: 'insulated', boots: 'winter', headwear: 'hat', activity: 'walking', riskFactors: [], ...patch });

describe('first warning', () => {
  it('is never later than clumsy hands alone (it is the per-person minimum)', () => {
    const w = firstWarning(base, P, 100);
    const f = forecast(base, P, 100, 180);
    expect(w.stats.p50).toBeLessThanOrEqual(f.parts.hands.impairStats.p50 + 1e-9);
    expect(w.first?.part).toBe('hands');
  });
  it('comes sooner in colder, windier weather', () => {
    const mild = firstWarning({ ...base, airC: -5, windMs: 3 }, P, 60).stats.p50;
    const harsh = firstWarning({ ...base, airC: -25, windMs: 12 }, P, 60).stats.p50;
    expect(harsh).toBeLessThan(mild);
  });
  it('wet gear makes it sooner', () => {
    expect(firstWarning({ ...base, wet: true }, P, 60).stats.p50).toBeLessThan(firstWarning(base, P, 60).stats.p50);
  });
});

describe('day plan', () => {
  it('picks the warmest, calmest hour as best and marks precipitation as wet', () => {
    const hours = [
      { t: 0, airC: -20, windMs: 10, precipMm: 0 },
      { t: 1, airC: -4, windMs: 2, precipMm: 0 },
      { t: 2, airC: -10, windMs: 6, precipMm: 0.4 },
    ];
    const plan = dayPlan(hours, base, P);
    expect(bestHour(plan)).toBe(1);
    expect(plan[2].wet).toBe(true);
    expect(plan[0].wet).toBe(false);
  });
});

describe('crew', () => {
  it('the least protected member sets the turnaround, at their P10', () => {
    const plan = planCrew([member('warm', { gloves: 'mittens' }), member('bare', { gloves: 'none', headwear: 'none' })], base, 1);
    expect(plan.weakestId).toBe('bare');
    const bare = plan.members.find((m) => m.id === 'bare')!;
    expect(plan.turnaroundMin).toBeCloseTo(bare.warn.stats.p10, 9);
  });
  it('identical members get identical results (same simulated bodies)', () => {
    const plan = planCrew([member('a'), member('b')], base, 1);
    expect(plan.members[0].warn.stats).toEqual(plan.members[1].warn.stats);
  });
  it('a risk factor makes that member sooner', () => {
    const plan = planCrew([member('a'), member('r', { riskFactors: ['raynauds'] })], base, 1);
    const [a, r] = plan.members;
    expect(r.warn.stats.p50).toBeLessThan(a.warn.stats.p50);
  });
});

import { simulatePart } from '../src/model/thermal';
import { PART_SPECS as PS } from '../src/model/params';
describe('got wet partway', () => {
  const base = { airC: -10, windMs: 5, wet: false, gloves: 'liner', boots: 'winter', headwear: 'hat', activity: 'walking' } as const;
  const d = { perfusion: 1, insulation: 1, windExposure: 1, wetness: 0.7, civd: 0.1 };
  const th = { impair: PS.hands.impairC, frost: -0.55, frostEarly: 2 };
  const t = (c: object) => simulatePart('hands', c as never, d, { minutes: 240 }, th).tImpair;
  it('sits between dry the whole way and wet the whole way', () => {
    const dry = t(base), wet = t({ ...base, wet: true }), mid = t({ ...base, wet: true, wetFromMin: 3 });
    expect(wet).toBeLessThan(dry);
    expect(mid).toBeGreaterThanOrEqual(wet);
    expect(mid).toBeLessThanOrEqual(dry);
  });
  it('getting wet at minute 0 is the same as wet from the start', () => {
    expect(t({ ...base, wet: true, wetFromMin: 0 })).toBe(t({ ...base, wet: true }));
  });
});
