// Number formatting. Typographic minus (U+2212), thin space before units, explicit precision.
import { toF, toKmh, toMph, type UnitSystem } from './services';

export const MINUS = '−';
export const THIN = ' ';

/** Fixed decimals with a true minus sign. NaN → "–". */
export function num(x: number | null | undefined, d = 1): string {
  if (x == null || Number.isNaN(x)) return '–';
  if (!isFinite(x)) return x > 0 ? '∞' : `${MINUS}∞`;
  const s = x.toFixed(d);
  return s.startsWith('-') ? (Number(s) === 0 ? s.slice(1) : MINUS + s.slice(1)) : s;
}

/** Minutes. Infinity = beyond the 240-min horizon. */
export function mins(x: number, d = 1): string {
  if (!isFinite(x)) return '>240';
  return num(x, d);
}

export const pct = (x: number, d = 1) => `${num(x * 100, d)}${THIN}%`;

export function temp(c: number, u: UnitSystem, d = 1): string {
  return `${num(u === 'us' ? toF(c) : c, d)}${THIN}${u === 'us' ? '°F' : '°C'}`;
}
/** A temperature difference (no 32 °F offset). */
export function tempDelta(dc: number, u: UnitSystem, d = 1): string {
  return `${num(u === 'us' ? dc * 1.8 : dc, d)}${THIN}${u === 'us' ? '°F' : '°C'}`;
}
export function wind(ms: number, u: UnitSystem, d = 1): string {
  return u === 'us' ? `${num(toMph(ms), d)}${THIN}mph` : `${num(toKmh(ms), d)}${THIN}km/h`;
}
export const unit = (v: string, u: string) => `${v}${THIN}${u}`;
