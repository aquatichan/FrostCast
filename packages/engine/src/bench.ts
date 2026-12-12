/**
 * Bench-test analysis with PRE-REGISTERED criteria.
 *
 * Workflow: (1) agree on BENCH_CRITERIA, set `frozen: true`, and COMMIT before collecting any data,
 * so the git history proves the criteria came first. (2) Collect rows. (3) Run `analyzeBench`.
 * (4) Report the result whether it passes or fails. If it fails, personalization ships off.
 *
 * The criteria below are frozen as version 1.0. If the team wants different values, change them and bump the version BEFORE collecting any data.
 * Data hygiene: use participant codes (P1, P2), never names. Keep raw rows local; do not commit them.
 */

import { dropFraction, median, type TapMapping } from "./tap";
import type { TapQuality } from "./types";

export type BenchCondition = "warm" | "warm_repeat" | "cooled" | "rewarmed";

export interface BenchRow {
  participantId: string;
  condition: BenchCondition;
  /** Finger skin temperature from an IR thermometer, deg C, measured just before the run. */
  fingerTempC: number;
  score: number;
  quality: TapQuality;
}

export interface BenchCriteria {
  version: string;
  frozen: boolean;
  minParticipants: number;
  /** A cooled run only counts if the finger is at least this much colder than that participant's warm temperature. */
  minCoolingC: number;
  /** A drop must exceed this absolute fraction AND the participant's own warm-repeat drop. */
  minDetectableDrop: number;
  /** Fraction of participants who must show an effect. */
  minFractionShowingEffect: number;
  /** Pooled slope (drop per deg C) must be at least this. */
  minSlopePerC: number;
}

export const BENCH_CRITERIA: BenchCriteria = {
  version: "1.0",
  frozen: true,
  minParticipants: 4,
  minCoolingC: 5,
  minDetectableDrop: 0.05,
  minFractionShowingEffect: 0.75,
  minSlopePerC: 0.005,
};

export interface ParticipantSummary {
  participantId: string;
  warmTempC: number | null;
  baseline: number | null;
  warmRepeatDrop: number | null;
  cooledDrops: Array<{ fingerTempC: number; drop: number }>;
  showsEffect: boolean;
}

export interface BenchResult {
  criteriaVersion: string;
  criteriaFrozen: boolean;
  nParticipants: number;
  nRunsUsed: number;
  nRefused: number;
  participants: ParticipantSummary[];
  fractionShowingEffect: number;
  mapping: TapMapping | null;
  pass: boolean;
  /** Whether the estimator should personalize. Equals `pass`. */
  enablePersonalization: boolean;
  reasons: string[];
}

