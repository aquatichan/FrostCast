import {
  CLUMSY_C, FROSTBITE_C, FROSTBITE_EARLY_C, PART_SPECS, PARTS, RISK_FACTORS,
  type Conditions, type PartId, type RiskFactor,
} from './params';
import { simulatePart, type Draw } from './thermal';
import { medianCI, quantileSorted } from './stats';

export const HORIZON_MIN = 240;

/** Small seeded PRNG so bands stay still while a slider is dragged. */
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const lerp = (a: number, b: number, u: number) => a + (b - a) * u;

export interface Personal {
  /** Perfusion multiplier from tap-test personalization. Starts at 1. */
  perfusionMult: number;
  riskFactors: RiskFactor[];
}

export function sampleDraws(n: number, personal: Personal, seed = 7): Draw[] {
  const rnd = mulberry32(seed);
  const draws: Draw[] = [];
  for (let i = 0; i < n; i++) {
    // Person-to-person perfusion: log-normal, ~±30%.
    const g = Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
    let perfusion = Math.exp(0.28 * g) * personal.perfusionMult;
    for (const rf of personal.riskFactors) {
      const [lo, hi] = RISK_FACTORS[rf].perf;
      perfusion *= lerp(lo, hi, rnd());
    }
    // Cold-induced vasodilation: absent in about a third of people, weak to moderate in the rest.
    const civd = rnd() < 0.35 ? 0 : lerp(0.03, 0.3, rnd());
    draws.push({
      perfusion,
      insulation: lerp(0.7, 1.25, rnd()),
      windExposure: lerp(0.5, 1.05, rnd()),
      wetness: lerp(0.4, 1, rnd()),
      civd,
    });
  }
  return draws;
}

export interface Band { lo: number; mid: number; hi: number }

/** Distribution of minutes-to-threshold across simulated people. Infinity = not within horizon. */
export interface TimeStats {
  p10: number; p25: number; p50: number; p75: number; p90: number;
  /** Distribution-free 95% CI of the median (Monte Carlo sampling error only, not model error). */
  ci50: [number, number];
  /** Runs that reached the threshold within the horizon. */
  reached: number;
  n: number;
}

export interface Curve { lo: Float32Array; mid: Float32Array; hi: Float32Array }

export interface PartForecast {
  part: PartId;
  impair: Band; // P10 / P50 / P90 minutes from exposure start
  frost: Band;
  impairStats: TimeStats;
  frostStats: TimeStats;
  /** Share of runs that reach frostbite risk within the horizon. */
  frostShare: number;
  /** Skin temperature P10 / P50 / P90 at each minute, °C. */
  curve: Curve;
  /** Fraction of simulated people past each threshold at each minute (empirical CDF). */
  pastImpair: Float32Array;
  pastFrost: Float32Array;
}

export interface DrawSummary { name: string; unit: string; p10: number; p50: number; p90: number; note: string }

export interface Forecast {
  parts: Record<PartId, PartForecast>;
  /** Kept for older callers: parts.hands.curve. */
  handCurve: Curve;
  runs: number;
  meta: { dtSec: number; horizonMin: number; seed: number; computeMs: number; draws: DrawSummary[] };
}

/** Quantile with Infinity treated as larger than everything. */
export const quantile = quantileSorted;

export function timeStats(values: number[]): TimeStats {
  const s = [...values].sort((x, y) => x - y);
  return {
    p10: quantile(s, 0.1), p25: quantile(s, 0.25), p50: quantile(s, 0.5), p75: quantile(s, 0.75), p90: quantile(s, 0.9),
    ci50: medianCI(s),
    reached: s.filter(isFinite).length,
    n: s.length,
  };
}

const toBand = (t: TimeStats): Band => ({ lo: t.p10, mid: t.p50, hi: t.p90 });

function pastCurve(times: number[], minutes: number): Float32Array {
  const out = new Float32Array(minutes + 1);
  const n = times.length;
  for (const t of times) if (isFinite(t)) out[Math.min(minutes, Math.max(0, Math.ceil(t)))] += 1 / n;
  for (let m = 1; m <= minutes; m++) out[m] += out[m - 1];
  return out;
}

export const DT_SEC = 5;
export const SEED = 7;

