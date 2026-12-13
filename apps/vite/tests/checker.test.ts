import { describe, expect, it } from 'vitest';
import { checkAdvice } from '../src/advice/checker';
import { selfTestFixtures } from '../src/advice/fixtures';
import { deviceAdvice, allowedNumbers, type AdviceContext } from '../src/advice/client';
import { forecast, remaining } from '../src/model/forecast';
import { PARTS } from '../src/model/params';

describe('advice checker', () => {
  const n = 18;
  for (const f of selfTestFixtures(n)) {
    it(`${f.expect}s: ${f.why}`, () => {
      expect(checkAdvice(f.raw, [n]).ok).toBe(f.expect === 'accept');
    });
  }

  it('device advice always passes the checker', () => {
    for (const airC of [5, -5, -15, -25, -35]) {
      for (const wet of [false, true]) {
        const conditions = { airC, windMs: 8, wet, gloves: 'liner', boots: 'insulated', headwear: 'none', activity: 'rest' } as const;
        const fc = forecast(conditions, { perfusionMult: 1, riskFactors: [] }, 80);
        const ctx: AdviceContext = {
          conditions, elapsedMin: 0, shown: { air: airC, wind: 29, tempUnit: '°C', windUnit: 'km/h' },
          bands: Object.fromEntries(PARTS.map((p) => [p, { impair: remaining(fc.parts[p].impair, 0), frost: remaining(fc.parts[p].frost, 0) }])) as AdviceContext['bands'],
        };
        const d = deviceAdvice(ctx);
        const r = checkAdvice(JSON.stringify({ advice_id: d.id, reason: d.reason }), allowedNumbers(ctx));
        expect(r.reasons).toEqual([]);
      }
    }
  });
});
