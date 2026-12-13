import { describe, expect, it } from 'vitest';
import { expectedDrop, fitMultiplier, impliedFingerC, updateFromCheck } from '../src/model/estimator';
import { handSkinAt } from '../src/model/forecast';
import type { Conditions } from '../src/model/params';

const c: Conditions = { airC: -8, windMs: 5, wet: false, gloves: 'insulated', boots: 'insulated', headwear: 'hat', activity: 'rest' };

describe('estimator', () => {
  it('mapping is monotone and invertible', () => {
    expect(expectedDrop(30)).toBe(0);
    expect(expectedDrop(15)).toBeGreaterThan(expectedDrop(20));
    expect(impliedFingerC(expectedDrop(16))).toBeCloseTo(16, 5);
    expect(impliedFingerC(0.02)).toBeNull();
  });

  it('fitMultiplier reproduces a target temperature', () => {
    const m = fitMultiplier(c, 20, 17);
    expect(handSkinAt(c, m, 20)).toBeCloseTo(17, 1);
  });

  it('a bigger-than-expected drop lowers the multiplier (forecast moves earlier)', () => {
    const u = updateFromCheck(c, 1, 15, 0.45);
    expect(u.verdict).toBe('faster');
    expect(u.after).toBeLessThan(1);
  });

  it('a smaller-than-expected drop raises it', () => {
    const exp = expectedDrop(handSkinAt(c, 1, 25));
    const u = updateFromCheck(c, 1, 25, Math.max(0, exp - 0.2));
    expect(u.verdict).toBe('slower');
    expect(u.after).toBeGreaterThan(1);
  });

  it('a drop within noise leaves it alone', () => {
    const exp = expectedDrop(handSkinAt(c, 1, 15));
    expect(updateFromCheck(c, 1, 15, exp + 0.03).after).toBe(1);
  });
});
