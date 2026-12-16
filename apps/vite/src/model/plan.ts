// Planning: when to go out today, and when a group should turn back.
// Both reduce a forecast to one number per simulated person: minutes until their FIRST warning,
// i.e. clumsy hands or frostbite risk on any part, whichever comes first for that person.
import { SEED, DT_SEC, sampleDraws, timeStats, type Personal, type TimeStats } from './forecast';
import { simulatePart } from './thermal';
import { FROSTBITE_C, FROSTBITE_EARLY_C, PART_SPECS, PARTS, type Conditions, type PartId, type RiskFactor } from './params';

export const PLAN_HORIZON_MIN = 180;
export const PLAN_RUNS = 100;
/** Fewer people per hour keeps 24 hours under about a second on a laptop; the bands stay honest (n is shown). */
export const DAY_RUNS = 64;

export type FirstKind = 'impair' | 'frost';
export interface FirstWarning {
  stats: TimeStats;
  /** Which event most often comes first, and in what share of the people who reach any. */
  first: { part: PartId; kind: FirstKind; share: number } | null;
}

export function firstWarning(c: Conditions, personal: Personal, runs = PLAN_RUNS, minutes = PLAN_HORIZON_MIN): FirstWarning {
  const draws = sampleDraws(runs, personal, SEED);
  const times: number[] = [];
  const counts = new Map<string, number>();
  for (const d of draws) {
    // Clumsy hands first: it is usually the earliest event, and it bounds the frostbite runs below.
    const th = (p: PartId) => ({ impair: PART_SPECS[p].impairC, frost: FROSTBITE_C, frostEarly: FROSTBITE_EARLY_C });
    const hands = simulatePart('hands', c, d, { minutes, dtSec: DT_SEC }, th('hands'));
    let best = Math.min(hands.tImpair, hands.tFrost);
    let who = hands.tImpair <= hands.tFrost ? 'hands:impair' : 'hands:frost';
    for (const p of PARTS) {
      if (p === 'hands') continue;
      // Only simulate as far as the earliest event so far: nothing later can change the answer.
      const lim = isFinite(best) ? Math.min(minutes, Math.ceil(best) + 1) : minutes;
      const r = simulatePart(p, c, d, { minutes: lim, dtSec: DT_SEC }, th(p));
      if (r.tFrost < best) { best = r.tFrost; who = `${p}:frost`; }
    }
    times.push(best);
    if (isFinite(best)) counts.set(who, (counts.get(who) ?? 0) + 1);
  }
  const stats = timeStats(times);
  let first: FirstWarning['first'] = null;
  if (stats.reached > 0) {
    const [key, k] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    const [part, kind] = key.split(':') as [PartId, FirstKind];
    first = { part, kind, share: k / stats.reached };
  }
  return { stats, first };
}

// ---------- Today, hour by hour ----------
export interface HourWx { t: number; airC: number; windMs: number; precipMm: number }
export interface HourPlan extends HourWx { warn: FirstWarning; wet: boolean }

export function planHour(h: HourWx, base: Conditions, personal: Personal): HourPlan {
  const wet = base.wet || h.precipMm > 0;
  return { ...h, wet, warn: firstWarning({ ...base, airC: h.airC, windMs: h.windMs, wet }, personal, DAY_RUNS) };
}

export function dayPlan(hours: HourWx[], base: Conditions, personal: Personal): HourPlan[] {
  return hours.map((h) => planHour(h, base, personal));
}

/** The hour with the longest median time to first warning (earliest wins ties). */
export function bestHour(plan: HourPlan[]): number {
  let best = -1, score = -1;
  plan.forEach((h, i) => {
    const s = isFinite(h.warn.stats.p50) ? h.warn.stats.p50 : PLAN_HORIZON_MIN + 1;
    if (s > score) { score = s; best = i; }
  });
  return best;
}

// ---------- Crew ----------
// Same idea as the backend's crew planner (packages/engine/src/crew.ts): the weakest member sets
// the group's turnaround. Here it runs on this app's model so every number on screen agrees.
export const MAX_CREW = 12;
export interface CrewMember {
  id: string;
  name: string;
  gloves: Conditions['gloves'];
  boots: Conditions['boots'];
  headwear: Conditions['headwear'];
  activity: Conditions['activity'];
  riskFactors: RiskFactor[];
  /** The phone's owner: their tap-test personalization applies. */
  isYou?: boolean;
}
export interface CrewResult { id: string; warn: FirstWarning }
export interface CrewPlan { members: CrewResult[]; turnaroundMin: number | null; weakestId: string | null }

export function planCrew(members: CrewMember[], env: Pick<Conditions, 'airC' | 'windMs' | 'wet'>, youPerfusion: number): CrewPlan {
  const results = members.slice(0, MAX_CREW).map((m) => ({
    id: m.id,
    // Common random numbers: everyone gets the same simulated bodies, so differences come from gear.
    warn: firstWarning(
      { ...env, gloves: m.gloves, boots: m.boots, headwear: m.headwear, activity: m.activity },
      { perfusionMult: m.isYou ? youPerfusion : 1, riskFactors: m.riskFactors },
    ),
  }));
  let weakest: CrewResult | null = null;
  for (const r of results) {
    if (!isFinite(r.warn.stats.p10)) continue;
    if (!weakest || r.warn.stats.p10 < weakest.warn.stats.p10) weakest = r;
  }
  return { members: results, turnaroundMin: weakest ? weakest.warn.stats.p10 : null, weakestId: weakest?.id ?? null };
}
