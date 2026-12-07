/**
 * Shared types for the FrostCast engine. Everything here is plain data so it can
 * cross the client/server boundary as JSON.
 */

export type BodyPart = "hands" | "feet" | "ears" | "nose";
export const BODY_PARTS: readonly BodyPart[] = ["hands", "feet", "ears", "nose"] as const;

/** Coarse gear level. Each body part maps levels to insulation in `params.ts`. */
export type GearLevel = "bare" | "light" | "medium" | "heavy";
export const GEAR_LEVELS: readonly GearLevel[] = ["bare", "light", "medium", "heavy"] as const;

export type Activity = "rest" | "light" | "heavy";

export type RiskFactor =
  | "raynauds"
  | "peripheral_vascular_disease"
  | "diabetes"
  | "smoking"
  | "beta_blocker"
  | "alcohol_or_drugs"
  | "prior_cold_injury";

export const RISK_FACTORS: readonly RiskFactor[] = [
  "raynauds",
  "peripheral_vascular_disease",
  "diabetes",
  "smoking",
  "beta_blocker",
  "alcohol_or_drugs",
  "prior_cold_injury",
] as const;

/** Conditions at the body, not a weather-station reading. */
export interface Environment {
  /** Air temperature in degrees C. */
  airTempC: number;
  /** Wind speed at the body in m/s (already height-adjusted). */
  windMs: number;
  /** 0 = dry, 1 = soaked. Applies to gloves, socks and exposed skin. */
  wetness: number;
  activity: Activity;
}

/** The environment is allowed to change over time (wind picks up, you go indoors, etc). */
export interface EnvironmentSegment {
  /** Minutes since exposure started at which this environment begins. First must be 0. */
  fromMin: number;
  env: Environment;
}

export type GearMap = Record<BodyPart, GearLevel>;

export interface Scenario {
  gear: GearMap;
  /** At least one segment, sorted by fromMin, first fromMin === 0. */
  segments: EnvironmentSegment[];
  riskFactors: RiskFactor[];
  /** Personalization multiplier on perfusion. 1 = population default. */
  perfusionMultiplier: number;
  /** Seed for the Monte Carlo draw. Same seed + same inputs = same result. */
  seed: number;
  /** Number of Monte Carlo runs. */
  runs: number;
  /** Simulation horizon in minutes. */
  horizonMin: number;
}

/** Minutes. `null` means "not reached within the horizon". */
export interface Band {
  low: number | null;
  mid: number | null;
  high: number | null;
  /** Fraction of runs that never reached the threshold within the horizon. */
  neverFraction: number;
}

export type MetricId = "clumsy" | "frostbiteRisk" | "freezing";

export interface PartForecast {
  part: BodyPart;
  /** Hand-function threshold. Only defined for hands. */
  clumsy: Band | null;
  frostbiteRisk: Band;
  freezing: Band;
  /** Median skin temperature per minute, with p10 and p90 envelopes. Index = minute. */
  trajectory: {
    p10: number[];
    p50: number[];
    p90: number[];
  };
}

export interface Headline {
  /** Whole minutes, rounded DOWN. Null when nothing is reached within the horizon. */
  actWithinMin: number | null;
  part: BodyPart | null;
  metric: MetricId | null;
  /** Always set. Never claims safety. */
  text: string;
}

export interface Forecast {
  engineVersion: string;
  horizonMin: number;
  runs: number;
  seed: number;
  perfusionMultiplier: number;
  parts: Record<BodyPart, PartForecast>;
  headline: Headline;
}

/** Quality label for a tap run. */
export type TapQuality = "full" | "partial" | "refused";
