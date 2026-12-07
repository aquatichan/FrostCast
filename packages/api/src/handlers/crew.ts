import { planCrew, MAX_CREW, type CrewMember, type EnvironmentSegment } from "@frostcast/engine";
import { json, readJson, wrap, HttpError } from "../http";
import { parseGear, parseRiskFactors } from "../validate";

/** POST { members: [{id,name,gear,riskFactors?}], segments: [...] } -> crew plan. */
export const crewHandler = wrap(async (req) => {
  if (req.method !== "POST") throw new HttpError(405, "Use POST.");
  const body = (await readJson(req)) as { members?: unknown; segments?: unknown; seed?: unknown };
  if (!Array.isArray(body.members) || body.members.length === 0 || body.members.length > MAX_CREW) throw new HttpError(400, `members must be 1 to ${MAX_CREW} items.`);
  const members: CrewMember[] = body.members.map((m: Record<string, unknown>, i: number) => {
    const name = typeof m?.["name"] === "string" ? (m["name"] as string).slice(0, 40) : `Person ${i + 1}`;
    const id = typeof m?.["id"] === "string" ? (m["id"] as string).slice(0, 40) : String(i);
    const perf = typeof m?.["perfusionMultiplier"] === "number" ? (m["perfusionMultiplier"] as number) : 1;
    if (!(perf > 0 && perf <= 3)) throw new HttpError(400, "perfusionMultiplier out of range.");
    return { id, name, gear: parseGear(m?.["gear"]), riskFactors: parseRiskFactors(m?.["riskFactors"]), perfusionMultiplier: perf };
  });
  if (!Array.isArray(body.segments) || body.segments.length === 0 || body.segments.length > 24) throw new HttpError(400, "segments must be 1 to 24 items.");
  const segments = body.segments as EnvironmentSegment[];
  try {
    return json(planCrew(members, segments, { seed: typeof body.seed === "number" ? body.seed : 1, runs: 100 }));
  } catch (e) {
    throw new HttpError(400, e instanceof Error ? e.message : "Invalid crew request.");
  }
});