export function forecast(c: Conditions, personal: Personal, runs = 300, minutes = HORIZON_MIN): Forecast {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const draws = sampleDraws(runs, personal, SEED);
  const parts = {} as Record<PartId, PartForecast>;
  const col: number[] = new Array(runs);
  for (const part of PARTS) {
    const impair: number[] = [];
    const frost: number[] = [];
    const traces: Float32Array[] = [];
    const th = { impair: PART_SPECS[part].impairC, frost: FROSTBITE_C, frostEarly: FROSTBITE_EARLY_C };
    for (const d of draws) {
      const r = simulatePart(part, c, d, { minutes, trace: true, dtSec: DT_SEC }, th);
      impair.push(r.tImpair);
      frost.push(r.tFrost);
      traces.push(r.skin!);
    }
    const lo = new Float32Array(minutes + 1), mid = new Float32Array(minutes + 1), hi = new Float32Array(minutes + 1);
    for (let m = 0; m <= minutes; m++) {
      for (let k = 0; k < traces.length; k++) col[k] = traces[k][m];
      col.sort((x, y) => x - y);
      lo[m] = quantile(col, 0.1); mid[m] = quantile(col, 0.5); hi[m] = quantile(col, 0.9);
    }
    const impairStats = timeStats(impair);
    const frostStats = timeStats(frost);
    parts[part] = {
      part,
      impair: toBand(impairStats),
      frost: toBand(frostStats),
      impairStats, frostStats,
      frostShare: frostStats.reached / frostStats.n,
      curve: { lo, mid, hi },
      pastImpair: pastCurve(impair, minutes),
      pastFrost: pastCurve(frost, minutes),
    };
  }
  const q3 = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return { p10: quantile(s, 0.1), p50: quantile(s, 0.5), p90: quantile(s, 0.9) }; };
  const drawSummary: DrawSummary[] = [
    { name: 'Perfusion multiplier', unit: '×', ...q3(draws.map((d) => d.perfusion)), note: `log-normal σ = 0.28 × personal ${personal.perfusionMult.toFixed(3)}${personal.riskFactors.length ? ' × risk factors' : ''}` },
    { name: 'Gear insulation multiplier', unit: '×', ...q3(draws.map((d) => d.insulation)), note: 'uniform 0.70–1.25 (fit, compression, wear)' },
    { name: 'Wind exposure multiplier', unit: '×', ...q3(draws.map((d) => d.windExposure)), note: 'uniform 0.50–1.05 (shelter, facing)' },
    { name: 'Wetness (when wet)', unit: '0–1', ...q3(draws.map((d) => d.wetness)), note: 'uniform 0.40–1.00' },
    { name: 'CIVD perfusion floor', unit: '× warm', ...q3(draws.map((d) => d.civd)), note: '35% none, else uniform 0.03–0.30' },
  ];
  const computeMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
  return {
    parts,
    handCurve: parts.hands.curve,
    runs,
    meta: { dtSec: DT_SEC, horizonMin: minutes, seed: SEED, computeMs, draws: drawSummary },
  };
}

/** Shift time stats to "minutes from now" given time already outside. */
export function shiftStats(t: TimeStats, elapsedMin: number): TimeStats {
  const f = (x: number) => (isFinite(x) ? Math.max(0, x - elapsedMin) : Infinity);
  return { ...t, p10: f(t.p10), p25: f(t.p25), p50: f(t.p50), p75: f(t.p75), p90: f(t.p90), ci50: [f(t.ci50[0]), f(t.ci50[1])] };
}

/** Deterministic median-person hand skin temperature after `minutes`, for the estimator. */
export function handSkinAt(c: Conditions, perfusion: number, minutes: number): number {
  const d: Draw = { perfusion, insulation: 1, windExposure: 0.78, wetness: 0.7, civd: 0.12 };
  const th = { impair: CLUMSY_C, frost: FROSTBITE_C, frostEarly: FROSTBITE_EARLY_C };
  return simulatePart('hands', c, d, { minutes: Math.max(0, Math.ceil(minutes)), stopEarly: false }, th).finalSkin;
}

/** Shift a band to "minutes from now" given time already spent outside. */
export function remaining(b: Band, elapsedMin: number): Band {
  const f = (x: number) => (isFinite(x) ? Math.max(0, x - elapsedMin) : Infinity);
  return { lo: f(b.lo), mid: f(b.mid), hi: f(b.hi) };
}
