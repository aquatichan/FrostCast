import { describe, expect, it } from 'vitest';
import { erf, histogram, mean, median, medianCI, normCdf, quantileSorted, sd, welch, wilson, windChillF } from '../src/model/stats';
import { heatBalance, sensitivity } from '../src/model/analysis';
import { forecast, shiftStats } from '../src/model/forecast';
import { scoreSession, type TapSession } from '../src/tap/scoring';
import { num, mins } from '../src/fmt';
import type { Conditions } from '../src/model/params';

const cold: Conditions = { airC: -12, windMs: 6, wet: false, gloves: 'liner', boots: 'insulated', headwear: 'hat', activity: 'walking' };

describe('stats toolkit', () => {
  it('mean, sd, median, type-7 quantiles match known values', () => {
    expect(mean([1, 2, 3, 4])).toBe(2.5);
    expect(sd([2, 4, 4, 4, 5, 5, 7, 9])).toBeCloseTo(2.138, 3); // sample SD
    expect(median([5, 1, 3])).toBe(3);
    expect(quantileSorted([1, 2, 3, 4], 0.25)).toBeCloseTo(1.75); // NumPy default
  });

  it('median CI brackets the median and widens for small n', () => {
    const xs = Array.from({ length: 300 }, (_, i) => i);
    const [lo, hi] = medianCI(xs);
    expect(lo).toBeLessThan(149.5);
    expect(hi).toBeGreaterThan(149.5);
    expect(hi - lo).toBeGreaterThan(25); // ≈ 2 × 1.96 × √300 / 2 ≈ 34 ranks
    expect(hi - lo).toBeLessThan(45);
  });

  it('Wilson interval matches a textbook case (8/10 → 0.490–0.943)', () => {
    const [lo, hi] = wilson(8, 10);
    expect(lo).toBeCloseTo(0.490, 2);
    expect(hi).toBeCloseTo(0.943, 2);
  });

  it('erf and normal CDF are accurate', () => {
    expect(erf(1)).toBeCloseTo(0.8427008, 6);
    expect(normCdf(1.959964)).toBeCloseTo(0.975, 5);
  });

  it("Welch's test detects a real shift and not a null one", () => {
    const a = Array.from({ length: 40 }, (_, i) => 400 + (i % 10) * 10);
    const b = a.map((x) => x + 80);
    expect(welch(b, a)!.p).toBeLessThan(0.001);
    expect(welch(a, [...a].reverse())!.p).toBeGreaterThan(0.9);
  });

  it('NWS wind chill matches the published chart (0 °F, 15 mph → −19 °F)', () => {
    expect(Math.round(windChillF(0, 15).value)).toBe(-19);
    expect(Math.round(windChillF(-20, 30).value)).toBe(-53);
    expect(windChillF(60, 10).defined).toBe(false);
  });

  it('histogram clamps outliers into the end bins', () => {
    expect(histogram([-5, 50, 150, 5000], 0, 200, 2)).toEqual([2, 2]);
  });

  it('formats with a true minus sign and the horizon', () => {
    expect(num(-3.14159, 2)).toBe('−3.14');
    expect(num(-0.04, 1)).toBe('0.0');
    expect(mins(Infinity)).toBe('>240');
  });
});

describe('forecast distribution output', () => {
  const f = forecast(cold, { perfusionMult: 1, riskFactors: [] }, 200);
  it('quantiles are ordered and the CI contains the median', () => {
    const t = f.parts.hands.impairStats;
    expect(t.p10).toBeLessThanOrEqual(t.p25);
    expect(t.p25).toBeLessThanOrEqual(t.p50);
    expect(t.p50).toBeLessThanOrEqual(t.p75);
    expect(t.p75).toBeLessThanOrEqual(t.p90);
    expect(t.ci50[0]).toBeLessThanOrEqual(t.p50);
    expect(t.ci50[1]).toBeGreaterThanOrEqual(t.p50);
  });
  it('past-threshold curves are monotone CDFs that end at the reached share', () => {
    const c = f.parts.hands.pastImpair;
    for (let m = 1; m < c.length; m++) expect(c[m]).toBeGreaterThanOrEqual(c[m - 1] - 1e-6);
    expect(c[c.length - 1]).toBeCloseTo(f.parts.hands.impairStats.reached / 200, 5);
  });
  it('crossing times are interpolated, not quantized to the 5 s step', () => {
    const t = f.parts.hands.impairStats.p50 * 12; // in 5-s steps
    expect(Math.abs(t - Math.round(t))).toBeGreaterThan(1e-6);
  });
  it('shiftStats subtracts elapsed time and floors at 0', () => {
    const s = shiftStats(f.parts.hands.impairStats, 1000);
    expect(s.p50 === 0 || s.p50 === Infinity).toBe(true);
  });
});

describe('analysis', () => {
  it('heat balance: U is below the bare-skin conductance when gear is on', () => {
    const hb = heatBalance(cold, { perfusionMult: 1, riskFactors: [] });
    const hands = hb.find((h) => h.part === 'hands')!;
    expect(hands.U).toBeLessThan(hands.hConv + hands.hRad);
    expect(hands.q0).toBeGreaterThan(0);
  });
  it('sensitivity: colder air and lighter gloves both make hands clumsy sooner', () => {
    const s = sensitivity(cold, { perfusionMult: 1, riskFactors: [] });
    const air = s.rows.find((r) => r.factor === 'Air temperature')!;
    const gl = s.rows.find((r) => r.factor === 'Gloves')!;
    expect(air.down!.m.handsImpair).toBeLessThan(s.base.handsImpair);
    expect(gl.down!.m.handsImpair).toBeLessThan(s.base.handsImpair);
  });
});

describe('tap stats', () => {
  it("computes Fitts' throughput, RT spread and miss error when the arena size is known", () => {
    const targets = Array.from({ length: 30 }, (_, i) => ({ id: i, x: i % 2 ? 0.2 : 0.8, y: 0.5, r: 28, shownAt: i * 600 }));
    const taps = targets.map((t, i) => ({ t: t.shownAt + 350 + (i % 3) * 20, x: t.x, y: t.y, hit: i % 10 !== 9, targetId: i % 10 !== 9 ? t.id : null, contact: null }));
    const s: TapSession = { id: 'f', kind: 'check', startedAt: 0, durationMs: 20000, targets, taps, outdoorMin: 5, arenaW: 400, arenaH: 600 };
    const sc = scoreSession(s);
    expect(sc.fittsTP).toBeGreaterThan(1);
    expect(sc.fittsTP).toBeLessThan(15);
    expect(sc.rtSd).toBeGreaterThan(0);
    expect(sc.missErrPx).toBe(0); // misses were placed at the centre in this synthetic run
    expect(sc.rts.length).toBe(27);
  });
});
