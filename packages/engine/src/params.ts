/**
 * Model parameters and their uncertainty ranges.
 *
 * HONESTY NOTE (also in docs/BACKEND.md): these values are modeling assumptions chosen for
 * physical plausibility. Only the HAND parameters were tuned, and only against one published
 * point (hand skin 29.9 C -> 19.5 C in 10 min at 10 C, light clothing). Ear and nose geometry,
 * thermal mass and perfusion were set from rough anatomy and plausible indoor skin temperatures
 * (about 30 C). We looked at the NWS cell while choosing perfusion (0.1 to 0.8 W/K scanned) and
 * kept the value that gave plausible indoor skin, so the check is not fully blind. The model predicts frostbite risk for bare
 * ears and nose roughly 5x sooner than the NWS chart's face-skin time (see `npm run calibrate`).
 * That miss is reported, not hidden. Feet parameters are untuned assumptions.
 * Risk-factor effect sizes are conservative assumptions, not published numbers.
 */

import type { Activity, BodyPart, GearLevel, RiskFactor } from "./types";
import { clamp, lognormal, normal, triangular, uniform, type Rng } from "./rng";

export const ENGINE_VERSION = "0.1.0";

/** Arterial blood temperature, deg C. */
export const T_ARTERIAL_C = 36.5;
/** Natural-convection + radiation heat transfer for a bare surface in still air, W/(m^2 K). */
export const H_NATURAL = 3.5;
export const H_RADIATIVE = 4.5;
/** Forced convection: h = H_WIND_COEF * v^H_WIND_EXP (v in m/s). Assumed correlation form. */
export const H_WIND_COEF = 8.3;
export const H_WIND_EXP = 0.6;
/** Reference environment used to make the starting state a steady state. */
export const REFERENCE_AIR_C = 22;

/** 1 clo = 0.155 m^2 K / W. */
export const CLO_TO_R = 0.155;

/** Thresholds in skin temperature, deg C. */
export const THRESHOLDS = {
  /** Minimum finger skin temperature for good hand function (Heus et al. 1995 review, per project brief). */
  clumsyC: 15,
  /** Highest skin temperature at which frostbite injury has been reported. */
  frostbiteRiskC: 2,
  /** Typical tissue freezing point. */
  freezingC: -0.55,
} as const;

export interface PartSpec {
  part: BodyPart;
  areaM2: number;
  /** Heat capacity of the skin node, J/K. */
  csJperK: number;
  /** Heat capacity of the deeper tissue node, J/K. */
  ccJperK: number;
  /** Conductance between the nodes, W/K. */
  kcsWperK: number;
  /** Local metabolic heat, W. */
  qMetW: number;
  /** Skin temperature at the start of exposure (comfortable indoors), deg C. */
  startSkinC: number;
  /** Integration step, seconds. Must divide 60. */
  dtSec: number;
  /** Intrinsic insulation by gear level, clo. Assumed values. */
  cloByGear: Record<GearLevel, number>;
  /** Hand-function threshold applies to hands only. */
  hasClumsy: boolean;
  /** Vasoconstriction curve: perfusion fraction vs skin temperature. */
  vasoHalfC: number;
  vasoWidthC: number;
  /**
   * Optional explicit perfusion conductance at full dilation, W/K. When set, the starting state is the
   * steady state in the reference environment (start skin temperature is an output). When omitted,
   * perfusion is derived from `startSkinC` so that the start state is steady.
   */
  w0WperK?: number;
  /** Floor of the perfusion fraction at cold skin: nominal value and sampled range. */
  vasoFloorNominal: number;
  vasoFloorRange: readonly [number, number];
}

export const PART_SPECS: Record<BodyPart, PartSpec> = {
  hands: {
    part: "hands",
    areaM2: 0.07,
    csJperK: 120,
    ccJperK: 350,
    kcsWperK: 1.8,
    qMetW: 0.5,
    startSkinC: 31,
    dtSec: 10,
    cloByGear: { bare: 0, light: 0.3, medium: 0.8, heavy: 1.8 },
    hasClumsy: true,
    vasoHalfC: 26,
    vasoWidthC: 3,
    vasoFloorNominal: 0.1,
    vasoFloorRange: [0.03, 0.3],
  },
  feet: {
    part: "feet",
    areaM2: 0.05,
    csJperK: 300,
    ccJperK: 900,
    kcsWperK: 1.5,
    qMetW: 0.6,
    startSkinC: 30,
    dtSec: 10,
    cloByGear: { bare: 0, light: 0.6, medium: 1.5, heavy: 2.8 },
    hasClumsy: false,
    vasoHalfC: 26,
    vasoWidthC: 3,
    vasoFloorNominal: 0.1,
    vasoFloorRange: [0.03, 0.3],
  },
  ears: {
    part: "ears",
    areaM2: 0.007,
    csJperK: 35,
    ccJperK: 60,
    kcsWperK: 0.25,
    qMetW: 0.05,
    startSkinC: 27,
    w0WperK: 0.1,
    dtSec: 5,
    cloByGear: { bare: 0, light: 0.4, medium: 1.0, heavy: 1.8 },
    hasClumsy: false,
    vasoHalfC: 20,
    vasoWidthC: 3,
    vasoFloorNominal: 0.45,
    vasoFloorRange: [0.25, 0.7],
  },
  nose: {
    part: "nose",
    areaM2: 0.006,
    csJperK: 25,
    ccJperK: 50,
    kcsWperK: 0.25,
    qMetW: 0.04,
    startSkinC: 28,
    w0WperK: 0.1,
    dtSec: 5,
    cloByGear: { bare: 0, light: 0.3, medium: 0.7, heavy: 1.2 },
    hasClumsy: false,
    vasoHalfC: 20,
    vasoWidthC: 3,
    vasoFloorNominal: 0.45,
    vasoFloorRange: [0.25, 0.7],
  },
};

