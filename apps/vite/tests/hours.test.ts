import { afterEach, describe, expect, it, vi } from 'vitest';
import { cachedWeather, fetchWeather, upcomingHours, type WeatherReading } from '../src/services';
import { planDays } from '../src/ui/planDays';

const start = Date.parse('2026-12-19T04:00Z'); // Friday 10 pm in Chicago
const hour = 3600_000;
function reading(n: number, first = start): WeatherReading {
  const t = Array.from({ length: n }, (_, i) => first + hour * i);
  return {
    lat: 41.88, lon: -87.63, fetchedAt: first, airC: -16, windMs: 7, precipitating: false,
    timeZone: 'America/Chicago',
    hourly: { t, airC: t.map(() => -16), windMs: t.map(() => 7), precipMm: t.map(() => 0) },
  };
}

describe('night-before planning', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('requests a rolling 48 hours and caches epoch milliseconds and the place time zone', async () => {
    const hourly = reading(50).hourly!;
    const fetch = vi.fn().mockResolvedValue(Response.json({
      current: { temperature_2m: -16, wind_speed_10m: 7 },
      timezone: 'America/Chicago', utc_offset_seconds: -21600,
      hourly: { time: hourly.t.map(t => t / 1000), temperature_2m: hourly.airC, wind_speed_10m: hourly.windMs, precipitation: hourly.precipMm },
    }));
    const storage = new Map();
    vi.stubGlobal('fetch', fetch);
    vi.stubGlobal('localStorage', { getItem: storage.get.bind(storage), setItem: storage.set.bind(storage) });
    await fetchWeather(41.88, -87.63, 'Chicago');
    const query = new URL(fetch.mock.calls[0][0]).searchParams;
    expect(query.get('forecast_hours')).toBe('48');
    expect(query.has('forecast_days')).toBe(false);
    expect(query.get('timeformat')).toBe('unixtime');
    expect(cachedWeather()?.timeZone).toBe('America/Chicago');
    expect(cachedWeather()?.hourly?.t).toEqual(hourly.t.slice(0, 48));
  });

  it('keeps the current partial hour, discards expired hours and never goes past 48', () => {
    const w = reading(60);
    expect(upcomingHours(w, 99, start + 5 * hour + 60_000)).toHaveLength(48);
    expect(upcomingHours(w, 12, start + hour)?.[0].t).toBe(start + hour);
    expect(upcomingHours(w, 48, start + 60 * hour)).toBeNull();
    expect(upcomingHours(null)).toBeNull();
  });

  it('never fills gaps or invents a full day from a short cache', () => {
    const w = reading(4);
    w.hourly!.airC[0] = NaN;
    w.hourly!.windMs[2] = NaN;
    w.hourly!.t[3] += 48 * hour;
    const hours = upcomingHours(w, 48, start)!;
    expect(hours.map(h => h.t)).toEqual([start + hour]);
  });

  it('groups the 48 hours by the city clock, including the far end of the following evening', () => {
    const w = reading(48);
    const hours = upcomingHours(w, 48, start)!;
    const days = planDays(hours, start, w.timeZone);
    expect(days.map(d => [d.label, d.indices.length])).toEqual([['Today', 2], ['Tomorrow', 24], ['Sunday', 22]]);
    expect(days[1].date).toBe('Dec 19');
    expect(days[2].indices.at(-1)).toBe(47);
    expect(planDays(hours, start, 'UTC')[0].indices).toHaveLength(20);
  });

  it('keeps both repeated hours when clocks turn back', () => {
    const first = Date.parse('2026-11-01T03:00Z');
    const w = reading(48, first);
    const days = planDays(upcomingHours(w, 48, first)!, first, w.timeZone);
    expect(days.map(d => d.indices.length)).toEqual([2, 25, 21]);
    expect(days[1].label).toBe('Tomorrow');
  });
});
