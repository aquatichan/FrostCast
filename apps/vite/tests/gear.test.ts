import { describe, expect, it } from 'vitest';
import { INITIAL } from '../src/store';
import { gearItems } from '../src/ui/GearChecklist';

describe('packing list', () => {
  it('starts empty with a unique entry for each item', () => {
    const items = gearItems(INITIAL.conditions, {});
    expect(new Set(items.map(i => i.id)).size).toBe(items.length);
    expect(items.every(i => !i.checked)).toBe(true);
  });

  it('restores checks for the same gear only, leaving the forecast untouched', () => {
    const c = { ...INITIAL.conditions, gloves: 'mittens' as const };
    const packed = JSON.parse(JSON.stringify({ gloves: 'liner', boots: c.boots, phone: 'phone' }));
    const items = gearItems(Object.freeze(c), packed);
    expect(items.find(i => i.id === 'gloves')).toMatchObject({ label: 'Mittens', checked: false });
    expect(items.filter(i => i.checked).map(i => i.id)).toEqual(['boots', 'phone']);
  });

  it('suggests gear to bring even if the forecast assumes bare skin', () => {
    const items = gearItems({ ...INITIAL.conditions, gloves: 'none', headwear: 'none' }, {});
    expect(items.map(i => i.label)).toEqual(expect.arrayContaining(['Gloves or mittens', 'Warm hat']));
  });
});
