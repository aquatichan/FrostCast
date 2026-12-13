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
}

const WEATHER_KEY = 'frostcast.weather';

export function cachedWeather(): WeatherReading | null {
  try { return JSON.parse(localStorage.getItem(WEATHER_KEY) ?? 'null'); } catch { return null; }
}

export function getPosition(timeoutMs = 8000): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) return reject(new Error('No location on this device'));
    navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: timeoutMs, maximumAge: 10 * 60_000 });
  });
}

/** Open-Meteo: free, no key. Wind requested in m/s at 10 m, which is what our model expects. */
export async function fetchWeather(lat: number, lon: number): Promise<WeatherReading> {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}` +
    '&current=temperature_2m,wind_speed_10m,precipitation&wind_speed_unit=ms';
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Weather service returned ${res.status}`);
  const j = await res.json();
  const w: WeatherReading = {
    airC: j.current.temperature_2m,
    windMs: j.current.wind_speed_10m,
    precipitating: (j.current.precipitation ?? 0) > 0,
    lat, lon, fetchedAt: Date.now(),
  };
  localStorage.setItem(WEATHER_KEY, JSON.stringify(w));
  return w;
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

// ---------- Share ----------
export async function shareForecast(text: string, withLocation: boolean): Promise<'shared' | 'copied' | 'cancelled'> {
  let body = text;
  if (withLocation) {
    try {
      const p = await getPosition(5000);
      body += `\nMy location: https://maps.google.com/?q=${p.coords.latitude.toFixed(5)},${p.coords.longitude.toFixed(5)}`;
    } catch { body += '\n(Location unavailable)'; }
  }
  if (navigator.share) {
    try { await navigator.share({ title: 'My FrostCast forecast', text: body }); return 'shared'; }
    catch (e) { if ((e as Error).name === 'AbortError') return 'cancelled'; }
  }
  await navigator.clipboard?.writeText(body);
  return 'copied';
}
