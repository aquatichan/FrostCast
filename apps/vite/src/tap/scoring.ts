import { mean, quantileSorted, sd } from '../model/stats';
// Tap game scoring and run labels. Pure functions so replay mode runs the same pipeline.

export const ROUND_MS = 20_000;
export const PRACTICE_ROUNDS = 3;

export interface TapTarget { id: number; x: number; y: number; r: number; shownAt: number }
export interface TapEvent {
  t: number; // ms since round start
  x: number; // 0..1 of arena width
  y: number; // 0..1 of arena height
  hit: boolean;
  targetId: number | null;
  /** Contact size in CSS px from PointerEvent.width/height, when the device reports it. */
  contact: number | null;
}

export interface TapSession {
  id: string;
  kind: 'practice' | 'baseline' | 'check';
  startedAt: number; // epoch ms
  durationMs: number; // how long it actually ran
  targets: TapTarget[];
  taps: TapEvent[];
  /** Minutes outside at the time of a check, if a session was running. */
  outdoorMin: number | null;
  /** Finger temperature typed in during the bench test, °C (optional). */
  fingerTempC?: number | null;
  /** User said they tapped with a glove on. */
  glovesOn?: boolean;
  /** Arena size in CSS px, needed to convert positions to px for Fitts' law and miss error. */
  arenaW?: number;
  arenaH?: number;
}

export type RunLabel = 'Full' | 'Partial' | 'Refused';

export interface TapScore {
  hits: number;
  misses: number;
  accuracy: number; // 0..1
  hitsPerMin: number;
  score: number; // hitsPerMin × accuracy
  meanReactionMs: number | null;
  /** Reaction times (target shown → hit), ms. Kept for histograms and baseline comparison. */
  rts: number[];
  rtMedian: number | null;
  rtSd: number | null;
  rtP90: number | null;
  /** Coefficient of variation of reaction time, SD / mean. */
  rtCv: number | null;
  /** Mean time between consecutive taps, ms. */
  itiMean: number | null;
  /** Fitts' law throughput, bits/s: mean over hits of log2(D/W + 1) / MT (Shannon formulation, nominal W). */
  fittsTP: number | null;
  /** Mean distance of missed taps from the target centre, px. */
  missErrPx: number | null;
  /** Targets that jumped away untapped. */
  expired: number;
  medianContact: number | null;
  label: RunLabel;
  reasons: string[];
}

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export function scoreSession(s: TapSession, baseline?: TapScore | null): TapScore {
  const hits = s.taps.filter((t) => t.hit).length;
  const misses = s.taps.length - hits;
  const accuracy = s.taps.length ? hits / s.taps.length : 0;
  const minutes = Math.max(s.durationMs, 1) / 60_000;
  const hitsPerMin = hits / minutes;
  const score = hitsPerMin * accuracy;

  const shown = new Map(s.targets.map((t) => [t.id, t.shownAt]));
  const rts = s.taps
    .filter((t) => t.hit && t.targetId != null && shown.has(t.targetId))
    .map((t) => t.t - (shown.get(t.targetId!) ?? t.t));
  const meanReactionMs = rts.length ? rts.reduce((a, b) => a + b, 0) / rts.length : null;
  const rtSorted = [...rts].sort((a, b) => a - b);
  const rtMedian = rts.length ? quantileSorted(rtSorted, 0.5) : null;
  const rtSd = rts.length > 1 ? sd(rts) : null;
  const rtP90 = rts.length ? quantileSorted(rtSorted, 0.9) : null;
  const rtCv = rtSd != null && meanReactionMs ? rtSd / meanReactionMs : null;
  const itis = s.taps.slice(1).map((t, i) => t.t - s.taps[i].t);
  const itiMean = itis.length ? mean(itis) : null;

  let fittsTP: number | null = null;
  let missErrPx: number | null = null;
  if (s.arenaW && s.arenaH) {
    const W = s.arenaW, H = s.arenaH;
    const byId = new Map(s.targets.map((t) => [t.id, t]));
    const tps: number[] = [];
    for (let i = 1; i < s.taps.length; i++) {
      const tap = s.taps[i];
      if (!tap.hit || tap.targetId == null) continue;
      const tg = byId.get(tap.targetId)!;
      const prev = s.taps[i - 1];
      const D = Math.hypot((tg.x - prev.x) * W, (tg.y - prev.y) * H);
      const MT = (tap.t - Math.max(prev.t, tg.shownAt)) / 1000;
      if (MT > 0.05) tps.push(Math.log2(D / (2 * tg.r) + 1) / MT);
    }
    fittsTP = tps.length >= 3 ? mean(tps) : null;
    const errs: number[] = [];
    for (const tap of s.taps) {
      if (tap.hit) continue;
      // Nearest target on screen at that moment = the latest one shown before the tap.
      const tg = [...s.targets].reverse().find((t) => t.shownAt <= tap.t);
      if (tg) errs.push(Math.hypot((tap.x - tg.x) * W, (tap.y - tg.y) * H));
    }
    missErrPx = errs.length ? mean(errs) : null;
  }
  const expired = Math.max(0, s.targets.length - hits - 1);

  const contacts = s.taps.map((t) => t.contact).filter((c): c is number => c != null && c > 1);
  const medianContact = median(contacts);

  const reasons: string[] = [];
  let label: RunLabel = 'Full';
  if (s.glovesOn) reasons.push('Tapped with a glove on');
  if (s.durationMs < 10_000) reasons.push('Stopped before 10 seconds');
  if (s.taps.length < 8) reasons.push('Too few taps to score');
  if (s.taps.length >= 8 && accuracy < 0.5) reasons.push('Most taps missed, which usually means a glove or a moving phone');
  if (medianContact != null && baseline?.medianContact != null && medianContact > 1.8 * baseline.medianContact) {
    reasons.push('Touches are much wider than your baseline, which looks like a glove');
  }
  if (reasons.length) label = 'Refused';
  else if (s.durationMs < ROUND_MS - 500) {
    label = 'Partial';
    reasons.push('Stopped early, so it is shown but does not move the forecast');
  }
  return { hits, misses, accuracy, hitsPerMin, score, meanReactionMs, rts, rtMedian, rtSd, rtP90, rtCv, itiMean, fittsTP, missErrPx, expired, medianContact, label, reasons };
}

/** Fractional score drop vs baseline (0.2 = 20% worse). Negative means better than baseline. */
export function scoreDrop(score: number, baselineScore: number): number {
  if (baselineScore <= 0) return 0;
  return 1 - score / baselineScore;
}
