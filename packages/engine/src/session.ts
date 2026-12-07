/**
 * Replayable sessions. A session stores the scenario and the raw tap runs so the whole sequence
 * (quality labels, estimator updates, forecast changes) can be recomputed deterministically,
 * for replay mode in the demo and for re-scoring when the algorithm improves.
 * Sessions contain no names, no location and no free text.
 */

import { forecast } from "./forecast";
import { initialEstimator, updateEstimator, type EstimatorState } from "./estimator";
import { baselineScore, classifyTapRun, dropFraction, tapScore, type TapMapping, type TapRun } from "./tap";
import { validateScenario } from "./forecast";
import type { Headline, Scenario, TapQuality } from "./types";

export const SESSION_SCHEMA = "frostcast.session.v1";

export interface SessionRun {
  /** Minutes since exposure started. */
  tMin: number;
  run: TapRun;
}

export interface SessionRecord {
  schema: typeof SESSION_SCHEMA;
  engineVersion: string;
  createdAt: string;
  label?: string;
  scenario: Scenario;
  /** Indoor baseline scores recorded before the exposure (after practice rounds). */
  baselineScores: number[];
  mapping: TapMapping;
  personalizationEnabled: boolean;
  runs: SessionRun[];
}

export interface ReplayStep {
  tMin: number;
  quality: TapQuality;
  reasons: string[];
  score: number;
  dropFraction: number;
  estimator: EstimatorState;
  headline: Headline;
}

export function parseSession(raw: unknown): SessionRecord {
  if (typeof raw !== "object" || raw === null) throw new Error("Session must be an object.");
  const r = raw as Partial<SessionRecord>;
  if (r.schema !== SESSION_SCHEMA) throw new Error(`Unsupported session schema: ${String(r.schema)}`);
  if (!r.scenario) throw new Error("Session is missing a scenario.");
  const errs = validateScenario(r.scenario);
  if (errs.length) throw new Error(`Invalid scenario in session: ${errs.join("; ")}`);
  if (!Array.isArray(r.baselineScores) || r.baselineScores.length === 0 || !r.baselineScores.every((x) => Number.isFinite(x) && x >= 0))
    throw new Error("Session needs at least one valid baseline score.");
  if (!r.mapping || typeof r.mapping.slopePerC !== "number" || typeof r.mapping.refTempC !== "number") throw new Error("Session is missing a tap mapping.");
  if (!Array.isArray(r.runs) || r.runs.length > 200) throw new Error("Session runs must be an array of at most 200.");
  for (const x of r.runs) if (!(typeof x.tMin === "number" && x.tMin >= 0 && x.run && typeof x.run.durationMs === "number")) throw new Error("Session contains an invalid run.");
  return r as SessionRecord;
}

/** Recompute everything in order. Deterministic: same record in, same steps out. */
export function replaySession(record: SessionRecord, forecastRuns = 100): ReplayStep[] {
  const base = baselineScore(record.baselineScores);
  const gear = record.scenario.gear.hands;
  let est = initialEstimator(record.personalizationEnabled);
  const steps: ReplayStep[] = [];
  for (const sr of record.runs) {
    const q = classifyTapRun(sr.run);
    const score = tapScore(sr.run);
    const drop = dropFraction(base, score);
    est = updateEstimator(est, { tMin: sr.tMin, quality: q.quality, dropFraction: drop }, gear, record.scenario.segments, record.mapping);
    const f = forecast({ ...record.scenario, perfusionMultiplier: est.multiplier, runs: forecastRuns });
    steps.push({ tMin: sr.tMin, quality: q.quality, reasons: q.reasons, score, dropFraction: drop, estimator: est, headline: f.headline });
  }
  return steps;
}
