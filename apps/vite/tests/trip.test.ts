import { describe, expect, it } from 'vitest';
import { tripCheck } from '../src/model/trip';
import type { Conditions } from '../src/model/params';

const personal = { perfusionMult: 1, riskFactors: [] };
const cold: Conditions = { airC: -20, windMs: 6, wet: false, gloves: 'liner', boots: 'insulated', headwear: 'hat', activity: 'walking' };

describe('tripCheck', () => {
  it('says go for a short trip on a mild day', () => {
    expect(tripCheck({ ...cold, airC: 5, windMs: 1, gloves: 'mittens' }, personal, 10).level).toBe('go');
  });
  it('says stop for a long trip in deep cold with thin gear', () => {
    expect(tripCheck({ ...cold, airC: -30, windMs: 10, headwear: 'none' }, personal, 120).level).toBe('stop');
  });
  it('every fix it offers buys time', () => {
    const r = tripCheck(cold, personal, 60);
    for (const f of r.fixes) expect(f.okMin).toBeGreaterThan(Math.min(r.frostMin, r.clumsyMin));
  });
});
