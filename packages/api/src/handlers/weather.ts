import { bodyWindFrom10m } from "@frostcast/engine";
import { errorResponse, HttpError, json, wrap } from "../http";

export interface WeatherDeps {
  fetchImpl?: typeof fetch;
  cacheMs?: number;
  now?: () => number;
}

export interface WeatherResponse {
  tempC: number;
  wind10mMs: number;
  /** Wind scaled to body height. The 10 m to body factor is an assumption, see windchill.ts. */
  windBodyMs: number;
  precipitationMm: number | null;
  observedAt: string;
  fetchedAt: string;
  source: "open-meteo";
  /** Coordinates are rounded before use and are never stored. */
  approxLat: number;
  approxLon: number;
}

const round2 = (x: number) => Math.round(x * 100) / 100;

export function createWeatherHandler(deps: WeatherDeps = {}) {
  const f = deps.fetchImpl ?? fetch;
  const cacheMs = deps.cacheMs ?? 10 * 60_000;
  const now = deps.now ?? Date.now;
  const cache = new Map<string, { at: number; value: WeatherResponse }>();

  return wrap(async (req) => {
    if (req.method !== "GET") throw new HttpError(405, "Use GET.");
    const url = new URL(req.url);
    const rawLat = url.searchParams.get("lat");
    const rawLon = url.searchParams.get("lon");
    // Number(null) and Number("") are 0, which would silently query 0,0, so check presence first.
    if (!rawLat?.trim() || !rawLon?.trim()) throw new HttpError(400, "lat and lon are required and must be valid.");
    const lat = Number(rawLat);
    const lon = Number(rawLon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) throw new HttpError(400, "lat and lon are required and must be valid.");

    // Round to about 1 km before anything leaves this server.
    const rl = round2(lat);
    const ro = round2(lon);
    const key = `${rl},${ro}`;
    const hit = cache.get(key);
    if (hit && now() - hit.at < cacheMs) return json(hit.value, 200, { "cache-control": "private, max-age=300" });

    const upstream = `https://api.open-meteo.com/v1/forecast?latitude=${rl}&longitude=${ro}&current=temperature_2m,wind_speed_10m,precipitation&wind_speed_unit=ms&timezone=UTC`;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    try {
      const res = await f(upstream, { signal: ctrl.signal });
      if (!res.ok) return errorResponse(502, "Weather service unavailable.");
      const data = (await res.json()) as { current?: { time?: string; temperature_2m?: number; wind_speed_10m?: number; precipitation?: number } };
      const c = data.current;
      if (!c || typeof c.temperature_2m !== "number" || typeof c.wind_speed_10m !== "number") return errorResponse(502, "Weather service returned unexpected data.");
      const value: WeatherResponse = {
        tempC: c.temperature_2m,
        wind10mMs: c.wind_speed_10m,
        windBodyMs: Math.round(bodyWindFrom10m(c.wind_speed_10m) * 10) / 10,
        precipitationMm: typeof c.precipitation === "number" ? c.precipitation : null,
        observedAt: c.time ?? new Date(now()).toISOString(),
        fetchedAt: new Date(now()).toISOString(),
        source: "open-meteo",
        approxLat: rl,
        approxLon: ro,
      };
      cache.set(key, { at: now(), value });
      return json(value, 200, { "cache-control": "private, max-age=300" });
    } catch {
      return errorResponse(502, "Weather service unavailable.");
    } finally {
      clearTimeout(timer);
    }
  });
}
