import { handSkinAt } from './forecast';
import type { Conditions } from './params';

/**
 * Mapping from finger skin temperature to expected tap-score drop.
 *
 * PLACEHOLDER until our bench test (validation plan B) replaces it. No published mapping from
 * tap score to finger temperature exists. Shape: no loss while fingers are warm, then a roughly
 * linear loss as they cool, steepening toward the 15 °C hand-function limit (Heus et al. 1995).
 * Replace SLOPE and KNEE_C with the bench-test fit (score drop per °C of finger cooling).
 */
export const TAP_MAP = {
  KNEE_C: 26, // no expected drop above this finger skin temperature
  SLOPE: 0.022, // fractional drop per °C below the knee
  MAX_DROP: 0.6,
  /** Run-to-run noise of a warm-hand tap score. Drops smaller than this are not evidence. */
  NOISE: 0.07,
  source: 'placeholder (bench test pending)',
};

export function expectedDrop(fingerC: number): number {
  return Math.min(TAP_MAP.MAX_DROP, Math.max(0, (TAP_MAP.KNEE_C - fingerC) * TAP_MAP.SLOPE));
}

/** Finger temperature implied by an observed drop. Returns null when the drop says "still warm". */
export function impliedFingerC(drop: number): number | null {
  if (drop <= TAP_MAP.NOISE) return null;
  return TAP_MAP.KNEE_C - Math.min(drop, TAP_MAP.MAX_DROP) / TAP_MAP.SLOPE;
}

export interface EstimatorUpdate {
  before: number;
  after: number;
  predictedFingerC: number;
  expectedDrop: number;
  observedDrop: number;
  impliedFingerC: number | null;
  verdict: 'faster' | 'slower' | 'as-forecast';
  note: string;
}

const MULT_MIN = 0.25;
const MULT_MAX = 3;
/** How far one Full check moves the multiplier toward the fitted value (in log space). */
export const NUDGE = 0.5;

/** Perfusion multiplier that makes the model's median hand reach `targetC` at `minutes`. */
export function fitMultiplier(c: Conditions, minutes: number, targetC: number): number {
  let lo = MULT_MIN;
  let hi = MULT_MAX;
  if (handSkinAt(c, lo, minutes) >= targetC) return lo;
  if (handSkinAt(c, hi, minutes) <= targetC) return hi;
  for (let i = 0; i < 30; i++) {
    const m = Math.sqrt(lo * hi);
    if (handSkinAt(c, m, minutes) < targetC) lo = m;
    else hi = m;
  }
  return Math.sqrt(lo * hi);
}

/** Compare a Full tap check with what the model expected, and nudge the perfusion multiplier. */
export function updateFromCheck(
  c: Conditions, mult: number, outdoorMin: number, observedDrop: number,
): EstimatorUpdate {
  const predictedFingerC = handSkinAt(c, mult, outdoorMin);
  const exp = expectedDrop(predictedFingerC);
  const implied = impliedFingerC(observedDrop);
  const base = { before: mult, predictedFingerC, expectedDrop: exp, observedDrop, impliedFingerC: implied };

  if (Math.abs(observedDrop - exp) <= TAP_MAP.NOISE) {
    return { ...base, after: mult, verdict: 'as-forecast', note: 'Your hands match the forecast. No change.' };
  }
  // Still-warm reading while the model expected cold hands: fit to the knee temperature.
  const target = implied ?? TAP_MAP.KNEE_C;
  if (implied == null && predictedFingerC >= TAP_MAP.KNEE_C) {
    return { ...base, after: mult, verdict: 'as-forecast', note: 'Hands still warm, as forecast.' };
  }
  const fitted = fitMultiplier(c, Math.max(outdoorMin, 1), target);
  const after = Math.exp((1 - NUDGE) * Math.log(mult) + NUDGE * Math.log(fitted));
  const verdict = after < mult ? 'faster' : 'slower';
  return {
    ...base,
    after,
    verdict,
    note: verdict === 'faster'
      ? 'Your hands are cooling faster than forecast. The forecast moved earlier.'
      : 'Your hands are holding up better than forecast. The forecast moved later.',
  };
}
