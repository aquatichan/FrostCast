import type { TripCheck, TripLevel } from '../model/trip';

const verdicts: Record<TripLevel, string> = {
  go: 'Good to go',
  careful: 'Go, with one change',
  stop: 'Change before you go',
};

const underway: Record<TripLevel, string> = {
  go: 'On track',
  careful: 'Hands may get clumsy before I get back',
  stop: 'Frostbite risk before I get back',
};

/** The card and the friend's message use the same deadline. The forecast
 * already accounts for time outside, but the planned duration doesn't. */
export function tripReturn(r: TripCheck, plan: number, elapsed: number, now: number, outside: boolean) {
  const limit = r.level === 'stop' ? r.frostMin : Math.min(r.frostMin, r.clumsyMin);
  const left = Math.max(0, Math.min(plan - elapsed, limit));
  const backBy = new Date(now + left * 60_000);
  const verdict = outside ? (left > 0 ? underway[r.level] : 'Head inside now') : verdicts[r.level];
  const time: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit' };
  const clock = left > 0 ? backBy.toLocaleTimeString([], time) : 'now';
  const when = backBy.toLocaleString([], { ...time, weekday: 'short', timeZoneName: 'short' });
  const deadline = left > 0 ? `I should be back by ${when}.` : 'I should be inside now.';
  const message = `FrostCast · ${plan} min outside. ${verdict}. ${deadline} Can you check in with me?`;
  return { limit, left, verdict, clock, message };
}
