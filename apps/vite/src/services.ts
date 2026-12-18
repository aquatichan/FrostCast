// Weather, voice, share and unit helpers. None of these are on the warning path's critical
// route: warnings come from the model, which runs in the page with no network.

export interface WeatherReading {
  airC: number;
  windMs: number;
  precipitating: boolean;
  lat: number;
  lon: number;
  fetchedAt: number;
  place?: string;
  timeZone?: string;
  /** Next 48 hours, one entry per hour (epoch ms at the start of each hour). */
  hourly?: { t: number[]; airC: number[]; windMs: number[]; precipMm: number[] };
}

const WEATHER_KEY = 'frostcast.weather';
export const FORECAST_HOURS = 48;
const HOUR_MS = 3600_000;

export function cachedWeather(): WeatherReading | null {
  try { return JSON.parse(localStorage.getItem(WEATHER_KEY) ?? 'null'); } catch { return null; }
}

export function getPosition(timeoutMs = 8000): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) return reject(new Error('this device has no location'));
    navigator.geolocation.getCurrentPosition(resolve, (err) => reject(new Error(
      err.code === 1 ? 'location permission is off for this site'
        : err.code === 3 ? 'finding your location took too long'
          : "couldn't find your location",
    )), { timeout: timeoutMs, maximumAge: 10 * 60_000 });
  });
}

/** Open-Meteo: free, no key. Wind requested in m/s at 10 m, which is what our model expects. */
export async function fetchWeather(lat: number, lon: number, place?: string): Promise<WeatherReading> {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}` +
    '&current=temperature_2m,wind_speed_10m,precipitation&wind_speed_unit=ms' +
    `&hourly=temperature_2m,wind_speed_10m,precipitation&forecast_hours=${FORECAST_HOURS}&timeformat=unixtime&timezone=auto`;
  let res: Response;
  try { res = await fetch(url, { signal: AbortSignal.timeout(8000) }); }
  catch (e) { throw new Error((e as Error).name === 'TimeoutError' ? 'the weather service took too long' : "couldn't reach the weather service"); }
  if (!res.ok) throw new Error(`the weather service returned ${res.status}`);
  const j = await res.json();
  if (typeof j?.current?.temperature_2m !== 'number' || typeof j?.current?.wind_speed_10m !== 'number') throw new Error('the weather service sent an unexpected reply');
  const w: WeatherReading = {
    airC: j.current.temperature_2m,
    windMs: j.current.wind_speed_10m,
    precipitating: (j.current.precipitation ?? 0) > 0,
    lat, lon, fetchedAt: Date.now(), place, timeZone: j.timezone,
  };
  const h = j.hourly;
  if (Array.isArray(h?.time) && Array.isArray(h.temperature_2m) && Array.isArray(h.wind_speed_10m)) {
    // Epoch seconds keep repeated local hours distinct when clocks change.
    w.hourly = {
      t: h.time.slice(0, FORECAST_HOURS).map((s: number) => s * 1000),
      airC: h.temperature_2m.slice(0, FORECAST_HOURS),
      windMs: h.wind_speed_10m.slice(0, FORECAST_HOURS),
      precipMm: h.precipitation?.slice(0, FORECAST_HOURS) ?? [],
    };
  }
  localStorage.setItem(WEATHER_KEY, JSON.stringify(w));
  return w;
}

export interface Place { name: string; lat: number; lon: number }

/** Open-Meteo geocoding: free, no key. Returns up to 5 matching places. */
export async function searchPlaces(q: string): Promise<Place[]> {
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q.trim())}&count=5&language=en&format=json`;
  const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error(`place search returned ${res.status}`);
  const j = (await res.json()) as { results?: { name: string; latitude: number; longitude: number; admin1?: string; country?: string }[] };
  return (j.results ?? []).map((r) => ({
    name: [r.name, r.admin1, r.country].filter((x, i, a) => x && a.indexOf(x) === i).join(', '),
    lat: r.latitude, lon: r.longitude,
  }));
}

// ---------- Units ----------
export type UnitSystem = 'metric' | 'us';
export const toF = (c: number) => (c * 9) / 5 + 32;
export const fromF = (f: number) => ((f - 32) * 5) / 9;
export const toMph = (ms: number) => ms * 2.23694;
export const fromMph = (mph: number) => mph / 2.23694;
export const toKmh = (ms: number) => ms * 3.6;
export const fmtTemp = (c: number, u: UnitSystem) => (u === 'us' ? Math.round(toF(c)) : Math.round(c));
export const fmtWind = (ms: number, u: UnitSystem) => (u === 'us' ? Math.round(toMph(ms)) : Math.round(toKmh(ms)));
export const tempUnit = (u: UnitSystem) => (u === 'us' ? '°F' : '°C');
export const windUnit = (u: UnitSystem) => (u === 'us' ? 'mph' : 'km/h');

