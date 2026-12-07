import { describe, expect, it } from "vitest";
import { baselineScore, classifyTapRun, dropFraction, tapScore, type TapRun } from "../src/index";

const good: TapRun = {
  plannedDurationMs: 20000,
  durationMs: 20000,
  targetsShown: 30,
  taps: 34,
  hits: 28,
  glovesOn: false,
  sameHandAsBaseline: true,
  baselineAgeMin: 30,
  highMotion: false,
};

describe("tap run quality labels", () => {
  it("full for a clean run", () => expect(classifyTapRun(good).quality).toBe("full"));
  it("refused with gloves on", () => {
    const r = classifyTapRun({ ...good, glovesOn: true });
    expect(r.quality).toBe("refused");
    expect(r.reasons.join(" ")).toMatch(/gloves/i);
  });
  it("refused when stopped halfway", () => expect(classifyTapRun({ ...good, durationMs: 10000 }).quality).toBe("refused"));
  it("refused for a different hand than baseline", () => expect(classifyTapRun({ ...good, sameHandAsBaseline: false }).quality).toBe("refused"));
  it("refused for random tapping", () => expect(classifyTapRun({ ...good, taps: 200 }).quality).toBe("refused"));
  it("refused with too few targets", () => expect(classifyTapRun({ ...good, targetsShown: 4, taps: 4, hits: 4 }).quality).toBe("refused"));
  it("partial for a slightly short run, high motion or an old baseline", () => {
    expect(classifyTapRun({ ...good, durationMs: 17000 }).quality).toBe("partial");
    expect(classifyTapRun({ ...good, highMotion: true }).quality).toBe("partial");
    expect(classifyTapRun({ ...good, baselineAgeMin: 600 }).quality).toBe("partial");
  });
  it("refused beats partial", () => expect(classifyTapRun({ ...good, glovesOn: true, highMotion: true }).quality).toBe("refused"));
});

describe("scores", () => {
  it("rewards speed and accuracy", () => {
    const fast = tapScore({ hits: 30, targetsShown: 30, durationMs: 20000 });
    const slow = tapScore({ hits: 15, targetsShown: 30, durationMs: 20000 });
    expect(fast).toBeGreaterThan(slow);
  });
  it("handles empty runs", () => expect(tapScore({ hits: 0, targetsShown: 0, durationMs: 0 })).toBe(0));
  it("baseline is the median and drop is fractional", () => {
    expect(baselineScore([1.2, 1.0, 1.4])).toBe(1.2);
    expect(dropFraction(1.2, 0.9)).toBeCloseTo(0.25, 6);
    expect(dropFraction(0, 1)).toBeNaN();
  });
});