export const ACTIVITY_PERFUSION: Record<Activity, number> = {
  rest: 1,
  light: 1.15,
  heavy: 1.3,
};

/** Conservative assumed effects on peripheral perfusion. NOT published effect sizes. */
export const RISK_EFFECTS: Record<RiskFactor, { perfusionMult: number; sigmaAdd: number }> = {
  raynauds: { perfusionMult: 0.6, sigmaAdd: 0.1 },
  peripheral_vascular_disease: { perfusionMult: 0.65, sigmaAdd: 0.1 },
  diabetes: { perfusionMult: 0.85, sigmaAdd: 0.05 },
  smoking: { perfusionMult: 0.85, sigmaAdd: 0.05 },
  beta_blocker: { perfusionMult: 0.85, sigmaAdd: 0.05 },
  alcohol_or_drugs: { perfusionMult: 0.8, sigmaAdd: 0.05 },
  prior_cold_injury: { perfusionMult: 0.8, sigmaAdd: 0.05 },
};

export const BASE_PERFUSION_SIGMA = 0.25;
export const MAX_PERFUSION_SIGMA = 0.5;
export const MIN_RISK_PERFUSION_MULT = 0.35;

export function riskAdjustment(factors: readonly RiskFactor[]): { mult: number; sigma: number } {
  const unique = Array.from(new Set(factors));
  let mult = 1;
  let sigma = BASE_PERFUSION_SIGMA;
  for (const f of unique) {
    mult *= RISK_EFFECTS[f].perfusionMult;
    sigma += RISK_EFFECTS[f].sigmaAdd;
  }
  return { mult: Math.max(MIN_RISK_PERFUSION_MULT, mult), sigma: Math.min(MAX_PERFUSION_SIGMA, sigma) };
}

/** One draw of the uncertain parameters. */
export interface RunParams {
  csScale: number;
  kcsScale: number;
  /** Multiplies perfusion: personalization * risk factors * random draw. */
  perfusionScale: number;
  cloScale: number;
  windScale: number;
  airOffsetC: number;
  wetOffset: number;
  /** Floor of the perfusion fraction at cold skin. Larger = stronger cold-induced vasodilation. */
  vasoFloor: number;
  vasoHalfOffsetC: number;
  /** Fraction of insulation lost when fully wet. */
  wetInsulationLoss: number;
  /** Extra surface heat loss when fully wet (evaporation), as a fraction of h. */
  wetSurfaceGain: number;
  startSkinOffsetC: number;
}

/** Deterministic central values, used for the estimator and for tests. */
export function nominalRunParams(perfusionScale = 1, spec?: PartSpec): RunParams {
  return {
    csScale: 1,
    kcsScale: 1,
    perfusionScale,
    cloScale: 1,
    windScale: 1,
    airOffsetC: 0,
    wetOffset: 0,
    vasoFloor: spec?.vasoFloorNominal ?? 0.1,
    vasoHalfOffsetC: 0,
    wetInsulationLoss: 0.5,
    wetSurfaceGain: 0.5,
    startSkinOffsetC: 0,
  };
}

export function sampleRunParams(
  rng: Rng,
  personalization: number,
  risk: { mult: number; sigma: number },
  spec: PartSpec,
): RunParams {
  return {
    csScale: lognormal(rng, 1, 0.15),
    kcsScale: lognormal(rng, 1, 0.15),
    perfusionScale: lognormal(rng, personalization * risk.mult, risk.sigma),
    cloScale: triangular(rng, 0.65, 1, 1.35),
    windScale: lognormal(rng, 1, 0.25),
    airOffsetC: clamp(normal(rng) * 1.0, -2.5, 2.5),
    wetOffset: clamp(normal(rng) * 0.08, -0.08, 0.2),
    vasoFloor: uniform(rng, spec.vasoFloorRange[0], spec.vasoFloorRange[1]),
    vasoHalfOffsetC: uniform(rng, -2, 2),
    wetInsulationLoss: uniform(rng, 0.3, 0.7),
    wetSurfaceGain: uniform(rng, 0.3, 0.8),
    startSkinOffsetC: clamp(normal(rng) * 0.8, -2, 2),
  };
}