// ---------- Voice ----------
export function voiceAvailable() {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

let preferredVoice: SpeechSynthesisVoice | null = null;
function pickVoice() {
  if (!voiceAvailable()) return null;
  const voices = speechSynthesis.getVoices();
  // Prefer an on-device English voice so speech keeps working offline.
  preferredVoice = voices.find((v) => v.lang.startsWith('en') && v.localService) ?? voices.find((v) => v.lang.startsWith('en')) ?? null;
  return preferredVoice;
}
if (voiceAvailable()) speechSynthesis.onvoiceschanged = pickVoice;

export function speak(text: string) {
  if (!voiceAvailable()) return false;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  const v = preferredVoice ?? pickVoice();
  if (v) u.voice = v;
  u.rate = 0.98;
  speechSynthesis.speak(u);
  return true;
}

// ---------- Warnings: vibration and notifications ----------
export const canVibrate = () => typeof navigator !== 'undefined' && 'vibrate' in navigator;
export const canNotify = () => typeof window !== 'undefined' && 'Notification' in window;

/** Ask for notification permission. Returns whether notifications can now be shown. */
export async function enableNotifications(): Promise<boolean> {
  if (!canNotify()) return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  return (await Notification.requestPermission()) === 'granted';
}

/** Show a system notification. Goes through the service worker, which Android requires. */
export async function notify(body: string, urgent: boolean) {
  if (!canNotify() || Notification.permission !== 'granted') return false;
  const opts: NotificationOptions & { vibrate?: number[]; renotify?: boolean } = {
    body, tag: 'frostcast-warning', renotify: true, icon: '/icon-192.png', badge: '/icon-192.png',
    requireInteraction: urgent, vibrate: urgent ? [300, 120, 300, 120, 300] : [250, 100, 250],
  };
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) { await reg.showNotification('FrostCast', opts); return true; }
    new Notification('FrostCast', opts);
    return true;
  } catch { return false; }
}

/** One warning, delivered every way the person has switched on. */
export function alertUser(text: string, o: { voice: boolean; vibrate: boolean; notify: boolean; urgent?: boolean }) {
  if (o.voice) speak(text);
  if (o.vibrate && canVibrate()) navigator.vibrate(o.urgent ? [300, 120, 300, 120, 300] : [250, 100, 250]);
  // When the page is visible, voice and the on-screen toast already carry it.
  if (o.notify && (document.hidden || !o.voice)) void notify(text, !!o.urgent);
}

// ---------- Hourly weather ----------
/** Hours from the current hour onward, up to n, from the cached reading. */
export function upcomingHours(w: WeatherReading | null, n = FORECAST_HOURS, now = Date.now()) {
  if (!w?.hourly) return null;
  const { t, airC, windMs, precipMm } = w.hourly;
  const out = [];
  for (let i = 0; i < t.length && out.length < Math.min(n, FORECAST_HOURS); i++) {
    if (!Number.isFinite(t[i]) || t[i] + HOUR_MS <= now || t[i] >= now + FORECAST_HOURS * HOUR_MS) continue;
    if (!Number.isFinite(airC[i]) || !Number.isFinite(windMs[i])) continue;
    out.push({ t: t[i], airC: airC[i], windMs: windMs[i], precipMm: precipMm?.[i] ?? 0 });
  }
  return out.length ? out : null;
}

// ---------- Share ----------
export async function withLocation(text: string, include: boolean) {
  if (!include) return text;
  try {
    const p = await getPosition(5000);
    return `${text}\nMy location: https://maps.google.com/?q=${p.coords.latitude.toFixed(5)},${p.coords.longitude.toFixed(5)}`;
  } catch { return `${text}\n(Location unavailable)`; }
}

export async function shareForecast(text: string, includeLocation: boolean): Promise<'shared' | 'copied' | 'cancelled'> {
  const body = await withLocation(text, includeLocation);
  if (navigator.share) {
    try { await navigator.share({ title: 'My FrostCast forecast', text: body }); return 'shared'; }
    catch (e) { if ((e as Error).name === 'AbortError') return 'cancelled'; }
  }
  if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
  await navigator.clipboard.writeText(body);
  return 'copied';
}
