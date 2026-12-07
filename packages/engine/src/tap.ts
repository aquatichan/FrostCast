/**
 * Tap-test scoring, quality labels, and the tap-score-to-finger-temperature mapping.
 *
 * IMPORTANT: no published mapping from tap score to finger temperature exists. The default
 * mapping below is a PLACEHOLDER so the estimator can be built and tested. It must be replaced
 * by a fit from our own bench test (see bench.ts) before any claim is made about it.
 */

import { clamp } from "./rng";
import type { TapQuality } from "./types";

export interface TapRun {
  plannedDurationMs: number;
  /** How long the run actually lasted. */
  durationMs: number;
  targetsShown: number;
  taps: number;
  hits: number;
  glovesOn: boolean;
  /** True if the same hand as the baseline was used. */
  sameHandAsBaseline: boolean;
  /** Minutes since the indoor baseline was recorded. */
  baselineAgeMin: number;
  /** True if the device reported strong motion during the run (walking, shaking). */
  highMotion: boolean;
}

export interface TapQualityResult {
  quality: TapQuality;
  reasons: string[];
}

export const TAP_RULES = {
  minCompletedFractionFull: 0.95,
  minCompletedFractionPartial: 0.8,
  minTargetsShown: 10,
  maxTapsPerTarget: 3,
  maxBaselineAgeMinPartial: 360,
} as const;

export function classifyTapRun(run: TapRun): TapQualityResult {
  const refused: string[] = [];
  const partial: string[] = [];
  const completed = run.plannedDurationMs > 0 ? run.durationMs / run.plannedDurationMs : 0;

  if (run.glovesOn) refused.push("Gloves were on, which changes touch accuracy.");
  if (!run.sameHandAsBaseline) refused.push("A different hand than the baseline was used.");
  if (completed < TAP_RULES.minCompletedFractionPartial) refused.push("The run stopped early.");
  if (run.targetsShown < TAP_RULES.minTargetsShown) refused.push("Too few targets were shown to score.");
  if (run.targetsShown > 0 && run.taps / run.targetsShown > TAP_RULES.maxTapsPerTarget) {
    refused.push("Tapping looked random.");
  }
  if (refused.length) return { quality: "refused", reasons: refused };

  if (completed < TAP_RULES.minCompletedFractionFull) partial.push("The run ended slightly early.");
  if (run.highMotion) partial.push("The phone was moving during the run.");
  if (run.baselineAgeMin > TAP_RULES.maxBaselineAgeMinPartial) partial.push("The baseline is old.");
  if (partial.length) return { quality: "partial", reasons: partial };
  return { quality: "full", reasons: [] };
}

/** Throughput times accuracy: correct hits scaled by hit rate. Higher is better. */
export function tapScore(run: Pick<TapRun, "hits" | "targetsShown" | "durationMs">): number {
  if (run.targetsShown <= 0 || run.durationMs <= 0) return 0;
  const accuracy = run.hits / run.targetsShown;
  const hitsPerSec = run.hits / (run.durationMs / 1000);
  return hitsPerSec * accuracy;
}

export function median(xs: number[]): number {
  if (xs.length === 0) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/** Baseline = median of the recorded indoor baseline scores (after practice rounds). */
export function baselineScore(scores: number[]): number {
  return median(scores);
}

/** Fractional drop versus baseline. 0 = same, 0.25 = 25% worse. Can be negative (better). */
export function dropFraction(baseline: number, score: number): number {
  if (!(baseline > 0)) return NaN;
  return (baseline - score) / baseline;
}

export interface TapMapping {
  kind: "placeholder" | "fitted";
  /** Finger skin temperature at and above which no drop is expected, deg C. */
  refTempC: number;
  /** Fractional drop added per deg C below refTempC. */
  slopePerC: number;
  /** Observed drops at or below this are treated as "no detectable decline". */
  deadZone: number;
  n?: number;
  r2?: number;
  note: string;
}

export const PLACEHOLDER_MAPPING: TapMapping = {
  kind: "placeholder",
  refTempC: 25,
  slopePerC: 0.025,
  deadZone: 0.05,
  note: "PLACEHOLDER. Not evidence. Replace with the bench-test fit.",
};

export function expectedDrop(map: TapMapping, fingerTempC: number): number {
  return clamp(map.slopePerC * (map.refTempC - fingerTempC), 0, 0.95);
}

/** Inverse of expectedDrop. Returns null when the drop is inside the dead zone (no usable temperature). */
export function tempFromDrop(map: TapMapping, drop: number): number | null {
  if (!Number.isFinite(drop) || drop <= map.deadZone || map.slopePerC <= 0) return null;
  return map.refTempC - clamp(drop, 0, 0.95) / map.slopePerC;
}
