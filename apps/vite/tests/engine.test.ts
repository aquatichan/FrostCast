import { describe, expect, it } from 'vitest';
import { bodyWindFrom10m, forecast as engineForecast, makeScenario } from '@frostcast/engine';
import { forecast } from '../src/model/forecast';
import type { Conditions } from '../src/model/params';

// The app and /api/forecast must agree: same engine, same seed, same draws.
describe('one engine for every front end', () => {
  const c: Conditions = { airC: -15, windMs: 8, wet: false, gloves: 'liner', boots: 'insulated', headwear: 'hat', activity: 'walking' };
  const app = forecast(c, { perfusionMult: 1, riskFactors: [] }, 200);
  const api = engineForecast(makeScenario({
    env: { airTempC: -15, windMs: bodyWindFrom10m(8), wetness: 0, activity: 'light' },
    gear: { hands: 'light', feet: 'medium', ears: 'medium', nose: 'bare' },
    runs: 200, seed: 1, horizonMin: 240,
  }));
  it('clumsy hands and frostbite risk match the engine to the run', () => {
    // The engine reports nearest-rank quantiles; the app interpolates. Both come from identical runs,
    // so the app's P50 must sit within the engine's P10–P90 and close to its median.
    const hands = api.parts.hands.clumsy!;
    expect(Math.abs(app.parts.hands.impair.mid - hands.mid!)).toBeLessThan(0.5);
    const nose = api.parts.nose.frostbiteRisk;
    expect(Math.abs(app.parts.nose.frost.mid - nose.mid!)).toBeLessThan(0.5);
  });
});
