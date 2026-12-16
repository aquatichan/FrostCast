// Validation plan A: model against published numbers. Used by the app's Validation panel and tests.
import { forecast } from './forecast';
import type { Conditions } from './params';
import { PART_SPECS as ENGINE_SPECS, mulberry32, riskAdjustment, runSeed, sampleRunParams, simulateRun } from '@frostcast/engine';
import { quantileSorted } from './stats';

const F = (f: number) => ((f - 32) * 5) / 9;
const MPH = (m: number) => m * 0.44704;

const base: Conditions = { airC: 10, windMs: 0.3, wet: false, gloves: 'none', boots: 'winter', headwear: 'none', activity: 'rest' };

export interface ValidationRow {
  condition: string;
  part: string;
  published: string;
  source: string;
  predicted: string;
  withinBand: boolean;
  /** Numeric values for error metrics. */
  kind: 'tempC' | 'minutes';
  pub: number;
  pred: number;
}

export interface ValidationSummary {
  budidhaErrC: number;
  /** NWS cells: geometric mean of predicted/published (1 = unbiased). */
  nwsGeoRatio: number;
  /** Mean absolute log10 error; 0.30 ≈ off by 2× on average. */
  nwsMale: number;
  covered: number;
  n: number;
}

export function summarize(rows: ValidationRow[]): ValidationSummary {
  const b = rows.find((r) => r.kind === 'tempC')!;
  const m = rows.filter((r) => r.kind === 'minutes' && isFinite(r.pred) && r.pred > 0);
  const logs = m.map((r) => Math.log10(r.pred / r.pub));
  return {
    budidhaErrC: b.pred - b.pub,
    nwsGeoRatio: Math.pow(10, logs.reduce((a, x) => a + x, 0) / logs.length),
    nwsMale: logs.reduce((a, x) => a + Math.abs(x), 0) / logs.length,
    covered: rows.filter((r) => r.withinBand).length,
    n: rows.length,
  };
}

/**
 * Hand skin temperature after 10 min in 10 °C still air, bare hands (Budidha & Kyriacou 2018).
 * Same setup as the engine's calibration report: start at the study's 29.9 °C, 0.3 m/s at the hand.
 * This point was used to tune the engine's hand parameters, so it is calibration, not validation.
 */
export function budidhaCheck() {
  const spec = { ...ENGINE_SPECS.hands, startSkinC: 29.9 };
  const risk = riskAdjustment([]);
  const env = [{ fromMin: 0, env: { airTempC: 10, windMs: 0.3, wetness: 0, activity: 'rest' as const } }];
  const vals = Array.from({ length: 400 }, (_, i) =>
    simulateRun(spec, sampleRunParams(mulberry32(runSeed(11, i)), 1, risk, spec), 'bare', env, 12).skinPerMin[10]).sort((a, b) => a - b);
  return { lo: quantileSorted(vals, 0.1), hi: quantileSorted(vals, 0.9), typical: quantileSorted(vals, 0.5) };
}

/** NWS wind chill chart frostbite times (bare face skin), checked against nose and ears. */
export const NWS_CELLS: { tempF: number; windMph: number; minutes: number }[] = [
  { tempF: 0, windMph: 30, minutes: 30 },
  { tempF: -10, windMph: 30, minutes: 10 },
  { tempF: -20, windMph: 30, minutes: 5 },
  { tempF: -35, windMph: 25, minutes: 5 },
];

export function nwsCheck() {
  return NWS_CELLS.map((cell) => {
    const c: Conditions = { ...base, airC: F(cell.tempF), windMs: MPH(cell.windMph) };
    const fc = forecast(c, { perfusionMult: 1, riskFactors: [] }, 200, 120);
    return { ...cell, nose: fc.parts.nose.frost, ears: fc.parts.ears.frost };
  });
}

export function validationRows(): ValidationRow[] {
  const b = budidhaCheck();
  const rows: ValidationRow[] = [{
    condition: '10 °C air, still, bare hands, 10 min',
    part: 'Hand skin',
    published: '19.5 °C (from 29.9 °C, n = 15)',
    source: 'Budidha & Kyriacou 2018',
    predicted: `${b.typical.toFixed(2)} °C (band ${b.lo.toFixed(2)}–${b.hi.toFixed(2)})`,
    withinBand: b.lo <= 19.5 && 19.5 <= b.hi,
    kind: 'tempC', pub: 19.5, pred: b.typical,
  }];
  for (const r of nwsCheck()) {
    for (const part of ['nose', 'ears'] as const) {
      const band = r[part];
      const fmt = (x: number) => (isFinite(x) ? x.toFixed(1) : '>120');
      rows.push({
        condition: `${r.tempF} °F, ${r.windMph} mph wind`,
        part: part === 'nose' ? 'Nose' : 'Ears',
        published: `${r.minutes} min to frostbite`,
        source: 'NWS wind chill chart (face skin)',
        predicted: `${fmt(band.mid)} min (band ${fmt(band.lo)}–${fmt(band.hi)})`,
        withinBand: band.lo <= r.minutes && r.minutes <= band.hi,
        kind: 'minutes', pub: r.minutes, pred: band.mid,
      });
    }
  }
  return rows;
}
