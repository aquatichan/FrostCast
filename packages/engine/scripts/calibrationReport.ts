/**
 * Prints the model-vs-published comparison table for the validation section.
 * Run: npm run calibrate
 *
 * Labels matter: FITTED rows were used to set parameters (calibration, not validation).
 * HELD-OUT rows were not used to set any parameter.
 */
import {
  ENGINE_VERSION,
  PART_SPECS,
  cToF,
  fToC,
  forecast,
  makeScenario,
  mphToMs,
  mulberry32,
  nwsWindChillF,
  riskAdjustment,
  runSeed,
  sampleRunParams,
  simulateRun,
} from "../src/index";

const f1 = (x: number | null) => (x === null ? "not reached" : x.toFixed(1));

// Row 1: hand skin, 10 C, 10 min (FITTED)
{
  const spec = { ...PART_SPECS.hands, startSkinC: 29.9 };
  const risk = riskAdjustment([]);
  const temps: number[] = [];
  for (let i = 0; i < 400; i++) {
    const rp = sampleRunParams(mulberry32(runSeed(11, i)), 1, risk, spec);
    temps.push(simulateRun(spec, rp, "bare", [{ fromMin: 0, env: { airTempC: 10, windMs: 0.3, wetness: 0, activity: "rest" } }], 12).skinPerMin[10]!);
  }
  temps.sort((a, b) => a - b);
  const q = (p: number) => temps[Math.min(temps.length - 1, Math.ceil(p * temps.length) - 1)]!;
  console.log(`| FITTED | 10 C air, light clothing, 10 min | hand skin | 19.5 C (Budidha and Kyriacou 2018, start 29.9 C, n = 15) | median ${f1(q(0.5))} C, 80% band ${f1(q(0.1))} to ${f1(q(0.9))} C | ${q(0.1) <= 19.5 && 19.5 <= q(0.9) ? "yes" : "no"} |`);
}

// Row 2: NWS brochure example (HELD-OUT; face-skin chart applied to nose and ears)
{
  const tempF = 0;
  const mph = 15;
  const wc = nwsWindChillF(tempF, mph);
  for (const part of ["nose", "ears"] as const) {
    const s = makeScenario({
      env: { airTempC: fToC(tempF), windMs: mphToMs(mph), wetness: 0, activity: "rest" },
      gear: { hands: "bare", feet: "bare", ears: "bare", nose: "bare" },
      runs: 400,
      seed: 5,
    });
    const f = forecast(s);
    const b = f.parts[part].frostbiteRisk;
    const within = b.low !== null && b.high !== null && b.low <= 30 && 30 <= b.high;
    console.log(`| HELD-OUT | ${tempF} F, ${mph} mph (wind chill ${wc.toFixed(0)} F), bare, at face height | ${part} frostbite risk (2 C) | 30 min until exposed skin can freeze (NWS brochure) | ${f1(b.low)} to ${f1(b.high)} min (median ${f1(b.mid)}) | ${within ? "yes" : "no"} |`);
  }
}

console.log(`\nEngine ${ENGINE_VERSION}. Not clinically validated. The NWS index describes exposed FACE skin, so it is a rough check for nose and ears only.`);
console.log("TODO before quoting: open the Danielsson 2002 DTIC PDF and add the dry vs wet finger rows; add three more NWS chart cells read from the chart image.");
void cToF;