export function analyzeBench(rows: readonly BenchRow[], criteria: BenchCriteria = BENCH_CRITERIA): BenchResult {
  const reasons: string[] = [];
  if (!criteria.frozen) reasons.push("Criteria are not frozen: this analysis is exploratory and must not be reported as pre-registered.");

  const nRefused = rows.filter((r) => r.quality === "refused").length;
  const usable = rows.filter((r) => r.quality !== "refused" && Number.isFinite(r.score) && Number.isFinite(r.fingerTempC));
  const ids = Array.from(new Set(usable.map((r) => r.participantId))).sort();

  const participants: ParticipantSummary[] = ids.map((id) => {
    const mine = usable.filter((r) => r.participantId === id);
    const warm = mine.filter((r) => r.condition === "warm");
    const repeat = mine.filter((r) => r.condition === "warm_repeat");
    const cooled = mine.filter((r) => r.condition === "cooled");
    const baseline = warm.length ? median(warm.map((r) => r.score)) : null;
    const warmTempC = warm.length ? median(warm.map((r) => r.fingerTempC)) : null;
    const warmRepeatDrop =
      baseline !== null && repeat.length ? Math.max(...repeat.map((r) => Math.abs(dropFraction(baseline, r.score)))) : null;
    const cooledDrops =
      baseline !== null ? cooled.map((r) => ({ fingerTempC: r.fingerTempC, drop: dropFraction(baseline, r.score) })) : [];
    const threshold = Math.max(criteria.minDetectableDrop, warmRepeatDrop ?? 0);
    const showsEffect =
      warmTempC !== null &&
      cooledDrops.some((c) => warmTempC - c.fingerTempC >= criteria.minCoolingC && c.drop > threshold);
    return { participantId: id, warmTempC, baseline, warmRepeatDrop, cooledDrops, showsEffect };
  });

  const fractionShowingEffect = participants.length ? participants.filter((p) => p.showsEffect).length / participants.length : 0;

  // Pooled fit: drop = slope * (refTemp - T), through the origin, over cooled and rewarmed runs.
  const warmTemps = participants.map((p) => p.warmTempC).filter((x): x is number => x !== null);
  let mapping: TapMapping | null = null;
  let slope = 0;
  if (warmTemps.length) {
    const refTemp = Math.round(median(warmTemps) * 10) / 10;
    const pts: Array<{ x: number; y: number }> = [];
    for (const p of participants) {
      if (p.baseline === null) continue;
      for (const r of usable.filter((r) => r.participantId === p.participantId && (r.condition === "cooled" || r.condition === "rewarmed"))) {
        pts.push({ x: refTemp - r.fingerTempC, y: dropFraction(p.baseline, r.score) });
      }
    }
    const sxx = pts.reduce((a, p) => a + p.x * p.x, 0);
    const sxy = pts.reduce((a, p) => a + p.x * p.y, 0);
    if (pts.length >= 2 && sxx > 0) {
      slope = sxy / sxx;
      const meanY = pts.reduce((a, p) => a + p.y, 0) / pts.length;
      const ssTot = pts.reduce((a, p) => a + (p.y - meanY) ** 2, 0);
      const ssRes = pts.reduce((a, p) => a + (p.y - slope * p.x) ** 2, 0);
      const r2 = ssTot > 0 ? 1 - ssRes / ssTot : 0;
      const repeatDrops = participants.map((p) => p.warmRepeatDrop).filter((x): x is number => x !== null);
      mapping = {
        kind: "fitted",
        refTempC: refTemp,
        slopePerC: slope,
        deadZone: Math.max(criteria.minDetectableDrop, repeatDrops.length ? Math.max(...repeatDrops) : 0),
        n: participants.length,
        r2: Math.round(r2 * 1000) / 1000,
        note: `Fitted from ${pts.length} runs, ${participants.length} participants (criteria ${criteria.version}).`,
      };
    }
  }

  if (participants.length < criteria.minParticipants) reasons.push(`Only ${participants.length} participants; need ${criteria.minParticipants}.`);
  if (fractionShowingEffect < criteria.minFractionShowingEffect)
    reasons.push(`Only ${(fractionShowingEffect * 100).toFixed(0)}% of participants showed an effect beyond their warm-repeat variation; need ${(criteria.minFractionShowingEffect * 100).toFixed(0)}%.`);
  if (!mapping || !(slope >= criteria.minSlopePerC)) reasons.push(`Pooled slope ${slope.toFixed(4)} per deg C is below ${criteria.minSlopePerC}.`);

  const failed = reasons.filter((r) => !r.startsWith("Criteria are not frozen"));
  const pass = failed.length === 0;
  if (pass) reasons.push("All pre-registered criteria met.");

  return {
    criteriaVersion: criteria.version,
    criteriaFrozen: criteria.frozen,
    nParticipants: participants.length,
    nRunsUsed: usable.length,
    nRefused,
    participants,
    fractionShowingEffect,
    mapping: pass ? mapping : null,
    pass,
    enablePersonalization: pass,
    reasons,
  };
}

/** Markdown table for the Devpost validation section. Always states the sample size. */
export function benchMarkdown(r: BenchResult): string {
  const lines = [
    `Bench test (criteria ${r.criteriaVersion}${r.criteriaFrozen ? ", frozen before data" : ", NOT frozen"}): n = ${r.nParticipants} participants, ${r.nRunsUsed} usable runs, ${r.nRefused} refused.`,
    "",
    "| Participant | Warm finger temp (C) | Warm repeat drop | Cooled runs (finger C: drop) | Effect beyond warm repeat |",
    "|---|---|---|---|---|",
  ];
  for (const p of r.participants) {
    lines.push(
      `| ${p.participantId} | ${p.warmTempC?.toFixed(1) ?? "n/a"} | ${p.warmRepeatDrop === null ? "n/a" : (p.warmRepeatDrop * 100).toFixed(1) + "%"} | ${
        p.cooledDrops.map((c) => `${c.fingerTempC.toFixed(1)}: ${(c.drop * 100).toFixed(1)}%`).join("; ") || "n/a"
      } | ${p.showsEffect ? "yes" : "no"} |`,
    );
  }
  lines.push("", `Result: ${r.pass ? "PASS" : "FAIL"}. ${r.reasons.join(" ")}`);
  if (r.mapping) lines.push(`Fitted mapping: ${(r.mapping.slopePerC * 100).toFixed(2)}% score drop per deg C below ${r.mapping.refTempC} C (R2 ${r.mapping.r2}, n = ${r.mapping.n}).`);
  return lines.join("\n");
}
