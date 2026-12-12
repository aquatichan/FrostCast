import { parseSession, replaySession } from "@frostcast/engine";
import { HttpError, json, readJson, wrap } from "../http";

export const MAX_SESSION_BYTES = 80_000;

/** POST { session } -> deterministic replay of every tap run: quality, estimator update, new headline. */
export const sessionReplayHandler = wrap(async (req) => {
  if (req.method !== "POST") throw new HttpError(405, "Use POST.");
  const body = (await readJson(req, MAX_SESSION_BYTES)) as { session?: unknown };
  let record;
  try {
    record = parseSession(body?.session);
  } catch (e) {
    throw new HttpError(400, e instanceof Error ? e.message : "Invalid session.");
  }
  return json({ engineVersion: record.engineVersion, steps: replaySession(record, 100) });
});
