import type { HourWx } from '../model/plan';

interface PlanDay {
  key: number;
  label: string;
  date: string;
  indices: number[];
}

/** Keep the worker's hour indices. Dates belong to the forecast place.
 * Older caches have epoch times but no zone, so they use the device clock. */
export function planDays(hours: HourWx[], now: number, timeZone?: string) {
  const date = new Intl.DateTimeFormat('en-US', { timeZone, month: 'short', day: 'numeric' });
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'long' });
  const calendar = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: 'numeric', day: 'numeric' });
  const dayNumber = (t: number) => {
    const parts = Object.fromEntries(calendar.formatToParts(t).map(p => [p.type, Number(p.value)]));
    return Date.UTC(parts.year, parts.month - 1, parts.day) / 86400_000;
  };
  const today = dayNumber(now);
  const days: PlanDay[] = [];
  hours.forEach(({ t }, i) => {
    const key = dayNumber(t);
    if (days.at(-1)?.key !== key) {
      const label = key === today ? 'Today' : key === today + 1 ? 'Tomorrow' : weekday.format(t);
      days.push({ key, label, date: date.format(t), indices: [] });
    }
    days[days.length - 1].indices.push(i);
  });
  return days;
}
