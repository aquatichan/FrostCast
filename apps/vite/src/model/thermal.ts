// Adapter onto @frostcast/engine, the shared physics core that the API and the Next.js app also use.
// This app keeps its own UI vocabulary (gloves / boots / headwear, walking, "wet") and its own
// statistics, but every skin-temperature trajectory comes from the engine's two-node model, so the
// same inputs and seed give the same minutes here, in /api/forecast and in apps/web.
import {
  BODY_PARTS, CLO_TO_R, H_NATURAL, H_RADIATIVE, H_WIND_COEF, H_WIND_EXP, PART_SPECS as ENGINE_SPECS,
  bodyWindFrom10m, mulberry32, nominalRunParams, riskAdjustment, runSeed, sampleRunParams, simulateRun,
  type Activity as EngineActivity, type EnvironmentSegment, type GearLevel, type RiskFactor as EngineRisk, type RunParams,
} from '@frostcast/engine';
import type { Activity, Boots, Conditions, Gloves, Headwear, PartId, RiskFactor } from './params';

/** Engine wetness used when this app says "wet" (the engine also samples an offset per run). */
export const WET_LEVEL = 0.7;

// ---------- Mapping this app's inputs onto the engine's ----------
export const GLOVE_LEVEL: Record<Gloves, GearLevel> = { none: 'bare', liner: 'light', insulated: 'medium', mittens: 'heavy' };
export const BOOT_LEVEL: Record<Boots, GearLevel> = { sneakers: 'light', insulated: 'medium', winter: 'heavy' };
/** A hat covers the ears; only a face mask covers the nose. */
export const EAR_LEVEL: Record<Headwear, GearLevel> = { none: 'bare', hat: 'medium', hatMask: 'medium' };
export const NOSE_LEVEL: Record<Headwear, GearLevel> = { none: 'bare', hat: 'bare', hatMask: 'light' };
export const ACTIVITY_LEVEL: Record<Activity, EngineActivity> = { rest: 'rest', walking: 'light', active: 'heavy' };
export const RISK_MAP: Record<RiskFactor, EngineRisk> = {
  raynauds: 'raynauds', diabetes: 'diabetes', smoking: 'smoking', betaBlockers: 'beta_blocker',
  priorFrostbite: 'prior_cold_injury', alcohol: 'alcohol_or_drugs',
};

export function gearLevel(part: PartId, c: Conditions): GearLevel {
  return part === 'hands' ? GLOVE_LEVEL[c.gloves] : part === 'feet' ? BOOT_LEVEL[c.boots] : part === 'ears' ? EAR_LEVEL[c.headwear] : NOSE_LEVEL[c.headwear];
}

/** Environment over time. Getting wet partway (wetFromMin) becomes a second segment. */
export function segments(c: Conditions): EnvironmentSegment[] {
  const env = (wet: boolean) => ({ airTempC: c.airC, windMs: bodyWindFrom10m(Math.max(0, c.windMs)), wetness: wet ? WET_LEVEL : 0, activity: ACTIVITY_LEVEL[c.activity] });
  if (c.wet && c.wetFromMin != null && c.wetFromMin > 0) return [{ fromMin: 0, env: env(false) }, { fromMin: c.wetFromMin, env: env(true) }];
  return [{ fromMin: 0, env: env(c.wet) }];
}

// ---------- Simulated people ----------
/**
 * One simulated person. With `run` set, parameters are drawn exactly as the engine's forecast()
 * draws run `index` for `seed`. Without it, the engine's nominal (central) parameters are used.
 */
export interface Draw {
  /** Personal perfusion multiplier (hand checks). */
  perfusion: number;
  risk: { mult: number; sigma: number };
  run: { seed: number; index: number } | null;
}

export const TYPICAL: Draw = { perfusion: 1, risk: { mult: 1, sigma: 0.25 }, run: null };

export function riskOf(factors: RiskFactor[]) {
  return riskAdjustment(factors.map((f) => RISK_MAP[f]));
}

export function runParams(part: PartId, d: Draw): RunParams {
  const spec = ENGINE_SPECS[part];
  if (!d.run) return nominalRunParams(d.perfusion * d.risk.mult, spec);
  const rng = mulberry32(runSeed(d.run.seed, d.run.index * 4 + BODY_PARTS.indexOf(part)));
  return sampleRunParams(rng, d.perfusion, d.risk, spec);
}

