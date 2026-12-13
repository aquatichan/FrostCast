import { describe, expect, it } from 'vitest';
import { scoreDrop, scoreSession, type TapSession } from '../src/tap/scoring';

function session(n: number, hitRate: number, durationMs = 20_000, contact: number | null = null, glovesOn = false): TapSession {
  const targets = Array.from({ length: n }, (_, i) => ({ id: i, x: 0.5, y: 0.5, r: 28, shownAt: i * 500 }));
  const taps = Array.from({ length: n }, (_, i) => ({ t: i * 500 + 300, x: 0.5, y: 0.5, hit: i < n * hitRate, targetId: i < n * hitRate ? i : null, contact }));
  return { id: 'x', kind: 'check', startedAt: 0, durationMs, targets, taps, outdoorMin: 10, glovesOn };
}

describe('tap scoring', () => {
  it('labels a full clean run Full', () => {
    const s = scoreSession(session(40, 0.95));
    expect(s.label).toBe('Full');
    expect(s.meanReactionMs).toBeCloseTo(300);
  });
  it('labels an early stop Partial', () => expect(scoreSession(session(30, 0.9, 15_000)).label).toBe('Partial'));
  it('refuses very short runs', () => expect(scoreSession(session(10, 0.9, 6_000)).label).toBe('Refused'));
  it('refuses mostly-missed runs', () => expect(scoreSession(session(30, 0.3)).label).toBe('Refused'));
  it('refuses self-reported gloves', () => expect(scoreSession(session(40, 0.95, 20_000, null, true)).label).toBe('Refused'));
  it('refuses touches much wider than baseline', () => {
    const base = scoreSession(session(40, 0.95, 20_000, 10));
    expect(scoreSession(session(40, 0.95, 20_000, 25), base).label).toBe('Refused');
  });
  it('score drop is relative to baseline', () => {
    expect(scoreDrop(80, 100)).toBeCloseTo(0.2);
    expect(scoreDrop(110, 100)).toBeCloseTo(-0.1);
  });
});
