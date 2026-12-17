// Work / warm-up planning for a 4-hour shift.
//
// Reference: ACGIH TLV "Work/Warm-up Schedule for a 4-Hour Shift" (moderate to heavy work, 10-minute
// warm-ups in a warm location, sunny sky, dry clothing), as adapted from ACGIH 2012 TLVs by the
// University of Maryland ESSR (essr.umd.edu, ACGIHModerateToHeavyWork.pdf). The table is a fixed
// lookup on air temperature and wind. It does not know your gloves, whether you are wet, or how fast
// your hands rewarm during a break.
//
// Our inference: simulate the whole shift (work, warm room, work, ...) with the shared engine for a
// population of simulated people, and find the longest work period for which a target share (half for
// the typical worker, 9 in 10 for a cautious plan) get no warning across the full 4 hours. Breaks are part of
// the physics: if 10 minutes is not enough to rewarm, the next work period starts colder and the
// schedule gets shorter. This is a model result, not a standard; the ACGIH cell is shown beside it.
import type { EnvironmentSegment } from '@frostcast/engine';
import { SEED, sampleDraws, type Personal } from './forecast';
import { PARTS, type Conditions, type PartId } from './params';
import { outdoorEnv, simulateSchedule, WARM_ROOM } from './thermal';

export const SHIFT_MIN = 240;
export const BREAK_MIN = 10;
export const SHIFT_RUNS = 64;
/** Candidate work periods: the ACGIH steps plus finer steps below 30 min. */
export const WORK_STEPS = [5, 10, 15, 20, 25, 30, 40, 55, 75, 120, 240];

// ---------- ACGIH table (°F rows, mph columns), transcribed from the UMD ESSR adaptation ----------
export type AcgihCell = { work: number; breaks: number } | 'none' | 'stop';
const W = (work: number, breaks: number): AcgihCell => ({ work, breaks });
const N: AcgihCell = 'none', S: AcgihCell = 'stop';
export const ACGIH_WIND_MPH = [0, 5, 10, 15, 20];
export const ACGIH_ROWS: { label: string; fHi: number; cells: AcgihCell[] }[] = [
  { label: '5 to 9', fHi: 9, cells: [N, N, N, N, W(120, 1)] },
  { label: '0 to 4', fHi: 4, cells: [N, N, N, W(120, 1), W(120, 1)] },
  { label: '−1 to −5', fHi: -1, cells: [N, N, W(120, 1), W(120, 1), W(75, 2)] },
  { label: '−10 to −14', fHi: -10, cells: [N, W(120, 1), W(120, 1), W(75, 2), W(55, 3)] },
  { label: '−15 to −19', fHi: -15, cells: [W(120, 1), W(120, 1), W(75, 2), W(55, 3), W(40, 4)] },
  { label: '−20 to −24', fHi: -20, cells: [W(120, 1), W(75, 2), W(55, 3), W(40, 4), W(30, 5)] },
  { label: '−25 to −29', fHi: -25, cells: [W(75, 2), W(55, 3), W(40, 4), W(30, 5), S] },
  { label: '−30 to −34', fHi: -30, cells: [W(55, 3), W(40, 4), W(30, 5), S, S] },
  { label: '−35 to −39', fHi: -35, cells: [W(40, 4), W(30, 5), S, S, S] },
  { label: '−40 to −44', fHi: -40, cells: [W(30, 5), S, S, S, S] },
  { label: '−45 and below', fHi: -45, cells: [S, S, S, S, S] },
];
/** Representative °F for each row (its midpoint), used to run the model on the same grid. */
export const ACGIH_ROW_F = [7, 2, -3, -12, -17, -22, -27, -32, -37, -42, -47];

/**
 * Look up the ACGIH cell. Rows are matched on the warmest row the temperature is at or below; the
 * source table has no −6 to −9 °F row, so those temperatures fall to the colder −10 to −14 row
 * (the cautious choice). Wind rounds down to a column and caps at 20 mph.
 */
export function acgihCell(airF: number, windMph: number): { cell: AcgihCell; row: number; col: number } {
  if (airF > 9) return { cell: 'none', row: -1, col: -1 };
  let row = ACGIH_ROWS.findIndex((r) => airF >= r.fHi - 4.999 && airF <= r.fHi + 0.999);
  if (row < 0) row = ACGIH_ROWS.findIndex((r) => r.fHi <= airF);
  if (row < 0) row = ACGIH_ROWS.length - 1;
  if (airF <= -45) row = ACGIH_ROWS.length - 1;
  const col = Math.min(4, Math.max(0, Math.floor(windMph / 5)));
  return { cell: ACGIH_ROWS[row].cells[col], row, col };
}

