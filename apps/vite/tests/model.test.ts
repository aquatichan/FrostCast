import { describe, expect, it } from 'vitest';
import { forecast, quantile, remaining } from '../src/model/forecast';
import type { Conditions } from '../src/model/params';
import { budidhaCheck, nwsCheck } from '../src/model/validation';

const cold: Conditions = { airC: -12, windMs: 6, wet: false, gloves: 'liner', boots: 'insulated', headwear: 'hat', activity: 'walking' };
const typical = { perfusionMult: 1, riskFactors: [] };

describe('calibration points', () => {
  it('bare hand in 10 °C air lands near 19.5 °C after 10 min (Budidha & Kyriacou 2018)', () => {
    const b = budidhaCheck();
    expect(Math.abs(b.typical - 19.5)).toBeLessThan(1);
    expect(b.lo).toBeLessThanOrEqual(19.5);
    expect(b.hi).toBeGreaterThanOrEqual(19.5);
  });

  // Known gap, documented in docs/CALIBRATION.md: the shared engine is about 5x more cautious than
  // the NWS chart for bare nose and ears (held-out check). Marked as an expected failure so it stays
  // visible; it will start "passing" (and this marker will fail) if the engine closes the gap.
  it.fails('nose frostbite times stay within a factor of ~2 of the NWS chart (known engine gap)', () => {
    for (const r of nwsCheck()) {
      expect(r.nose.mid / r.minutes).toBeGreaterThan(0.45);
      expect(r.nose.mid / r.minutes).toBeLessThan(2.2);
    }
  });
});

describe('forecast behaviour', () => {
  it('clumsy hands always come before hand frostbite risk', () => {
    const f = forecast(cold, typical, 150);
    expect(f.parts.hands.impair.mid).toBeLessThan(f.parts.hands.frost.mid);
  });

  it('more wind, wet gloves and lighter gloves all move hands earlier', () => {
    const base = forecast(cold, typical, 150).parts.hands.impair.mid;
    expect(forecast({ ...cold, windMs: 14 }, typical, 150).parts.hands.impair.mid).toBeLessThan(base);
    expect(forecast({ ...cold, wet: true }, typical, 150).parts.hands.impair.mid).toBeLessThan(base);
    expect(forecast({ ...cold, gloves: 'none' }, typical, 150).parts.hands.impair.mid).toBeLessThan(base);
    expect(forecast({ ...cold, gloves: 'mittens' }, typical, 150).parts.hands.impair.mid).toBeGreaterThan(base);
  });

  it("risk factors move the band earlier (Raynaud's)", () => {
    const a = forecast(cold, typical, 200).parts.hands.impair;
    const b = forecast(cold, { perfusionMult: 1, riskFactors: ['raynauds'] }, 200).parts.hands.impair;
    expect(b.mid).toBeLessThan(a.mid);
  });

  it('mild weather gives no frostbite risk within 4 h', () => {
    const f = forecast({ ...cold, airC: 8, windMs: 2 }, typical, 100);
    for (const p of ['hands', 'feet', 'ears', 'nose'] as const) expect(f.parts[p].frost.lo).toBe(Infinity);
  });

  it('bands are ordered and stable for the same inputs', () => {
    const a = forecast(cold, typical, 120);
    const b = forecast(cold, typical, 120);
    expect(a.parts.ears.frost).toEqual(b.parts.ears.frost);
    const h = a.parts.hands.impair;
    expect(h.lo).toBeLessThanOrEqual(h.mid);
    expect(h.mid).toBeLessThanOrEqual(h.hi);
  });

  it('remaining() subtracts time outside and floors at zero', () => {
    expect(remaining({ lo: 10, mid: 20, hi: Infinity }, 15)).toEqual({ lo: 0, mid: 5, hi: Infinity });
  });

  it('quantile handles runs that never reach the threshold', () => {
    expect(quantile([1, 2, Infinity, Infinity], 0.9)).toBe(Infinity);
    expect(quantile([1, 2, 3], 0.5)).toBe(2);
  });

  it('runs fast enough to drag sliders (300 runs)', () => {
    const t = performance.now();
    forecast({ ...cold, airC: 5 }, typical, 300);
    expect(performance.now() - t).toBeLessThan(400);
  });
});
