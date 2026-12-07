/**
 * Perfusion-multiplier estimator.
 *
 * One number, `multiplier`, scales blood flow in the thermal model (1 = population default).
 * Each tap run compares the observed score drop with what the model expects at its predicted
 * finger temperature. If the drop implies colder fingers than predicted, the multiplier moves
 * DOWN and the forecast moves earlier. Upward moves are damped and capped, so a lucky run cannot
 * make the app much more optimistic. Refused runs never change anything.
 */

import { nominalSkinTempAt } from "./nominal";
import { clamp } from "./rng";
import { tempFromDrop, type TapMapping } from "./tap";
import type { EnvironmentSegment, GearLevel, TapQuality } from "./types";

export const ESTIMATOR = {
  min: 0.3,
  max: 1.2,
  learningRate: 0.4,
  upwardDamping: 0.5,
  qualityWeight: { full: 1, partial: 0.5, refused: 0 } as Record<TapQuality, number>,
} as const;

export interface EstimatorState {
  multiplier: number;
  /** Personalization can be switched off, for example when the bench test fails its pre-registered criteria. */
  enabled: boolean;
  history: EstimatorEvent[];
}

export interface EstimatorEvent {
  tMin: number;
  quality: TapQuality;
  dropFraction: number;
  /** Finger temperature implied by the drop, or null if the drop was inside the dead zone. */
  impliedTempC: number | null;
  predictedTempC: number;
  multiplierBefore: number;
  multiplierAfter: number;
  note: string;
}

export function initialEstimator(enabled = true): EstimatorState {
  return { multiplier: 1, enabled, history: [] };
}

export interface TapObservation {
  /** Minutes since exposure started. */
  tMin: number;
  quality: TapQuality;
  dropFraction: number;
}

/** Find the multiplier at which the nominal model predicts `targetTempC` at `tMin` (monotone, so bisect). */
export function solveMultiplier(
  gear: GearLevel,
  segments: readonly EnvironmentSegment[],
  tMin: number,
  targetTempC: number,
): number {
  let lo: number = ESTIMATOR.min;
  let hi: number = ESTIMATOR.max;
  const tLo = nominalSkinTempAt("hands", gear, segments, tMin, lo);
  const tHi = nominalSkinTempAt("hands", gear, segments, tMin, hi);
  if (targetTempC <= tLo) return lo;
  if (targetTempC >= tHi) return hi;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    const t = nominalSkinTempAt("hands", gear, segments, tMin, mid);
    if (t < targetTempC) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export function updateEstimator(
  state: EstimatorState,
  obs: TapObservation,
  gear: GearLevel,
  segments: readonly EnvironmentSegment[],
  mapping: TapMapping,
): EstimatorState {
  const before = state.multiplier;
  const predicted = nominalSkinTempAt("hands", gear, segments, obs.tMin, before);
  const implied = tempFromDrop(mapping, obs.dropFraction);

  const record = (after: number, note: string): EstimatorState => ({
    ...state,
    multiplier: after,
    history: [
      ...state.history,
      {
        tMin: obs.tMin,
        quality: obs.quality,
        dropFraction: obs.dropFraction,
        impliedTempC: implied,
        predictedTempC: Math.round(predicted * 100) / 100,
        multiplierBefore: before,
        multiplierAfter: after,
        note,
      },
    ],
  });

  if (!state.enabled) return record(before, "Personalization is off.");
  const w = ESTIMATOR.qualityWeight[obs.quality];
  if (w === 0) return record(before, "Run refused; no update.");
  if (!Number.isFinite(obs.dropFraction)) return record(before, "No usable score; no update.");

  let target: number;
  if (implied === null) {
    // No detectable decline: fingers are at least as warm as the mapping's reference temperature.
    // That only contradicts the model if the model predicts colder than the reference.
    if (predicted >= mapping.refTempC) return record(before, "No decline and model already warm; no update.");
    target = mapping.refTempC;
  } else {
    target = implied;
  }

  const mStar = solveMultiplier(gear, segments, obs.tMin, target);
  let step = ESTIMATOR.learningRate * w * (mStar - before);
  if (step > 0) step *= ESTIMATOR.upwardDamping;
  const after = clamp(before + step, ESTIMATOR.min, ESTIMATOR.max);
  return record(after, step < 0 ? "Hands cooling faster than forecast; forecast moved earlier." : "Hands warmer than forecast; small damped update.");
}
