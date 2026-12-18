import { GEAR_PHRASE, type Conditions } from '../model/params';
import { usePersistent } from '../store';
import { PartArt } from './LowPolyIcons';
import { PART_COLOR } from './StatsScreen';

type Packed = Partial<Record<'gloves' | 'headwear' | 'boots' | 'layers' | 'spares' | 'phone', string>>;

const title = (text: string) => text[0].toUpperCase() + text.slice(1);

/** Remember the specific gear packed, so switching from liners to mittens
 * doesn't count the mittens as packed. Checks never change the forecast. */
export function gearItems(c: Conditions, packed: Packed) {
  const item = (id: keyof Packed, label: string, value: string = id) =>
    ({ id, label, value, checked: packed[id] === value });
  return [
    item('gloves', c.gloves === 'none' ? 'Gloves or mittens' : title(GEAR_PHRASE.gloves[c.gloves]), c.gloves),
    item('headwear', c.headwear === 'none' ? 'Warm hat' : title(GEAR_PHRASE.headwear[c.headwear]), c.headwear),
    item('boots', title(GEAR_PHRASE.boots[c.boots]), c.boots),
    item('layers', 'Warm layers and coat'),
    item('spares', 'Spare dry socks and gloves'),
    item('phone', 'Charged phone'),
  ];
}

export function GearChecklist({ conditions }: { conditions: Conditions }) {
  const [packed, setPacked] = usePersistent<Packed>('packed', {});
  const items = gearItems(conditions, packed);
  const count = items.filter((item) => item.checked).length;
  return (
    <details className="gear-list">
      <summary>
        <PartArt part="hands" color={PART_COLOR.hands} size={28} />
        Gear checklist
        <span className="trip-sub" aria-live="polite">{count} of {items.length} packed</span>
      </summary>
      <div className="gear-items">
        {items.map(({ id, label, value, checked }) => (
          <label key={id}>
            <input type="checkbox" checked={checked}
              onChange={() => setPacked({ ...packed, [id]: checked ? undefined : value })} />
            {label}
          </label>
        ))}
      </div>
      <div className="gear-footer">
        <span className="trip-sub">Saved on this device. Change what you’re wearing in Conditions.</span>
        <button type="button" className="btn ghost small" disabled={!count} onClick={() => setPacked({})}>Clear checks</button>
      </div>
    </details>
  );
}
