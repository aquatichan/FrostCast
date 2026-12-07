/**
 * Monte Carlo forecast: runs the thermal model with sampled parameters and summarizes the
 * time-to-threshold distribution per body part. Bands are the middle 80% (p10 to p90).
 */

import { ENGINE_VERSION, PART_SPECS, riskAdjustment, sampleRunParams } from "./params";
import { mulberry32, runSeed } from "./rng";
import { simulateRun } from "./thermal";
import {
  BODY_PARTS,
  type Band,
  type BodyPart,
  type Environment,
  type Forecast,
  type GearMap,
  type Headline,
  type MetricId,
  type PartForecast,
  type RiskFactor,
  type Scenario,
} from "./types";

export const DEFAULT_RUNS = 200;
export const DEFAULT_HORIZON_MIN = 180;

export function makeScenario(opts: {
  env: Environment;
  gear: GearMap;
  riskFactors?: RiskFactor[];
  perfusionMultiplier?: number;
  seed?: number;
  runs?: number;
  horizonMin?: number;
}): Scenario {
  return {
    gear: opts.gear,
    segments: [{ fromMin: 0, env: opts.env }],
    riskFactors: opts.riskFactors ?? [],
    perfusionMultiplier: opts.perfusionMultiplier ?? 1,
    seed: opts.seed ?? 1,
    runs: opts.runs ?? DEFAULT_RUNS,
    horizonMin: opts.horizonMin ?? DEFAULT_HORIZON_MIN,
  };
}

/** Nearest-rank quantile of an ascending array that may contain Infinity. Returns null for Infinity. */
function quantileOrNull(sortedAsc: number[], q: number): number | null {
  if (sortedAsc.length === 0) return null;
  const idx = Math.min(sortedAsc.length - 1, Math.max(0, Math.ceil(q * sortedAsc.length) - 1));
  const v = sortedAsc[idx]!;
  return Number.isFinite(v) ? v : null;
}

function bandFrom(times: number[]): Band {
  const sorted = [...times].sort((a, b) => a - b);
  const never = times.filter((t) => !Number.isFinite(t)).length / times.length;
  return {
    low: quantileOrNull(sorted, 0.1),
    mid: quantileOrNull(sorted, 0.5),
    high: quantileOrNull(sorted, 0.9),
    neverFraction: never,
  };
}

function quantileSeries(runs: Float32Array[], q: number, length: number): number[] {
  const out: number[] = new Array(length);
  const col = new Array<number>(runs.length);
  for (let m = 0; m < length; m++) {
    for (let r = 0; r < runs.length; r++) col[r] = runs[r]![m]!;
    col.sort((a, b) => a - b);
    const idx = Math.min(col.length - 1, Math.max(0, Math.ceil(q * col.length) - 1));
    out[m] = Math.round(col[idx]! * 100) / 100;
  }
  return out;
}

export function validateScenario(s: Scenario): string[] {
  const errs: string[] = [];
  if (!Array.isArray(s.segments) || s.segments.length === 0) errs.push("segments must be a non-empty array");
  else {
    if (s.segments[0]!.fromMin !== 0) errs.push("first segment must start at 0");
    for (let i = 1; i < s.segments.length; i++) {
      if (!(s.segments[i]!.fromMin > s.segments[i - 1]!.fromMin)) errs.push("segments must be strictly increasing in fromMin");
    }
    for (const seg of s.segments) {
      const e = seg.env;
      if (!Number.isFinite(e.airTempC) || e.airTempC < -80 || e.airTempC > 60) errs.push("airTempC out of range");
      if (!Number.isFinite(e.windMs) || e.windMs < 0 || e.windMs > 60) errs.push("windMs out of range");
      if (!Number.isFinite(e.wetness) || e.wetness < 0 || e.wetness > 1) errs.push("wetness must be in [0,1]");
      if (!["rest", "light", "heavy"].includes(e.activity)) errs.push("activity invalid");
    }
  }
  if (!Number.isFinite(s.perfusionMultiplier) || s.perfusionMultiplier <= 0 || s.perfusionMultiplier > 3) errs.push("perfusionMultiplier out of range");
  if (!Number.isInteger(s.runs) || s.runs < 20 || s.runs > 2000) errs.push("runs must be an integer in [20, 2000]");
  if (!Number.isFinite(s.horizonMin) || s.horizonMin < 10 || s.horizonMin > 480) errs.push("horizonMin must be in [10, 480]");
  if (!Number.isInteger(s.seed)) errs.push("seed must be an integer");
  for (const p of BODY_PARTS) if (!["bare", "light", "medium", "heavy"].includes(s.gear?.[p] as string)) errs.push(`gear.${p} invalid`);
  return errs;
}

