import { typicalDraw, typicalTimes } from './analysis';
import type { Personal } from './forecast';
import { GEAR_PHRASE, PARTS, type Conditions, type PartId } from './params';

export type TripLevel = 'go' | 'careful' | 'stop';
export interface TripFix { label: string; patch: Partial<Conditions>; okMin: number; covers: boolean }
export interface TripCheck {
  level: TripLevel;
  /** Cautious minutes until frostbite risk on any part. */
  frostMin: number;
  /** Cautious minutes until clumsy hands. */
  clumsyMin: number;
  limitPart: PartId;
  fixes: TripFix[];
}

/**
 * Can I go out for planMin minutes dressed like this? Runs the typical person and scales the
 * times by `caution` (the forecast's P10/P50 ratio) so the answer covers most people, then tries
 * single gear upgrades and the full warm kit and reports which ones make the plan safe.
 */
export interface TripBase { frost: number; clumsy: number; limitPart: PartId }

export function tripCheck(c: Conditions, personal: Personal, planMin: number, caution = 0.7, cautious?: TripBase): TripCheck {
  const d = typicalDraw(personal);
  const times = (cc: Conditions) => {
    const t = typicalTimes(cc, d);
    const limitPart = PARTS.reduce((a, p) => (t[p].frost < t[a].frost ? p : a), 'hands' as PartId);
    return { frost: t[limitPart].frost * caution, clumsy: t.hands.impair * caution, limitPart };
  };
  const typ = times(c);
  // The verdict uses the forecast's own cautious (P10) times when given, so it agrees with the
  // headline; fixes are scaled by the same cautious/typical ratio.
  const base = cautious ?? typ;
  const ratio = (cv: number, tv: number) => (isFinite(cv) && isFinite(tv) && tv > 0 ? cv / tv : 1);
  const rF = cautious ? ratio(cautious.frost, typ.frost) : 1, rC = cautious ? ratio(cautious.clumsy, typ.clumsy) : 1;
  const scaled = (t: ReturnType<typeof times>) => ({ ...t, frost: t.frost * rF, clumsy: t.clumsy * rC });
  const level: TripLevel = base.frost < planMin ? 'stop' : base.clumsy < planMin ? 'careful' : 'go';
  const metric = (t: ReturnType<typeof times>) => (level === 'stop' ? t.frost : Math.min(t.frost, t.clumsy));

  const cands: { label: string; patch: Partial<Conditions> }[] = [];
  const up = <K extends 'gloves' | 'boots' | 'headwear'>(key: K, order: Conditions[K][], verb: string) => {
    const i = order.indexOf(c[key]);
    for (const v of order.slice(i + 1)) cands.push({ label: `${verb} ${(GEAR_PHRASE[key] as Record<string, string>)[v]}`, patch: { [key]: v } as Partial<Conditions> });
  };
  up('gloves', ['none', 'liner', 'insulated', 'mittens'], 'Wear');
  up('headwear', ['none', 'hat', 'hatMask'], 'Wear');
  up('boots', ['sneakers', 'insulated', 'winter'], 'Wear');
  if (c.wet) cands.push({ label: 'Change into dry gloves and socks', patch: { wet: false, wetFromMin: undefined } });
  const all: Partial<Conditions> = { gloves: 'mittens', headwear: 'hatMask', boots: 'winter', wet: false };
  if (Object.entries(all).some(([k, v]) => (c as unknown as Record<string, unknown>)[k] !== v)) cands.push({ label: 'Put on the full warm kit (mittens, hat and face mask, winter boots, dry)', patch: all });

  const baseM = metric(base);
  const fixes = cands
    .map((f) => { const m = metric(scaled(times({ ...c, ...f.patch }))); return { ...f, okMin: m, covers: m >= planMin }; })
    .filter((f) => f.okMin > baseM + 0.5)
    .sort((a, b) => Number(b.covers) - Number(a.covers) || Object.keys(a.patch).length - Object.keys(b.patch).length || b.okMin - a.okMin)
    .slice(0, 3);
  return { level, frostMin: base.frost, clumsyMin: base.clumsy, limitPart: base.limitPart, fixes };
}
