/** NWS wind chill index (2001) and unit helpers. Used as a sanity reference, not as the forecast. */

export const cToF = (c: number) => (c * 9) / 5 + 32;
export const fToC = (f: number) => ((f - 32) * 5) / 9;
export const msToMph = (ms: number) => ms * 2.236936;
export const mphToMs = (mph: number) => mph / 2.236936;

/**
 * Wind chill in deg F from air temp (deg F) and wind (mph). Defined by NWS for T <= 50 F and V >= 3 mph.
 * Wind is the speed at about 5 ft (face height), per the NWS brochure.
 */
export function nwsWindChillF(tempF: number, windMph: number): number {
  if (windMph < 3 || tempF > 50) return tempF;
  const v16 = Math.pow(windMph, 0.16);
  return 35.74 + 0.6215 * tempF - 35.75 * v16 + 0.4275 * tempF * v16;
}

/**
 * ASSUMPTION (verify before relying on it): forecast services report wind at 10 m; the NWS converts
 * to face height. We scale 10 m wind by this factor to get wind at the body.
 */
export const WIND_10M_TO_BODY = 0.67;

export function bodyWindFrom10m(wind10mMs: number): number {
  return Math.max(0, wind10mMs * WIND_10M_TO_BODY);
}