export interface SimOptions {
  minutes: number;
  /** Kept for callers; the engine picks its own step per part. */
  dtSec?: number;
  trace?: boolean;
  stopEarly?: boolean;
}

export interface SimResult {
  /** Minutes until skin first reaches each threshold, or Infinity if not within horizon. */
  tImpair: number;
  /** Frostbite risk: skin at or below 2 °C, the highest skin temperature with reported injury. */
  tFrost: number;
  /** Tissue freezing, −0.55 °C. */
  tFreeze: number;
  skin?: Float32Array;
  finalSkin: number;
}

/** First crossing of `th` in a per-minute trace, linearly interpolated. */
function crossing(skin: Float32Array, th: number): number {
  if (skin[0] <= th) return 0;
  for (let m = 1; m < skin.length; m++) if (skin[m] <= th) return m - 1 + (skin[m - 1] - th) / (skin[m - 1] - skin[m]);
  return Infinity;
}

export function simulatePart(part: PartId, c: Conditions, d: Draw, opts: SimOptions, thresholds: { impair: number }): SimResult {
  const r = simulateRun(ENGINE_SPECS[part], runParams(part, d), gearLevel(part, c), segments(c), Math.max(1, Math.ceil(opts.minutes)));
  // Hands use the engine's own clumsy-hands crossing (15 °C). Other parts get this app's numbness threshold.
  const tImpair = part === 'hands' ? r.clumsyMin : crossing(r.skinPerMin, thresholds.impair);
  return { tImpair, tFrost: r.frostbiteRiskMin, tFreeze: r.freezingMin, skin: r.skinPerMin, finalSkin: r.skinPerMin[r.skinPerMin.length - 1] };
}

// ---------- Heat balance (Stats tab) ----------
export interface SurfaceBreakdown {
  /** Wind at the body after the 10 m → body factor and this person's exposure, m/s. */
  vPart: number;
  /** Gear insulation, dry and after wetness, m²·K/W. */
  rDry: number;
  rEff: number;
  hConv: number;
  hRad: number;
  /** Extra surface loss from evaporation when wet, W/(m²·K). */
  hEvap: number;
  /** Overall conductance skin → air, W/(m²·K). */
  U: number;
}

/** The engine's surface terms at the start of exposure, written out for the table. */
export function surfaceBreakdown(part: PartId, c: Conditions, d: Draw): SurfaceBreakdown {
  const rp = runParams(part, d);
  const env = segments(c)[0].env;
  const vPart = env.windMs * rp.windScale;
  const hConv = H_NATURAL + H_WIND_COEF * Math.pow(vPart, H_WIND_EXP);
  const wet = env.wetness > 0 ? Math.min(1, Math.max(0, env.wetness + rp.wetOffset)) : 0;
  const hEvap = (hConv + H_RADIATIVE) * rp.wetSurfaceGain * wet;
  const rDry = CLO_TO_R * ENGINE_SPECS[part].cloByGear[gearLevel(part, c)] * rp.cloScale;
  const rEff = rDry * (1 - rp.wetInsulationLoss * wet);
  const U = 1 / (rEff + 1 / (hConv + H_RADIATIVE + hEvap));
  return { vPart, rDry, rEff, hConv, hRad: H_RADIATIVE, hEvap, U };
}

export const ENGINE_START_SKIN: Record<PartId, number> = {
  hands: ENGINE_SPECS.hands.startSkinC, feet: ENGINE_SPECS.feet.startSkinC, ears: ENGINE_SPECS.ears.startSkinC, nose: ENGINE_SPECS.nose.startSkinC,
};

// ---------- Arbitrary schedules (work / warm-up cycles) ----------
/** A warm room for breaks: 20 °C, still air, dry, resting. */
export const WARM_ROOM = { airTempC: 20, windMs: 0, wetness: 0, activity: 'rest' as const };

/** Outdoor environment for these conditions (first segment of segments()). */
export function outdoorEnv(c: Conditions) {
  return segments({ ...c, wetFromMin: undefined })[0].env;
}

/** Run the engine on an explicit schedule. Returns the raw engine result. */
export function simulateSchedule(part: PartId, c: Conditions, d: Draw, segs: EnvironmentSegment[], minutes: number) {
  return simulateRun(ENGINE_SPECS[part], runParams(part, d), gearLevel(part, c), segs, Math.max(1, Math.ceil(minutes)));
}
