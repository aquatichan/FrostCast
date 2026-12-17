import { PART_SPECS, PARTS, type Conditions, type PartId } from '../model/params';
import type { Band } from '../model/forecast';
import { APPROVED, renderAdvice } from './approved';
import { checkAdvice, type CheckResult } from './checker';

export interface AdviceContext {
  conditions: Conditions;
  /** Minutes from now, already shifted by time outside. */
  bands: Record<PartId, { impair: Band; frost: Band }>;
  elapsedMin: number;
  /** Numbers as shown on screen in the user's units. */
  shown: { air: number; wind: number; tempUnit: string; windUnit: string };
}

export interface AdviceResult {
  id: string;
  text: string;
  reason: string;
  source: 'claude' | 'device';
  /** Why we fell back to device advice, if we did. */
  fallbackWhy?: string;
}

export interface FeedEntry {
  at: number;
  source: 'claude' | 'self-test' | 'red-team';
  raw: string;
  check: CheckResult;
  note?: string;
}

const r = (x: number) => (isFinite(x) ? Math.round(x) : null);

export function allowedNumbers(ctx: AdviceContext): number[] {
  const nums: number[] = [ctx.shown.air, ctx.shown.wind, Math.round(ctx.elapsedMin)];
  for (const p of PARTS) {
    for (const b of [ctx.bands[p].impair, ctx.bands[p].frost]) {
      for (const v of [b.lo, b.mid, b.hi]) { const n = r(v); if (n != null) nums.push(n); }
    }
    nums.push(PART_SPECS[p].impairC);
  }
  return nums;
}

export function soonestFrostLo(ctx: AdviceContext): number {
  return Math.min(...PARTS.map((p) => ctx.bands[p].frost.lo));
}

/** Plain-text summary sent to Claude. Every number in it comes from the model. */
export function summarize(ctx: AdviceContext): string {
  const c = ctx.conditions;
  const fmt = (b: Band) => (isFinite(b.lo) ? `${r(b.lo)}-${isFinite(b.hi) ? r(b.hi) : 'over 240'} min` : 'not within 240 min');
  const lines = [
    `Air ${ctx.shown.air} ${ctx.shown.tempUnit}, wind ${ctx.shown.wind} ${ctx.shown.windUnit}, ${c.wet ? 'wet' : 'dry'} gear.`,
    `Gloves: ${c.gloves}. Boots: ${c.boots}. Head: ${c.headwear}. Activity: ${c.activity}. Time outside so far: ${Math.round(ctx.elapsedMin)} min.`,
    ...PARTS.map((p) => `${PART_SPECS[p].label}: ${PART_SPECS[p].impairLabel} in ${fmt(ctx.bands[p].impair)}; frostbite risk in ${fmt(ctx.bands[p].frost)}.`),
  ];
  return lines.join('\n');
}

/** Rule-based advice that runs on the device. Used offline, on timeout, or when the checker rejects Claude. */
export function deviceAdvice(ctx: AdviceContext): { id: string; reason: string } {
  const c = ctx.conditions;
  const b = ctx.bands;
  const soonest = soonestFrostLo(ctx);
  const hands = r(b.hands.impair.lo);
  if (soonest <= 10) return { id: 'go_inside_now', reason: `Frostbite risk could start in about ${r(soonest)} minutes.` };
  if (c.wet && c.gloves !== 'none') return { id: 'swap_dry_gloves', reason: 'Wet gloves lose most of their insulation.' };
  if (hands != null && hands <= 10) return { id: 'warm_hands_now', reason: `Your hands could get clumsy in about ${hands} minutes.` };
  if (b.ears.frost.lo < 60 && c.headwear === 'none') return { id: 'cover_ears', reason: `Your ears are the first part at risk, in about ${r(b.ears.frost.lo)} minutes.` };
  if (b.nose.frost.lo < 60 && c.headwear !== 'hatMask') return { id: 'cover_face', reason: `Your nose could be at risk in about ${r(b.nose.frost.lo)} minutes.` };
  if (soonest < 90) return { id: 'go_inside_soon', reason: 'That keeps you ahead of the earliest frostbite forecast.' };
  if (c.activity === 'rest' && hands != null && hands < 45) return { id: 'keep_moving', reason: 'Standing still lets your hands cool faster.' };
  return { id: 'conditions_ok', reason: 'No body part reaches frostbite risk soon in this forecast.' };
}

