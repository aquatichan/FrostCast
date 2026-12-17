import { describe, expect, it } from 'vitest';
import { ACGIH_ROWS, acgihCell, planShift, shiftSegments, BREAK_MIN } from '../src/model/shift';
import type { Conditions } from '../src/model/params';

const F2C = (f: number) => ((f - 32) * 5) / 9;
const worker = (f: number, mph: number): Conditions => ({ airC: F2C(f), windMs: mph * 0.44704, wet: false, gloves: 'mittens', boots: 'winter', headwear: 'hatMask', activity: 'active' });
const me = { perfusionMult: 1, riskFactors: [] };

describe('ACGIH table lookup', () => {
  it('reads cells as transcribed', () => {
    expect(acgihCell(-17, 10).cell).toEqual({ work: 75, breaks: 2 });
    expect(acgihCell(-32, 0).cell).toEqual({ work: 55, breaks: 3 });
    expect(acgihCell(-27, 20).cell).toBe('stop');
    expect(acgihCell(20, 20).cell).toBe('none');
  });
  it('falls to the colder row in the table gap (−6 to −9 °F) and caps wind at 20 mph', () => {
    expect(acgihCell(-7, 5).row).toBe(ACGIH_ROWS.findIndex((r) => r.label.startsWith('−10')));
    expect(acgihCell(-17, 35).col).toBe(4);
  });
});

describe('shift planner', () => {
  it('alternates work and 10-minute warm-ups', () => {
    const s = shiftSegments(worker(-17, 0), 30);
    expect(s[0].fromMin).toBe(0);
    expect(s[1].fromMin).toBe(30);
    expect(s[2].fromMin).toBe(30 + BREAK_MIN);
  });
  it('colder and windier never allow longer work periods', () => {
    const a = planShift(worker(-17, 0), me).workMin;
    expect(planShift(worker(-32, 0), me).workMin).toBeLessThanOrEqual(a);
    expect(planShift(worker(-17, 15), me).workMin).toBeLessThanOrEqual(a);
  });
  it('the cautious plan (9 in 10) is never longer than the typical one', () => {
    expect(planShift(worker(-22, 5), me, 'injury', 0.9).workMin).toBeLessThanOrEqual(planShift(worker(-22, 5), me, 'injury', 0.5).workMin);
  });
  it('needing nimble hands never allows longer work than avoiding frostbite', () => {
    expect(planShift(worker(-12, 5), me, 'dexterity').workMin).toBeLessThanOrEqual(planShift(worker(-12, 5), me, 'injury').workMin);
  });
  // Recorded finding, not a fit: in still air the coldest ACGIH rows are reproduced within one step.
  it('matches ACGIH in still air at −30 to −34 °F and −35 to −39 °F (55 and 40 min)', () => {
    expect(planShift(worker(-32, 0), me, 'injury', 0.5, 32).workMin).toBe(55);
    expect(planShift(worker(-37, 0), me, 'injury', 0.5, 32).workMin).toBe(40);
  });
});
