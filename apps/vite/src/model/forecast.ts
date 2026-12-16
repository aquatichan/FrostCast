import {
  CLUMSY_C, PART_SPECS, PARTS,
  type Conditions, type PartId, type RiskFactor,
} from './params';
import { riskOf, runParams, simulatePart, TYPICAL, type Draw } from './thermal';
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

export interface Personal {
  /** Perfusion multiplier from tap-test personalization. Starts at 1. */
  perfusionMult: number;
  riskFactors: RiskFactor[];
}

export function sampleDraws(n: number, personal: Personal, seed = SEED): Draw[] {
  const risk = riskOf(personal.riskFactors);
  return Array.from({ length: n }, (_, index) => ({ perfusion: personal.perfusionMult, risk, run: { seed, index } }));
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

/** The engine's step for hands and feet (ears and nose use 5 s). */
export const DT_SEC = 10;
export const SEED = 1; // the engine's default seed, so numbers match /api/forecast

export function forecast(c: Conditions, personal: Personal, runs = 300, minutes = HORIZON_MIN): Forecast {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const draws = sampleDraws(runs, personal, SEED);
  const parts = {} as Record<PartId, PartForecast>;
  const col: number[] = new Array(runs);
  for (const part of PARTS) {
    const impair: number[] = [];
    const frost: number[] = [];
    const traces: Float32Array[] = [];
    const th = { impair: PART_SPECS[part].impairC };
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
  // What the engine drew for each person (hands shown; other parts use the same distributions).
  const rps = draws.map((d) => runParams('hands', d));
  const drawSummary: DrawSummary[] = [
    { name: 'Blood flow (perfusion)', unit: '×', ...q3(rps.map((r) => r.perfusionScale)), note: `log-normal, median ${personal.perfusionMult.toFixed(2)} (your hand checks)${personal.riskFactors.length ? ' × risk factors' : ''}` },
    { name: 'Gear insulation', unit: '×', ...q3(rps.map((r) => r.cloScale)), note: 'triangular 0.65–1.35 (fit, compression, wear)' },
    { name: 'Wind at the body', unit: '×', ...q3(rps.map((r) => r.windScale)), note: 'log-normal σ 0.25 (shelter, facing)' },
    { name: 'Air temperature offset', unit: '°C', ...q3(rps.map((r) => r.airOffsetC)), note: 'normal σ 1 °C, ±2.5 (microclimate)' },
    { name: 'Insulation lost when wet', unit: '0–1', ...q3(rps.map((r) => r.wetInsulationLoss)), note: 'uniform 0.3–0.7' },
    { name: 'Cold-induced vasodilation floor', unit: '× warm', ...q3(rps.map((r) => r.vasoFloor)), note: 'uniform 0.03–0.30 for hands' },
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
  const d: Draw = { ...TYPICAL, perfusion };
  const m = Math.max(1, Math.ceil(minutes));
  const r = simulatePart('hands', c, d, { minutes: m, trace: true }, { impair: CLUMSY_C });
  return r.skin![Math.max(0, Math.round(minutes))] ?? r.finalSkin;
}

/** Shift a band to "minutes from now" given time already spent outside. */
export function remaining(b: Band, elapsedMin: number): Band {
  const f = (x: number) => (isFinite(x) ? Math.max(0, x - elapsedMin) : Infinity);
  return { lo: f(b.lo), mid: f(b.mid), hi: f(b.hi) };
}