export function forecastPart(part: BodyPart, scenario: Scenario): PartForecast {
  const spec = PART_SPECS[part];
  const risk = riskAdjustment(scenario.riskFactors);
  const gear = scenario.gear[part];

  const clumsy: number[] = [];
  const frost: number[] = [];
  const freeze: number[] = [];
  const traces: Float32Array[] = [];

  for (let i = 0; i < scenario.runs; i++) {
    const rng = mulberry32(runSeed(scenario.seed, i * 4 + BODY_PARTS.indexOf(part)));
    const rp = sampleRunParams(rng, scenario.perfusionMultiplier, risk, spec);
    const r = simulateRun(spec, rp, gear, scenario.segments, scenario.horizonMin);
    clumsy.push(r.clumsyMin);
    frost.push(r.frostbiteRiskMin);
    freeze.push(r.freezingMin);
    traces.push(r.skinPerMin);
  }

  const len = Math.floor(scenario.horizonMin) + 1;
  return {
    part,
    clumsy: spec.hasClumsy ? bandFrom(clumsy) : null,
    frostbiteRisk: bandFrom(frost),
    freezing: bandFrom(freeze),
    trajectory: {
      p10: quantileSeries(traces, 0.1, len),
      p50: quantileSeries(traces, 0.5, len),
      p90: quantileSeries(traces, 0.9, len),
    },
  };
}

/** Round DOWN to whole minutes. Rounding down never makes a warning later than the model says. */
export function floorMin(x: number): number {
  return Math.max(0, Math.floor(x));
}

export function computeHeadline(parts: Record<BodyPart, PartForecast>, horizonMin: number): Headline {
  let best: { min: number; part: BodyPart; metric: MetricId } | null = null;
  for (const p of BODY_PARTS) {
    const pf = parts[p];
    const candidates: Array<[MetricId, Band | null]> = [
      ["clumsy", pf.clumsy],
      ["frostbiteRisk", pf.frostbiteRisk],
    ];
    for (const [metric, band] of candidates) {
      if (band && band.low !== null && (best === null || band.low < best.min)) {
        best = { min: band.low, part: p, metric };
      }
    }
  }
  if (!best) {
    return {
      actWithinMin: null,
      part: null,
      metric: null,
      text: `The model does not reach a clumsy-hands or frostbite-risk threshold within ${horizonMin} minutes under these inputs. Conditions change, so keep checking your hands, feet, ears and nose.`,
    };
  }
  const m = floorMin(best.min);
  const what =
    best.metric === "clumsy"
      ? "your hands may get clumsy"
      : `${best.part === "hands" ? "your hands" : best.part === "feet" ? "your feet" : best.part === "ears" ? "your ears" : "your nose"} may reach frostbite risk`;
  const when = m === 0 ? "now" : `within about ${m} minute${m === 1 ? "" : "s"}`;
  return {
    actWithinMin: m,
    part: best.part,
    metric: best.metric,
    text: `Plan to warm up ${when}: ${what} ${m === 0 ? "already under these inputs" : "as early as that"}.`.replace("warm up now: ", "Warm up now: "),
  };
}

export function forecast(scenario: Scenario): Forecast {
  const errs = validateScenario(scenario);
  if (errs.length) throw new Error(`Invalid scenario: ${errs.join("; ")}`);
  const parts = {} as Record<BodyPart, PartForecast>;
  for (const p of BODY_PARTS) parts[p] = forecastPart(p, scenario);
  return {
    engineVersion: ENGINE_VERSION,
    horizonMin: scenario.horizonMin,
    runs: scenario.runs,
    seed: scenario.seed,
    perfusionMultiplier: scenario.perfusionMultiplier,
    parts,
    headline: computeHeadline(parts, scenario.horizonMin),
  };
}
