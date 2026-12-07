import { describe, expect, it } from "vitest";
import { forecast, planCrew, MAX_CREW } from "../src/index";
import { ENV, GEAR, scenario } from "./helpers";

const segs = [{ fromMin: 0, env: ENV(-10, 4) }];

describe("crew planner", () => {
  it("the weakest member sets the turnaround time", () => {
    const plan = planCrew(
      [
        { id: "a", name: "Ana", gear: GEAR("heavy", "heavy") },
        { id: "b", name: "Ben", gear: GEAR("light", "light"), riskFactors: ["raynauds"] },
      ],
      segs,
    );
    expect(plan.weakest?.id).toBe("b");
    expect(plan.turnaroundMin).toBe(Math.min(...plan.members.map((m) => m.headline.actWithinMin ?? Infinity)));
    expect(plan.text).toMatch(/Ben/);
  });

  it("a single member matches their own forecast headline", () => {
    const plan = planCrew([{ id: "a", name: "Ana", gear: GEAR("medium") }], segs, { seed: 1, runs: 120 });
    const direct = forecast({ ...scenario(segs[0]!.env, GEAR("medium")), seed: 1, runs: 120 });
    expect(plan.turnaroundMin).toBe(direct.headline.actWithinMin);
  });

  it("returns a null turnaround, with no reassurance, when nobody reaches a threshold", () => {
    const plan = planCrew([{ id: "a", name: "Ana", gear: GEAR("heavy", "heavy") }], [{ fromMin: 0, env: ENV(12, 0) }]);
    expect(plan.turnaroundMin).toBeNull();
    expect(plan.text).not.toMatch(/\b(safe|no risk|all clear)\b/i);
  });

  it("rejects empty and oversized crews", () => {
    expect(() => planCrew([], segs)).toThrow();
    const many = Array.from({ length: MAX_CREW + 1 }, (_, i) => ({ id: String(i), name: `P${i}`, gear: GEAR("light") }));
    expect(() => planCrew(many, segs)).toThrow();
  });
});
