import { afterEach, describe, expect, it, vi } from 'vitest';
import { shareForecast } from '../src/services';
import { tripReturn } from '../src/ui/tripShare';
import type { TripCheck } from '../src/model/trip';

const now = new Date(2026, 11, 18, 23, 55).getTime();
const go: TripCheck = { level: 'go', frostMin: Infinity, clumsyMin: Infinity, limitPart: 'nose', fixes: [] };

describe('friend check-in', () => {
  it('includes the displayed verdict and return time across midnight', () => {
    const trip = tripReturn(go, 30, 0, now, false);
    expect(trip.left).toBe(30);
    expect(trip.message).toContain('Good to go');
    expect(trip.message).toContain(trip.clock);
    expect(trip.message).toContain(new Date(now + 30 * 60_000).toLocaleDateString([], { weekday: 'short' }));
  });
  it('caps the plan at the limit from the current verdict', () => {
    const stop = tripReturn({ ...go, level: 'stop', frostMin: 7.5, clumsyMin: 2 }, 30, 0, now, false);
    expect(stop.left).toBe(7.5);
    expect(stop.message).toContain('Change before you go');
    const careful = tripReturn({ ...go, level: 'careful', clumsyMin: 4 }, 30, 0, now, false);
    expect(careful.left).toBe(4);
    expect(careful.message).toContain('Go, with one change');
  });
  it('does not restart the timer or subtract outdoor time twice', () => {
    expect(tripReturn(go, 30, 13, now, true).left).toBe(17);
    expect(tripReturn({ ...go, level: 'stop', frostMin: 6 }, 30, 13, now, true).left).toBe(6);
    const overdue = tripReturn(go, 30, 31, now, true);
    expect(overdue.left).toBe(0);
    expect(overdue.message).toContain('Head inside now');
    expect(overdue.message).not.toContain('Good to go');
  });
});

describe('text sharing', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('uses the native sheet without requesting location', async () => {
    const share = vi.fn(), getCurrentPosition = vi.fn();
    vi.stubGlobal('navigator', { share, geolocation: { getCurrentPosition } });
    expect(await shareForecast('check-in', false)).toBe('shared');
    expect(share).toHaveBeenCalledWith(expect.objectContaining({ text: 'check-in' }));
    expect(getCurrentPosition).not.toHaveBeenCalled();
  });
  it('leaves the clipboard alone on cancellation', async () => {
    const writeText = vi.fn();
    vi.stubGlobal('navigator', { share: vi.fn().mockRejectedValue({ name: 'AbortError' }), clipboard: { writeText } });
    expect(await shareForecast('check-in', false)).toBe('cancelled');
    expect(writeText).not.toHaveBeenCalled();
  });
  it('copies on unsupported devices and never claims a failed copy worked', async () => {
    const writeText = vi.fn();
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    expect(await shareForecast('check-in', false)).toBe('copied');
    expect(writeText).toHaveBeenCalledWith('check-in');
    vi.stubGlobal('navigator', {});
    await expect(shareForecast('check-in', false)).rejects.toThrow();
  });
});
