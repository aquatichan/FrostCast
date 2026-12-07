import { describe, expect, it } from "vitest";
import {
  PART_SPECS,
  forecast,
  mulberry32,
  nominalRun,
  nominalRunParams,
  nwsWindChillF,
  riskAdjustment,
  sampleRunParams,
  simulateRun,
  validateScenario,
  runSeed,
  cToF,
  msToMph,
} from "../src/index";
import { ENV, GEAR, scenario } from "./helpers";

const seg = (airTempC: number, windMs: number, wetness = 0) => [
  { fromMin: 0, env: { airTempC, windMs, wetness, activity: "rest" as const } },
];

describe("thermal model", () => {
  it("stays at its starting skin temperature in the reference environment", () => {
    const r = simulateRun(PART_SPECS.hands, nominalRunParams(1, PART_SPECS.hands), "bare", seg(22, 0), 60);
    expect(Math.abs(r.skinPerMin[60]! - r.skinPerMin[0]!)).toBeLessThan(0.3);
  });

  it("matches the published hand-cooling point (29.9 C to 19.5 C in 10 min at 10 C) within 1 C at nominal parameters", () => {
    // Hand parameters were FITTED to this point, so this is calibration, not validation.
    const spec = { ...PART_SPECS.hands, startSkinC: 29.9 };
    const r = simulateRun(spec, nominalRunParams(1, spec), "bare", seg(10, 0.3), 15);
    expect(Math.abs(r.skinPerMin[10]! - 19.5)).toBeLessThan(1.0);
  });

  it("the 80% band at 10 minutes contains the published 19.5 C", () => {
    const spec = { ...PART_SPECS.hands, startSkinC: 29.9 };
    const risk = riskAdjustment([]);
    const temps: number[] = [];
    for (let i = 0; i < 300; i++) {
      const rp = sampleRunParams(mulberry32(runSeed(7, i)), 1, risk, spec);
      temps.push(simulateRun(spec, rp, "bare", seg(10, 0.3), 12).skinPerMin[10]!);
    }
    temps.sort((a, b) => a - b);
    const p10 = temps[Math.floor(0.1 * temps.length)]!;
    const p90 = temps[Math.ceil(0.9 * temps.length) - 1]!;
    expect(p10).toBeLessThanOrEqual(19.5);
    expect(p90).toBeGreaterThanOrEqual(19.5);
  });

  it("cools faster with colder air, more wind and wet gear; slower with heavier gear and more perfusion", () => {
    const t = (air: number, wind: number, wet: number, gear: "light" | "medium" | "heavy", perf = 1) =>
      nominalRun("hands", gear, seg(air, wind, wet), 180, perf).clumsyMin;
    const base = t(-5, 3, 0, "medium");
    expect(t(-15, 3, 0, "medium")).toBeLessThan(base);
    expect(t(-5, 8, 0, "medium")).toBeLessThan(base);
    expect(t(-5, 3, 0.8, "medium")).toBeLessThan(base);
    expect(t(-5, 3, 0, "heavy")).toBeGreaterThan(base);
    expect(t(-5, 3, 0, "light")).toBeLessThan(base);
    expect(t(-5, 3, 0, "medium", 0.6)).toBeLessThan(base);
  });

  it("does not predict frostbite risk when air is warm", () => {
    const f = forecast(scenario(ENV(8, 2), GEAR("bare")));
    expect(f.parts.hands.frostbiteRisk.low).toBeNull();
    expect(f.parts.nose.frostbiteRisk.low).toBeNull();
  });
});

