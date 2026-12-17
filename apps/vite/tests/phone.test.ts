import { describe, expect, it } from 'vitest';
import { phoneCare } from '../src/model/phone';

describe('phoneCare', () => {
  it('gets stricter as it gets colder', () => {
    const order = ['fine', 'drains', 'shutoff', 'likely'];
    const levels = [10, 0, -10, -25].map((t) => order.indexOf(phoneCare(t).risk));
    expect(levels).toEqual([0, 1, 2, 3]);
  });
  it('always gives at least one tip', () => {
    for (const t of [20, 0, -10, -40]) expect(phoneCare(t).tips.length).toBeGreaterThan(0);
  });
});
