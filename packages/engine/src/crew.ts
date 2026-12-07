/**
 * Crew planner: run the forecast for several people and report the weakest member's time as the
 * group's turnaround time. Runs locally, no accounts.
 */

import { forecast, makeScenario } from "./forecast";
import { makeDigest, type ForecastDigest } from "./render";
import type { BodyPart, EnvironmentSegment, GearMap, Headline, MetricId, RiskFactor } from "./types";

export interface CrewMember {
  id: string;
  name: string;
  gear: GearMap;
  riskFactors?: RiskFactor[];
  perfusionMultiplier?: number;
}

export interface CrewMemberResult {
  id: string;
  name: string;
  headline: Headline;
  digest: ForecastDigest;
}

export interface CrewPlan {
  /** Whole minutes, rounded down. Null if no member reaches a threshold within the horizon. */
  turnaroundMin: number | null;
  weakest: { id: string; name: string; part: BodyPart; metric: MetricId } | null;
  members: CrewMemberResult[];
  text: string;
}

export const MAX_CREW = 12;

export function planCrew(
  members: readonly CrewMember[],
  segments: readonly EnvironmentSegment[],
  opts: { seed?: number; runs?: number; horizonMin?: number } = {},
): CrewPlan {
  if (members.length === 0) throw new Error("Crew must have at least one member.");
  if (members.length > MAX_CREW) throw new Error(`Crew is limited to ${MAX_CREW} members.`);

  const results: CrewMemberResult[] = members.map((m, i) => {
    const scenario = makeScenario({
      env: segments[0]!.env,
      gear: m.gear,
      riskFactors: m.riskFactors ?? [],
      perfusionMultiplier: m.perfusionMultiplier ?? 1,
      seed: (opts.seed ?? 1) + i * 7919,
      runs: opts.runs ?? 100,
      horizonMin: opts.horizonMin ?? 180,
    });
    scenario.segments = [...segments];
    const f = forecast(scenario);
    return { id: m.id, name: m.name, headline: f.headline, digest: makeDigest(f, scenario) };
  });

  let weakest: CrewMemberResult | null = null;
  for (const r of results) {
    if (r.headline.actWithinMin === null) continue;
    if (weakest === null || r.headline.actWithinMin < (weakest.headline.actWithinMin as number)) weakest = r;
  }

  if (!weakest) {
    return {
      turnaroundMin: null,
      weakest: null,
      members: results,
      text: "No one in the group reaches a threshold within the forecast horizon under these inputs. Conditions change, so keep checking each person.",
    };
  }
  const min = weakest.headline.actWithinMin as number;
  return {
    turnaroundMin: min,
    weakest: { id: weakest.id, name: weakest.name, part: weakest.headline.part as BodyPart, metric: weakest.headline.metric as MetricId },
    members: results,
    text: `Plan to turn back within about ${min} minute${min === 1 ? "" : "s"}, set by ${weakest.name}.`,
  };
}
