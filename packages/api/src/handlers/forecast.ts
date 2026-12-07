import { forecast, makeDigest, voiceCuePlan } from "@frostcast/engine";
import { json, readJson, wrap, HttpError } from "../http";
import { parseScenario } from "../validate";

/** POST { scenario } -> { forecast, digest, voiceCues }. Same engine as the client, for non-browser callers and tests. */
export const forecastHandler = wrap(async (req) => {
  if (req.method !== "POST") throw new HttpError(405, "Use POST.");
  const body = (await readJson(req)) as { scenario?: unknown };
  const scenario = parseScenario(body?.scenario);
  const f = forecast(scenario);
  const digest = makeDigest(f, scenario);
  const partLabel = f.headline.part ?? "hands";
  return json({ forecast: f, digest, voiceCues: voiceCuePlan(f.headline.actWithinMin, partLabel) });
});