describe("forecast", () => {
  it("is deterministic for the same seed and differs for another seed", () => {
    const s = scenario(ENV(-10, 4), GEAR("light"));
    const a = forecast(s);
    const b = forecast(s);
    const c = forecast({ ...s, seed: 99 });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(c));
  });

  it("returns ordered bands (low <= mid <= high) wherever values exist", () => {
    const f = forecast(scenario(ENV(-12, 5, 0.2), GEAR("medium", "light")));
    for (const p of Object.values(f.parts)) {
      for (const b of [p.clumsy, p.frostbiteRisk, p.freezing]) {
        if (!b) continue;
        if (b.low !== null && b.mid !== null) expect(b.low).toBeLessThanOrEqual(b.mid);
        if (b.mid !== null && b.high !== null) expect(b.mid).toBeLessThanOrEqual(b.high);
      }
    }
  });

  it("only hands have a clumsy band", () => {
    const f = forecast(scenario(ENV(-10, 4), GEAR("light")));
    expect(f.parts.hands.clumsy).not.toBeNull();
    expect(f.parts.feet.clumsy).toBeNull();
    expect(f.parts.ears.clumsy).toBeNull();
    expect(f.parts.nose.clumsy).toBeNull();
  });

  it("risk factors move the forecast earlier", () => {
    const base = scenario(ENV(-8, 4), GEAR("medium"));
    const a = forecast(base).parts.hands.clumsy!.mid!;
    const b = forecast({ ...base, riskFactors: ["raynauds", "smoking"] }).parts.hands.clumsy!.mid!;
    expect(b).toBeLessThan(a);
  });

  it("a lower perfusion multiplier moves the headline earlier", () => {
    const base = scenario(ENV(-8, 4), GEAR("medium"));
    const a = forecast(base).headline.actWithinMin!;
    const b = forecast({ ...base, perfusionMultiplier: 0.6 }).headline.actWithinMin!;
    expect(b).toBeLessThanOrEqual(a);
  });

  it("supports a changing environment (wind picks up later)", () => {
    const calm = scenario(ENV(-8, 1), GEAR("medium"));
    const windy = { ...calm, segments: [calm.segments[0]!, { fromMin: 20, env: ENV(-8, 10) }] };
    const a = forecast(calm).parts.hands.clumsy!.mid;
    const b = forecast(windy).parts.hands.clumsy!.mid;
    expect(b).not.toBeNull();
    if (a !== null) expect(b!).toBeLessThanOrEqual(a);
  });

  it("never produces a reassuring headline, even when nothing is reached", () => {
    for (const s of [scenario(ENV(15, 0), GEAR("heavy", "heavy")), scenario(ENV(-25, 12, 0.5), GEAR("bare", "bare"))]) {
      const f = forecast(s);
      expect(f.headline.text.length).toBeGreaterThan(10);
      expect(f.headline.text).not.toMatch(/\b(safe|no risk|all clear|nothing to worry)\b/i);
    }
    const none = forecast(scenario(ENV(15, 0), GEAR("heavy", "heavy")));
    expect(none.headline.actWithinMin).toBeNull();
    expect(none.headline.text).toMatch(/keep checking/i);
  });

  it("rounds the headline down to whole minutes and never above the model's p10", () => {
    const f = forecast(scenario(ENV(-10, 4), GEAR("light")));
    const lows = [f.parts.hands.clumsy!.low, ...Object.values(f.parts).map((p) => p.frostbiteRisk.low)].filter((x): x is number => x !== null);
    expect(f.headline.actWithinMin).toBe(Math.floor(Math.min(...lows)));
  });

  it("validates inputs", () => {
    const good = scenario(ENV(-5, 3), GEAR("light"));
    expect(validateScenario(good)).toEqual([]);
    expect(validateScenario({ ...good, runs: 5 }).length).toBeGreaterThan(0);
    expect(validateScenario({ ...good, segments: [{ fromMin: 5, env: ENV(0, 0) }] }).length).toBeGreaterThan(0);
    expect(validateScenario({ ...good, segments: [{ fromMin: 0, env: ENV(-200, 0) }] }).length).toBeGreaterThan(0);
    expect(validateScenario({ ...good, perfusionMultiplier: -1 }).length).toBeGreaterThan(0);
    expect(() => forecast({ ...good, horizonMin: 5 })).toThrow(/Invalid scenario/);
  });

  it("runs fast enough for sliders (200 runs, 4 parts) in under 1.5 s", () => {
    const t0 = performance.now();
    forecast(scenario(ENV(-10, 4), GEAR("medium"), { runs: 200 }));
    expect(performance.now() - t0).toBeLessThan(1500);
  });
});

describe("NWS wind chill reference", () => {
  it("reproduces the brochure example: 0 F and 15 mph gives about -19 F", () => {
    expect(nwsWindChillF(0, 15)).toBeGreaterThan(-20);
    expect(nwsWindChillF(0, 15)).toBeLessThan(-18);
  });
  it("unit helpers round-trip", () => {
    expect(cToF(-17.78)).toBeCloseTo(0, 1);
    expect(msToMph(6.7056)).toBeCloseTo(15, 1);
  });
});

describe("explicit-perfusion start state (ears and nose)", () => {
  it("starts at a steady, plausible indoor skin temperature and stays there", () => {
    for (const part of ["ears", "nose"] as const) {
      const spec = PART_SPECS[part];
      const r = simulateRun(spec, nominalRunParams(1, spec), "bare", seg(22, 0), 30);
      expect(r.skinPerMin[0]!).toBeGreaterThan(28);
      expect(r.skinPerMin[0]!).toBeLessThan(34);
      expect(Math.abs(r.skinPerMin[30]! - r.skinPerMin[0]!)).toBeLessThan(0.3);
    }
  });
});
