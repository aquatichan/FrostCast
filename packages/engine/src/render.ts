/**
 * Display-side helpers: the numbers a user sees, rounded the conservative way, plus the
 * "digest" handed to the advice layer. The digest is the ONLY source of numbers the AI may cite.
 */

import { floorMin } from "./forecast";
import {
  BODY_PARTS,
  type Activity,
  type Band,
  type BodyPart,
  type Forecast,
  type GearMap,
  type MetricId,
  type Scenario,
} from "./types";

export interface DisplayBand {
  /** Whole minutes rounded down, or null if not reached within the horizon. */
  low: number | null;
  mid: number | null;
  high: number | null;
}

export function displayBand(b: Band | null): DisplayBand | null {
  if (!b) return null;
  const f = (x: number | null) => (x === null ? null : floorMin(x));
  return { low: f(b.low), mid: f(b.mid), high: f(b.high) };
}

/** "18 to 30 min", "about 18 min or more (upper end beyond 180 min)", "not reached in 180 min". */
export function formatBand(b: DisplayBand | null, horizonMin: number): string {
  if (!b) return "not applicable";
  if (b.low === null) return `not reached within ${horizonMin} min`;
  if (b.high === null) return `${b.low} min or more (upper end beyond ${horizonMin} min)`;
  if (b.low === b.high) return `about ${b.low} min`;
  return `${b.low} to ${b.high} min`;
}

export interface ForecastDigest {
  engineVersion: string;
  horizonMin: number;
  headlineMin: number | null;
  headlinePart: BodyPart | null;
  headlineMetric: MetricId | null;
  parts: Record<BodyPart, { clumsy: DisplayBand | null; frostbiteRisk: DisplayBand }>;
  env: { airTempC: number; windMs: number; wetnessPct: number; activity: Activity };
  gear: GearMap;
  /** Every number the AI is allowed to quote (absolute values). */
  allowedNumbers: number[];
}

export function makeDigest(f: Forecast, s: Scenario): ForecastDigest {
  const env0 = s.segments[0]!.env;
  const parts = {} as ForecastDigest["parts"];
  const nums = new Set<number>([5, 10, f.horizonMin]);
  for (const p of BODY_PARTS) {
    const clumsy = displayBand(f.parts[p].clumsy);
    const frost = displayBand(f.parts[p].frostbiteRisk)!;
    parts[p] = { clumsy, frostbiteRisk: frost };
    for (const b of [clumsy, frost]) {
      if (!b) continue;
      for (const v of [b.low, b.mid, b.high]) if (v !== null) nums.add(v);
    }
  }
  const airTempC = Math.round(env0.airTempC);
  const windMs = Math.round(env0.windMs * 10) / 10;
  const wetnessPct = Math.round(env0.wetness * 100);
  nums.add(Math.abs(airTempC));
  nums.add(Math.abs(windMs));
  nums.add(wetnessPct);
  if (f.headline.actWithinMin !== null) nums.add(f.headline.actWithinMin);
  return {
    engineVersion: f.engineVersion,
    horizonMin: f.horizonMin,
    headlineMin: f.headline.actWithinMin,
    headlinePart: f.headline.part,
    headlineMetric: f.headline.metric,
    parts,
    env: { airTempC, windMs, wetnessPct, activity: env0.activity },
    gear: s.gear,
    allowedNumbers: Array.from(nums).sort((a, b) => a - b),
  };
}
