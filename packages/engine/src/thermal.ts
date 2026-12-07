/**
 * Two-node thermal model of one body part.
 *
 *   Cc dTc/dt = qMet + kcs (Ts - Tc) + w(Ts) (Tart - Tc)
 *   Cs dTs/dt = kcs (Tc - Ts) - A (Ts - Tair) / (R_ins + 1 / h_out)
 *
 * Tc: deeper tissue, Ts: skin. Perfusion conductance w falls as skin cools (vasoconstriction).
 * Cold-induced vasodilation is NOT simulated as cycles; the sampled `vasoFloor` widens the band.
 *
 * The starting state is a steady state in a 22 C still-air reference, which fixes the baseline
 * perfusion conductance from the start skin temperature (no free perfusion parameter).
 */

import {
  ACTIVITY_PERFUSION,
  CLO_TO_R,
  H_NATURAL,
  H_RADIATIVE,
  H_WIND_COEF,
  H_WIND_EXP,
  REFERENCE_AIR_C,
  T_ARTERIAL_C,
  THRESHOLDS,
  type PartSpec,
  type RunParams,
} from "./params";
import type { EnvironmentSegment, GearLevel } from "./types";

export interface RunResult {
  /** Minutes at which each threshold was first crossed. Infinity if never within the horizon. */
  clumsyMin: number;
  frostbiteRiskMin: number;
  freezingMin: number;
  /** Skin temperature at the end of each whole minute, index 0 = start. */
  skinPerMin: Float32Array;
}

function vasoFraction(ts: number, floor: number, half: number, width: number): number {
  return floor + (1 - floor) / (1 + Math.exp(-(ts - half) / width));
}

/** Interpolated crossing time (seconds) within one step. */
function crossingSec(t0: number, dt: number, prev: number, next: number, thr: number): number {
  const denom = prev - next;
  return denom <= 0 ? t0 + dt : t0 + (dt * (prev - thr)) / denom;
}

export function simulateRun(
  spec: PartSpec,
  rp: RunParams,
  gear: GearLevel,
  segments: readonly EnvironmentSegment[],
  horizonMin: number,
): RunResult {
  const dt = spec.dtSec;
  const stepsPerMin = 60 / dt;
  const totalSteps = Math.round(horizonMin * stepsPerMin);

  const cs = spec.csJperK * rp.csScale;
  const cc = spec.ccJperK;
  const kcs = spec.kcsWperK * rp.kcsScale;
  const area = spec.areaM2;
  const half = spec.vasoHalfC + rp.vasoHalfOffsetC;
  const width = spec.vasoWidthC;

  // Starting steady state in the reference environment (bare, still air, rest).
  const hRef = H_NATURAL + H_RADIATIVE;
  let ts0: number;
  let tc: number;
  let w0: number;
  if (spec.w0WperK === undefined) {
    // Derive perfusion from the start skin temperature so that start is steady.
    ts0 = spec.startSkinC + rp.startSkinOffsetC;
    const q0 = area * hRef * (ts0 - REFERENCE_AIR_C);
    tc = Math.min(ts0 + q0 / kcs, T_ARTERIAL_C - 0.5);
    const wRefNeeded = Math.max(0.01, (q0 - spec.qMetW) / (T_ARTERIAL_C - tc));
    w0 = wRefNeeded / vasoFraction(ts0, rp.vasoFloor, half, width);
  } else {
    // Explicit perfusion: solve for the steady-state skin temperature in the reference environment.
    w0 = spec.w0WperK;
    const wEff = (ts: number) => w0 * vasoFraction(ts, rp.vasoFloor, half, width);
    const residual = (ts: number) => {
      const q = area * hRef * (ts - REFERENCE_AIR_C);
      const tcAt = ts + q / kcs;
      return spec.qMetW - q + wEff(ts) * (T_ARTERIAL_C - tcAt);
    };
    let lo = REFERENCE_AIR_C;
    let hi = T_ARTERIAL_C - 0.5;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (residual(mid) > 0) lo = mid;
      else hi = mid;
    }
    ts0 = (lo + hi) / 2 + rp.startSkinOffsetC;
    const q0 = area * hRef * (ts0 - REFERENCE_AIR_C);
    tc = Math.min(ts0 + q0 / kcs, T_ARTERIAL_C - 0.5);
  }
  let ts = ts0;
  const rInsBase = CLO_TO_R * spec.cloByGear[gear] * rp.cloScale;

  const skinPerMin = new Float32Array(Math.floor(horizonMin) + 1);
  skinPerMin[0] = ts;

  let clumsy = Infinity;
  let frost = Infinity;
  let freeze = Infinity;

  let segIdx = 0;
  for (let step = 0; step < totalSteps; step++) {
    const tMin = (step * dt) / 60;
    while (segIdx + 1 < segments.length && segments[segIdx + 1]!.fromMin <= tMin) segIdx++;
    const env = segments[segIdx]!.env;

    const wet = Math.min(1, Math.max(0, env.wetness + rp.wetOffset));
    const wind = Math.max(0, env.windMs * rp.windScale);
    const hOut = (H_NATURAL + H_RADIATIVE + H_WIND_COEF * Math.pow(wind, H_WIND_EXP)) * (1 + rp.wetSurfaceGain * wet);
    const rIns = rInsBase * (1 - rp.wetInsulationLoss * wet);
    const rTot = rIns + 1 / hOut;
    const air = env.airTempC + rp.airOffsetC;

    const w = w0 * rp.perfusionScale * ACTIVITY_PERFUSION[env.activity] * vasoFraction(ts, rp.vasoFloor, half, width);

    const qLoss = (area * (ts - air)) / rTot;
    const dTc = (spec.qMetW + kcs * (ts - tc) + w * (T_ARTERIAL_C - tc)) / cc;
    const dTs = (kcs * (tc - ts) - qLoss) / cs;

    const prev = ts;
    tc += dTc * dt;
    ts += dTs * dt;

    const t0 = step * dt;
    if (clumsy === Infinity && spec.hasClumsy && prev > THRESHOLDS.clumsyC && ts <= THRESHOLDS.clumsyC) {
      clumsy = crossingSec(t0, dt, prev, ts, THRESHOLDS.clumsyC) / 60;
    }
    if (frost === Infinity && prev > THRESHOLDS.frostbiteRiskC && ts <= THRESHOLDS.frostbiteRiskC) {
      frost = crossingSec(t0, dt, prev, ts, THRESHOLDS.frostbiteRiskC) / 60;
    }
    if (freeze === Infinity && prev > THRESHOLDS.freezingC && ts <= THRESHOLDS.freezingC) {
      freeze = crossingSec(t0, dt, prev, ts, THRESHOLDS.freezingC) / 60;
    }

    if ((step + 1) % stepsPerMin === 0) {
      const m = (step + 1) / stepsPerMin;
      if (m < skinPerMin.length) skinPerMin[m] = ts;
    }
  }

  return { clumsyMin: clumsy, frostbiteRiskMin: frost, freezingMin: freeze, skinPerMin };
}
