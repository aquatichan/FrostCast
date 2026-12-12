import { describe, expect, it } from "vitest";
import { analyzeBench, benchMarkdown, BENCH_CRITERIA, type BenchRow } from "../src/index";

const frozen = { ...BENCH_CRITERIA, frozen: true };

/** Synthetic participants whose tap score falls linearly with finger cooling. */
function synth(slope: number, n = 5, noise = 0.01): BenchRow[] {
  const rows: BenchRow[] = [];
  for (let i = 0; i < n; i++) {
    const id = `P${i + 1}`;
    const warmT = 32;
    const base = 1.5;
    const jitter = (k: number) => 1 + noise * Math.sin(i * 7 + k);
    rows.push({ participantId: id, condition: "warm", fingerTempC: warmT, score: base * jitter(1), quality: "full" });
    rows.push({ participantId: id, condition: "warm_repeat", fingerTempC: warmT, score: base * jitter(2), quality: "full" });
    for (const [cond, T] of [["cooled", 20], ["cooled", 16], ["rewarmed", 28]] as const) {
      const drop = Math.max(0, slope * (warmT - T));
      rows.push({ participantId: id, condition: cond, fingerTempC: T, score: base * (1 - drop), quality: "full" });
    }
  }
  return rows;
}

describe("bench analysis", () => {
  it("passes and recovers the slope when cooling reduces scores", () => {
    const r = analyzeBench(synth(0.02), frozen);
    expect(r.pass).toBe(true);
    expect(r.enablePersonalization).toBe(true);
    expect(r.mapping?.kind).toBe("fitted");
    expect(r.mapping!.slopePerC).toBeGreaterThan(0.015);
    expect(r.mapping!.slopePerC).toBeLessThan(0.025);
  });

  it("fails and disables personalization when cooling does not change scores", () => {
    const r = analyzeBench(synth(0), frozen);
    expect(r.pass).toBe(false);
    expect(r.enablePersonalization).toBe(false);
    expect(r.mapping).toBeNull();
    expect(r.reasons.join(" ")).toMatch(/slope|effect/i);
  });

  it("fails with too few participants", () => {
    const r = analyzeBench(synth(0.02, 2), frozen);
    expect(r.pass).toBe(false);
    expect(r.reasons.join(" ")).toMatch(/participants/i);
  });

  it("excludes refused runs and counts them", () => {
    const rows = synth(0.02);
    rows.push({ participantId: "P1", condition: "cooled", fingerTempC: 10, score: 0, quality: "refused" });
    const r = analyzeBench(rows, frozen);
    expect(r.nRefused).toBe(1);
    expect(r.nRunsUsed).toBe(rows.length - 1);
  });

  it("warns that unfrozen criteria are exploratory", () => {
    const r = analyzeBench(synth(0.02), { ...BENCH_CRITERIA, frozen: false });
    expect(r.criteriaFrozen).toBe(false);
    expect(r.reasons.join(" ")).toMatch(/not frozen/i);
  });

  it("reports sample size in the markdown", () => {
    const md = benchMarkdown(analyzeBench(synth(0.02), frozen));
    expect(md).toMatch(/n = 5 participants/);
    expect(md).toMatch(/PASS/);
  });
});

describe("pre-registered criteria tripwire", () => {
  it("are frozen at version 1.0 with these exact values", () => {
    expect(BENCH_CRITERIA).toEqual({
      version: "1.0",
      frozen: true,
      minParticipants: 4,
      minCoolingC: 5,
      minDetectableDrop: 0.05,
      minFractionShowingEffect: 0.75,
      minSlopePerC: 0.005,
    });
  });
});
