/** Deterministic nominal-parameter simulation, used by the estimator and calibration checks. */

import { PART_SPECS, nominalRunParams } from "./params";
import { simulateRun, type RunResult } from "./thermal";
import type { BodyPart, EnvironmentSegment, GearLevel } from "./types";

export function nominalRun(
  part: BodyPart,
  gear: GearLevel,
  segments: readonly EnvironmentSegment[],
  horizonMin: number,
  perfusionScale = 1,
): RunResult {
  return simulateRun(PART_SPECS[part], nominalRunParams(perfusionScale, PART_SPECS[part]), gear, segments, horizonMin);
}

/** Nominal skin temperature (deg C) at an integer minute after exposure starts. */
export function nominalSkinTempAt(
  part: BodyPart,
  gear: GearLevel,
  segments: readonly EnvironmentSegment[],
  tMin: number,
  perfusionScale = 1,
): number {
  const t = Math.max(0, Math.round(tMin));
  const r = nominalRun(part, gear, segments, Math.max(t, 1), perfusionScale);
  return r.skinPerMin[t] ?? r.skinPerMin[r.skinPerMin.length - 1]!;
}