// ---------- Model ----------
export function shiftSegments(c: Conditions, workMin: number): EnvironmentSegment[] {
  const out = outdoorEnv(c);
  const segs: EnvironmentSegment[] = [];
  for (let t = 0; t < SHIFT_MIN; t += workMin + BREAK_MIN) {
    segs.push({ fromMin: t, env: out });
    if (t + workMin < SHIFT_MIN) segs.push({ fromMin: t + workMin, env: WARM_ROOM });
  }
  return segs;
}

/**
 * What counts as a warning. ACGIH's schedule is about cold injury, so "injury" (frostbite risk, skin
 * at 2 °C, on any part) is the like-for-like comparison. "dexterity" adds clumsy hands (finger skin
 * 15 °C, Heus et al. 1995), for work that needs nimble fingers.
 */
export type ShiftNeed = 'injury' | 'dexterity';

/** Per simulated person: did they get a warning at some point during the shift? */
export function shiftWarned(c: Conditions, personal: Personal, workMin: number, need: ShiftNeed, runs = SHIFT_RUNS, parts: PartId[] = PARTS): boolean[] {
  const segs = shiftSegments(c, workMin);
  return sampleDraws(runs, personal, SEED).map((d) => parts.some((p) => {
    const r = simulateSchedule(p, c, d, segs, SHIFT_MIN);
    return isFinite(r.frostbiteRiskMin) || (need === 'dexterity' && p === 'hands' && isFinite(r.clumsyMin));
  }));
}

export interface ShiftPlan {
  /** Longest work period from WORK_STEPS that keeps the target share warning-free, or 0 if none does. */
  workMin: number;
  breaks: number;
  okShare: number;
  /** Typical person's hands: minutes in the warm room to get back within 3 °C of their starting skin temperature, after one work period. */
  rewarmMin: number | null;
  /** Typical person's finger skin at the end of the first work period, °C. */
  handsAfterWorkC: number | null;
  /** The body part that most often stops a longer work period, or null if nothing limits it. */
  limitPart: PartId | null;
}

/**
 * Longest work period such that at least `share` of simulated people stay warning-free all shift.
 * share 0.5 = the typical worker; 0.9 = cautious, protects the 1 in 10 who cool fastest.
 */
export function planShift(c: Conditions, personal: Personal, need: ShiftNeed = 'injury', share = 0.5, runs = SHIFT_RUNS, parts: PartId[] = PARTS): ShiftPlan {
  let best = 0, okShare = 0;
  let lo = 0, hi = WORK_STEPS.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const warned = shiftWarned(c, personal, WORK_STEPS[mid], need, runs, parts);
    const s = warned.filter((w) => !w).length / runs;
    if (s >= share) { best = WORK_STEPS[mid]; okShare = s; lo = mid + 1; } else hi = mid - 1;
  }
  const breaks = best >= SHIFT_MIN ? 0 : best > 0 ? Math.ceil(SHIFT_MIN / (best + BREAK_MIN)) - 1 : 0;
  let rewarmMin: number | null = null, handsAfterWorkC: number | null = null;
  const work = best || WORK_STEPS[0];
  if (work < SHIFT_MIN) {
    const typical = { perfusion: personal.perfusionMult, risk: { mult: 1, sigma: 0.25 }, run: null };
    const segs: EnvironmentSegment[] = [{ fromMin: 0, env: outdoorEnv(c) }, { fromMin: work, env: WARM_ROOM }];
    const r = simulateSchedule('hands', c, typical, segs, work + 60);
    const start = r.skinPerMin[0];
    handsAfterWorkC = r.skinPerMin[work];
    for (let m = work; m < r.skinPerMin.length; m++) if (r.skinPerMin[m] >= start - 3) { rewarmMin = m - work; break; }
  }
  // What stops a longer stint: the part that warns most often at the next step up.
  let limitPart: PartId | null = null;
  const nextIdx = best ? WORK_STEPS.indexOf(best) + 1 : 0;
  if (nextIdx < WORK_STEPS.length) {
    let most = 0;
    for (const p of PARTS) {
      const n = shiftWarned(c, personal, WORK_STEPS[nextIdx], need, runs, [p]).filter(Boolean).length;
      if (n > most) { most = n; limitPart = p; }
    }
  }
  return { workMin: best, breaks, okShare, rewarmMin, handsAfterWorkC, limitPart };
}

/** The model on the ACGIH grid, for the comparison figure: moderate-to-heavy work, given gear. */
export function modelGrid(gear: Pick<Conditions, 'gloves' | 'boots' | 'headwear'>, share = 0.5, runs = 32, parts: PartId[] = PARTS): number[][] {
  const F2C = (f: number) => ((f - 32) * 5) / 9;
  return ACGIH_ROW_F.map((f) => ACGIH_WIND_MPH.map((mph) =>
    planShift({ ...gear, airC: F2C(f), windMs: mph * 0.44704, wet: false, activity: 'active' }, { perfusionMult: 1, riskFactors: [] }, 'injury', share, runs, parts).workMin));
}
