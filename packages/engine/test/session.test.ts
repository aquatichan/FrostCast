import { describe, expect, it } from "vitest";
import { PLACEHOLDER_MAPPING, SESSION_SCHEMA, parseSession, replaySession, type SessionRecord, type TapRun } from "../src/index";
import { ENV, GEAR, scenario } from "./helpers";

const run = (hits: number, extra: Partial<TapRun> = {}): TapRun => ({
  plannedDurationMs: 20000,
  durationMs: 20000,
  targetsShown: 30,
  taps: hits + 3,
  hits,
  glovesOn: false,
  sameHandAsBaseline: true,
  baselineAgeMin: 20,
  highMotion: false,
  ...extra,
});

const record = (): SessionRecord => ({
  schema: SESSION_SCHEMA,
  engineVersion: "0.1.0",
  createdAt: "2026-12-07T00:00:00Z",
  scenario: { ...scenario(ENV(-5, 3), GEAR("medium")), runs: 60 },
  baselineScores: [1.4, 1.35, 1.38],
  mapping: PLACEHOLDER_MAPPING,
  personalizationEnabled: true,
  runs: [
    { tMin: 8, run: run(28) },
    { tMin: 16, run: run(20) },
    { tMin: 24, run: run(20, { glovesOn: true }) },
  ],
});

describe("session replay", () => {
  it("is deterministic", () => {
    const a = replaySession(record(), 60);
    const b = replaySession(record(), 60);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it("labels runs, refuses the glove run, and moves the forecast earlier after a big drop", () => {
    const steps = replaySession(record(), 60);
    expect(steps.map((s) => s.quality)).toEqual(["full", "full", "refused"]);
    expect(steps[2]!.reasons.join(" ")).toMatch(/gloves/i);
    expect(steps[2]!.estimator.multiplier).toBe(steps[1]!.estimator.multiplier);
    expect(steps[1]!.estimator.multiplier).toBeLessThan(1);
  });

  it("parses valid sessions and rejects bad ones", () => {
    expect(parseSession(JSON.parse(JSON.stringify(record()))).runs).toHaveLength(3);
    expect(() => parseSession({})).toThrow();
    expect(() => parseSession({ ...record(), schema: "other" })).toThrow(/schema/);
    expect(() => parseSession({ ...record(), baselineScores: [] })).toThrow(/baseline/);
    expect(() => parseSession({ ...record(), scenario: { ...record().scenario, runs: 1 } })).toThrow(/scenario/i);
  });
});
