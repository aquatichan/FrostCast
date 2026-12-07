import {
  BODY_PARTS,
  GEAR_LEVELS,
  RISK_FACTORS,
  DEFAULT_HORIZON_MIN,
  validateScenario,
  type GearMap,
  type RiskFactor,
  type Scenario,
} from "@frostcast/engine";
import { HttpError } from "./http";

export const MAX_SERVER_RUNS = 400;

function isObj(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}

export function parseGear(x: unknown): GearMap {
  if (!isObj(x)) throw new HttpError(400, "gear must be an object.");
  const out = {} as GearMap;
  for (const p of BODY_PARTS) {
    const v = x[p];
    if (typeof v !== "string" || !(GEAR_LEVELS as readonly string[]).includes(v)) throw new HttpError(400, `gear.${p} must be one of ${GEAR_LEVELS.join(", ")}.`);
    out[p] = v as GearMap[typeof p];
  }
  return out;
}

export function parseRiskFactors(x: unknown): RiskFactor[] {
  if (x === undefined) return [];
  if (!Array.isArray(x) || x.length > RISK_FACTORS.length) throw new HttpError(400, "riskFactors must be an array.");
  for (const r of x) if (typeof r !== "string" || !(RISK_FACTORS as readonly string[]).includes(r)) throw new HttpError(400, "Unknown risk factor.");
  return Array.from(new Set(x as RiskFactor[]));
}

/** Accepts a full Scenario, applies server limits, and validates with the engine's own rules. */
export function parseScenario(x: unknown): Scenario {
  if (!isObj(x)) throw new HttpError(400, "scenario must be an object.");
  const s: Scenario = {
    gear: parseGear(x["gear"]),
    segments: x["segments"] as Scenario["segments"],
    riskFactors: parseRiskFactors(x["riskFactors"]),
    perfusionMultiplier: typeof x["perfusionMultiplier"] === "number" ? x["perfusionMultiplier"] : 1,
    seed: typeof x["seed"] === "number" ? x["seed"] : 1,
    runs: typeof x["runs"] === "number" ? x["runs"] : 200,
    horizonMin: typeof x["horizonMin"] === "number" ? x["horizonMin"] : DEFAULT_HORIZON_MIN,
  };
  if (!Array.isArray(s.segments) || s.segments.length > 24) throw new HttpError(400, "segments must be an array of at most 24 items.");
  if (s.runs > MAX_SERVER_RUNS) throw new HttpError(400, `runs is limited to ${MAX_SERVER_RUNS} on the server.`);
  const errs = (() => {
    try {
      return validateScenario(s);
    } catch {
      return ["scenario is malformed"];
    }
  })();
  if (errs.length) throw new HttpError(400, `Invalid scenario: ${errs.join("; ")}`);
  return s;
}
