import { describe, expect, it } from "vitest";
import {
  ESTIMATOR,
  PLACEHOLDER_MAPPING,
  expectedDrop,
  forecast,
  initialEstimator,
  nominalSkinTempAt,
  tempFromDrop,
  updateEstimator,
} from "../src/index";
import { ENV, GEAR, scenario } from "./helpers";

const segs = [{ fromMin: 0, env: ENV(-5, 3) }];
const T = 12;

describe("estimator", () => {
  it("moves the multiplier DOWN when the tap drop implies colder fingers than predicted", () => {
    const predicted = nominalSkinTempAt("hands", "medium", segs, T, 1);
    const bigDrop = expectedDrop(PLACEHOLDER_MAPPING, predicted - 6);
    const s = updateEstimator(initialEstimator(), { tMin: T, quality: "full", dropFraction: bigDrop }, "medium", segs, PLACEHOLDER_MAPPING);
    expect(s.multiplier).toBeLessThan(1);
    expect(s.history).toHaveLength(1);
    expect(s.history[0]!.impliedTempC).toBeLessThan(predicted);
  });

  it("an earlier forecast follows a lower multiplier", () => {
    const base = scenario(ENV(-5, 3), GEAR("medium"));
    const predicted = nominalSkinTempAt("hands", "medium", segs, T, 1);
    const drop = expectedDrop(PLACEHOLDER_MAPPING, predicted - 6);
    const s = updateEstimator(initialEstimator(), { tMin: T, quality: "full", dropFraction: drop }, "medium", segs, PLACEHOLDER_MAPPING);
    const before = forecast(base).headline.actWithinMin!;
    const after = forecast({ ...base, perfusionMultiplier: s.multiplier }).headline.actWithinMin!;
    expect(after).toBeLessThanOrEqual(before);
  });

  it("refused runs never change the multiplier", () => {
    const s = updateEstimator(initialEstimator(), { tMin: T, quality: "refused", dropFraction: 0.6 }, "medium", segs, PLACEHOLDER_MAPPING);
    expect(s.multiplier).toBe(1);
    expect(s.history[0]!.note).toMatch(/refused/i);
  });

  it("partial runs move less than full runs", () => {
    const drop = 0.5;
    const full = updateEstimator(initialEstimator(), { tMin: T, quality: "full", dropFraction: drop }, "medium", segs, PLACEHOLDER_MAPPING);
    const part = updateEstimator(initialEstimator(), { tMin: T, quality: "partial", dropFraction: drop }, "medium", segs, PLACEHOLDER_MAPPING);
    expect(1 - part.multiplier).toBeLessThan(1 - full.multiplier);
    expect(1 - part.multiplier).toBeGreaterThan(0);
  });

  it("does nothing when personalization is disabled", () => {
    const s = updateEstimator(initialEstimator(false), { tMin: T, quality: "full", dropFraction: 0.6 }, "medium", segs, PLACEHOLDER_MAPPING);
    expect(s.multiplier).toBe(1);
  });

  it("no detectable drop while the model already predicts warm fingers leaves the multiplier alone", () => {
    const warmSegs = [{ fromMin: 0, env: ENV(15, 0) }];
    const s = updateEstimator(initialEstimator(), { tMin: 5, quality: "full", dropFraction: 0 }, "heavy", warmSegs, PLACEHOLDER_MAPPING);
    expect(s.multiplier).toBe(1);
  });

  it("upward moves are damped and capped so it cannot become much more optimistic", () => {
    let s = initialEstimator();
    for (let i = 0; i < 12; i++) s = updateEstimator(s, { tMin: T, quality: "full", dropFraction: 0 }, "medium", segs, PLACEHOLDER_MAPPING);
    expect(s.multiplier).toBeLessThanOrEqual(ESTIMATOR.max);
    // one upward step moves at most half of the unclamped step
    const one = updateEstimator(initialEstimator(), { tMin: T, quality: "full", dropFraction: 0 }, "medium", segs, PLACEHOLDER_MAPPING);
    expect(one.multiplier - 1).toBeLessThan(0.2);
  });

  it("stays inside its bounds under repeated large drops", () => {
    let s = initialEstimator();
    for (let i = 0; i < 20; i++) s = updateEstimator(s, { tMin: T, quality: "full", dropFraction: 0.9 }, "medium", segs, PLACEHOLDER_MAPPING);
    expect(s.multiplier).toBeGreaterThanOrEqual(ESTIMATOR.min);
  });

  it("ignores non-finite scores", () => {
    const s = updateEstimator(initialEstimator(), { tMin: T, quality: "full", dropFraction: NaN }, "medium", segs, PLACEHOLDER_MAPPING);
    expect(s.multiplier).toBe(1);
  });
});

describe("tap mapping", () => {
  it("expectedDrop and tempFromDrop are inverses outside the dead zone", () => {
    const t = 18;
    const d = expectedDrop(PLACEHOLDER_MAPPING, t);
    expect(tempFromDrop(PLACEHOLDER_MAPPING, d)).toBeCloseTo(t, 6);
  });
  it("returns null inside the dead zone and for bad input", () => {
    expect(tempFromDrop(PLACEHOLDER_MAPPING, 0.02)).toBeNull();
    expect(tempFromDrop(PLACEHOLDER_MAPPING, NaN)).toBeNull();
  });
  it("the default mapping is labeled a placeholder", () => {
    expect(PLACEHOLDER_MAPPING.kind).toBe("placeholder");
    expect(PLACEHOLDER_MAPPING.note).toMatch(/placeholder/i);
  });
});