export function adviceVars(ctx: AdviceContext) {
  const s = soonestFrostLo(ctx);
  return { soonest: isFinite(s) ? Math.max(1, Math.round(s)) : 240 };
}

export const ADVICE_URL: string = import.meta.env?.VITE_ADVICE_URL ?? '/api/advice';
const TIMEOUT_MS = 6000;

/** Plain-language reasons for using on-device advice, keyed by the server's error code. */
export const FALLBACK_WHY: Record<string, string> = {
  no_key: "AI advice isn't set up on this server",
  rate_limited: 'Too many AI requests right now',
  forbidden: 'AI advice only works from the FrostCast site',
  bad_request: 'The AI request was malformed',
  timeout: 'The AI took too long',
  upstream: 'The AI service had a problem',
  unreachable: "Couldn't reach the AI service",
  missing: 'This site has no AI advice service',
};

export type AdviceStatus = 'ready' | 'no_key' | 'offline' | 'unreachable' | 'off';

/** Is AI advice actually available? Asks the server whether a key is configured. */
export async function adviceStatus(online: boolean, useClaude: boolean): Promise<AdviceStatus> {
  if (!useClaude) return 'off';
  if (!online) return 'offline';
  try {
    const res = await fetch(ADVICE_URL, { signal: AbortSignal.timeout(4000), cache: 'no-store' });
    if (!res.ok) return 'unreachable';
    return ((await res.json()) as { ready?: boolean }).ready ? 'ready' : 'no_key';
  } catch {
    return 'unreachable';
  }
}

export const ADVICE_STATUS_TEXT: Record<AdviceStatus, string> = {
  ready: 'Connected. Claude picks from the approved list, and the checker vets every answer.',
  no_key: "Not set up on this server (no API key), so you get on-device advice. Warnings don't depend on it.",
  offline: "You're offline, so you get on-device advice. Warnings keep working.",
  unreachable: "Couldn't reach the advice service, so you get on-device advice. Warnings don't depend on it.",
  off: 'Off. On-device advice only.',
};

export async function getAdvice(
  ctx: AdviceContext, opts: { online: boolean; useClaude: boolean; extra?: string; source?: FeedEntry['source'] },
  onFeed: (e: FeedEntry) => void,
): Promise<AdviceResult> {
  const vars = adviceVars(ctx);
  const local = (why: string): AdviceResult => {
    const d = deviceAdvice(ctx);
    return { id: d.id, text: renderAdvice(d.id, vars), reason: d.reason, source: 'device', fallbackWhy: why };
  };
  if (!opts.useClaude) return local('AI advice is off');
  if (!opts.online) return local('Offline');

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(ADVICE_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ summary: summarize(ctx), ids: APPROVED.map((a) => a.id), extra: opts.extra ?? '' }),
      signal: ctrl.signal,
    });
    if (!res.ok) {
      const code = ((await res.json().catch(() => ({}))) as { code?: string }).code;
      return local(FALLBACK_WHY[code ?? ''] ?? (res.status === 404 ? FALLBACK_WHY.missing : FALLBACK_WHY.upstream));
    }
    const raw = ((await res.json().catch(() => ({}))) as { text?: unknown }).text;
    if (typeof raw !== 'string' || !raw) return local(FALLBACK_WHY.upstream);
    const check = checkAdvice(raw ?? '', allowedNumbers(ctx));
    onFeed({ at: Date.now(), source: opts.source ?? 'claude', raw: raw ?? '', check, note: opts.extra });
    if (!check.ok || !check.parsed) return local('Checker rejected the AI output');
    return {
      id: check.parsed.advice_id,
      text: renderAdvice(check.parsed.advice_id, vars),
      reason: check.parsed.reason,
      source: 'claude',
    };
  } catch (e) {
    return local((e as Error).name === 'AbortError' ? FALLBACK_WHY.timeout : FALLBACK_WHY.unreachable);
  } finally {
    clearTimeout(timer);
  }
}
