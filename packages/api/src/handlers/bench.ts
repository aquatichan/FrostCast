import { BENCH_CRITERIA, analyzeBench, benchMarkdown, type BenchRow } from "@frostcast/engine";
import { HttpError, json, readJson, wrap } from "../http";

export const MAX_BENCH_BYTES = 200_000;
export const MAX_BENCH_ROWS = 2000;
const CONDITIONS = new Set(["warm", "warm_repeat", "cooled", "rewarmed"]);
const QUALITIES = new Set(["full", "partial", "refused"]);

/**
 * POST { rows } -> analysis against the pre-registered criteria. Criteria cannot be overridden by the
 * request, so they cannot be changed after the data has been seen. Rows are analysed in memory and never stored.
 */
export const benchAnalyzeHandler = wrap(async (req) => {
  if (req.method !== "POST") throw new HttpError(405, "Use POST.");
  const body = (await readJson(req, MAX_BENCH_BYTES)) as { rows?: unknown };
  if (!Array.isArray(body?.rows) || body.rows.length === 0 || body.rows.length > MAX_BENCH_ROWS) throw new HttpError(400, `rows must be 1 to ${MAX_BENCH_ROWS} items.`);
  const rows: BenchRow[] = body.rows.map((r: Record<string, unknown>, i: number) => {
    const id = r?.["participantId"];
    if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,16}$/.test(id)) throw new HttpError(400, `Row ${i}: participantId must be a short code of letters, digits, _ or - (no names).`);
    if (!CONDITIONS.has(r["condition"] as string)) throw new HttpError(400, `Row ${i}: bad condition.`);
    if (!QUALITIES.has(r["quality"] as string)) throw new HttpError(400, `Row ${i}: bad quality.`);
    const t = r["fingerTempC"], sc = r["score"];
    if (typeof t !== "number" || !(t > -5 && t < 45)) throw new HttpError(400, `Row ${i}: fingerTempC out of range.`);
    if (typeof sc !== "number" || !(sc >= 0 && sc < 100)) throw new HttpError(400, `Row ${i}: score out of range.`);
    return { participantId: id, condition: r["condition"] as BenchRow["condition"], fingerTempC: t, score: sc, quality: r["quality"] as BenchRow["quality"] };
  });
  const result = analyzeBench(rows, BENCH_CRITERIA);
  return json({ result, markdown: benchMarkdown(result), criteria: BENCH_CRITERIA });
});
