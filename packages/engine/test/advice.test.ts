import { describe, expect, it } from "vitest";
import {
  ADVICE_CATALOG,
  eligibleAdvice,
  fallbackAdvice,
  fallbackSummary,
  forecast,
  makeDigest,
  mergeAdvice,
  requiredAdvice,
  voiceCuePlan,
  MAX_ADVICE_ITEMS,
} from "../src/index";
import { ENV, GEAR, scenario } from "./helpers";

const digestFor = (env: ReturnType<typeof ENV>, gear = GEAR("light")) => {
  const s = scenario(env, gear);
  return makeDigest(forecast(s), s);
};

describe("advice", () => {
  it("catalog ids are unique and texts contain no digits", () => {
    expect(new Set(ADVICE_CATALOG.map((a) => a.id)).size).toBe(ADVICE_CATALOG.length);
    for (const a of ADVICE_CATALOG) expect(a.text).not.toMatch(/\d/);
  });

  it("move_indoors is required when the headline is 15 minutes or less", () => {
    const d = digestFor(ENV(-20, 8), GEAR("bare", "light"));
    expect(d.headlineMin!).toBeLessThanOrEqual(15);
    expect(requiredAdvice(d).map((a) => a.id)).toContain("move_indoors");
  });

  it("required items cannot be dropped by the AI's picks", () => {
    const d = digestFor(ENV(-20, 8), GEAR("bare", "light"));
    const merged = mergeAdvice(d, ["keep_moving_gently"]);
    expect(merged[0]!.id).toBe("move_indoors");
  });

  it("ineligible and unknown ids are filtered by mergeAdvice", () => {
    const d = digestFor(ENV(-3, 1), GEAR("heavy", "heavy"));
    const merged = mergeAdvice(d, ["not_a_real_id", "swap_wet_gear"]);
    expect(merged.map((a) => a.id)).not.toContain("swap_wet_gear");
  });

  it("caps optional items at the maximum", () => {
    const d = digestFor(ENV(-6, 5, 0.3), GEAR("light"));
    const merged = mergeAdvice(d, eligibleAdvice(d).map((a) => a.id));
    expect(merged.length).toBeLessThanOrEqual(Math.max(MAX_ADVICE_ITEMS, requiredAdvice(d).length));
  });

  it("fallback advice is never empty and works with no network", () => {
    for (const env of [ENV(-20, 8), ENV(-3, 1), ENV(10, 0)]) {
      const d = digestFor(env, GEAR("light"));
      expect(fallbackAdvice(d).length).toBeGreaterThan(0);
      expect(fallbackSummary(d).length).toBeGreaterThan(10);
      expect(fallbackSummary(d)).not.toMatch(/\b(safe|no risk|all clear)\b/i);
    }
  });

  it("voice cues fire at 10 and 5 minutes before and at the headline time", () => {
    const cues = voiceCuePlan(18);
    expect(cues.map((c) => c.atMin)).toEqual([8, 13, 18]);
    expect(voiceCuePlan(7).map((c) => c.atMin)).toEqual([2, 7]);
    expect(voiceCuePlan(3).map((c) => c.atMin)).toEqual([3]);
    expect(voiceCuePlan(null)).toEqual([]);
  });
});
