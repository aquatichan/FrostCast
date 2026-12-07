/**
 * Approved advice catalog, eligibility, and the offline fallback.
 * The AI layer may only choose IDs from this catalog. Texts here are fixed and written by us.
 * Required items are always included, so the AI can never drop a safety instruction.
 */

import type { ForecastDigest } from "./render";

export type AdviceId =
  | "move_indoors"
  | "warm_hands_now"
  | "swap_wet_gear"
  | "mittens_over_gloves"
  | "add_insulating_layer"
  | "cover_ears_and_nose"
  | "shield_from_wind"
  | "keep_moving_gently"
  | "retest_hands"
  | "share_forecast"
  | "dont_rub_or_use_direct_heat"
  | "get_care_if_numb_or_waxy";

export interface AdviceItem {
  id: AdviceId;
  /** Spoken and displayed text. Fixed. No numbers. */
  text: string;
  /** Lower number = shown first. */
  priority: number;
  eligible: (d: ForecastDigest) => boolean;
  /** If true for a digest, this item is always included. */
  required?: (d: ForecastDigest) => boolean;
}

const soon = (d: ForecastDigest, min: number) => d.headlineMin !== null && d.headlineMin <= min;
const gearIs = (g: string, ...levels: string[]) => levels.includes(g);

export const ADVICE_CATALOG: readonly AdviceItem[] = [
  {
    id: "move_indoors",
    text: "Head somewhere warm and indoors soon.",
    priority: 1,
    eligible: (d) => soon(d, 90),
    required: (d) => soon(d, 15),
  },
  {
    id: "swap_wet_gear",
    text: "Swap wet gloves, socks or hats for dry ones if you can.",
    priority: 2,
    eligible: (d) => d.env.wetnessPct >= 20,
    required: (d) => d.env.wetnessPct >= 40 && soon(d, 60),
  },
  {
    id: "warm_hands_now",
    text: "Warm your hands now: tuck them against your body, away from direct heat.",
    priority: 3,
    eligible: (d) => d.parts.hands.clumsy !== null && d.parts.hands.clumsy.low !== null,
  },
  {
    id: "shield_from_wind",
    text: "Get out of the wind where you can. Wind speeds up heat loss a lot.",
    priority: 4,
    eligible: (d) => d.env.windMs >= 3,
  },
  {
    id: "mittens_over_gloves",
    text: "Switch to mittens if you have them. They hold more heat than gloves.",
    priority: 5,
    eligible: (d) => gearIs(d.gear.hands, "bare", "light", "medium"),
  },
  {
    id: "cover_ears_and_nose",
    text: "Cover your ears and nose.",
    priority: 6,
    eligible: (d) => gearIs(d.gear.ears, "bare", "light") || gearIs(d.gear.nose, "bare", "light"),
  },
  {
    id: "add_insulating_layer",
    text: "Add a dry insulating layer, especially on your hands and feet.",
    priority: 7,
    eligible: () => true,
  },
  {
    id: "keep_moving_gently",
    text: "Keep moving gently to help circulation, without getting sweaty.",
    priority: 8,
    eligible: (d) => d.env.activity === "rest",
  },
  {
    id: "retest_hands",
    text: "Run the hand check again in about ten minutes.",
    priority: 9,
    eligible: () => true,
  },
  {
    id: "share_forecast",
    text: "Send your forecast to someone who knows where you are.",
    priority: 10,
    eligible: (d) => soon(d, 90),
  },
  {
    id: "dont_rub_or_use_direct_heat",
    text: "Do not rub numb skin or hold it close to a heater.",
    priority: 11,
    eligible: () => true,
  },
  {
    id: "get_care_if_numb_or_waxy",
    text: "If skin stays numb, white or waxy after warming up, get medical care.",
    priority: 12,
    eligible: () => true,
  },
] as const;

const BY_ID = new Map<AdviceId, AdviceItem>(ADVICE_CATALOG.map((a) => [a.id, a]));

export function adviceById(id: string): AdviceItem | undefined {
  return BY_ID.get(id as AdviceId);
}

export function eligibleAdvice(d: ForecastDigest): AdviceItem[] {
  return ADVICE_CATALOG.filter((a) => a.eligible(d));
}

export function requiredAdvice(d: ForecastDigest): AdviceItem[] {
  return ADVICE_CATALOG.filter((a) => a.required?.(d));
}

export const MAX_ADVICE_ITEMS = 3;

/** Merge required items first, then the AI's picks in order, capped at MAX_ADVICE_ITEMS. */
export function mergeAdvice(d: ForecastDigest, pickedIds: readonly string[]): AdviceItem[] {
  const out: AdviceItem[] = [];
  const seen = new Set<string>();
  const push = (a: AdviceItem | undefined) => {
    if (a && !seen.has(a.id)) {
      seen.add(a.id);
      out.push(a);
    }
  };
  for (const a of requiredAdvice(d)) push(a);
  for (const id of pickedIds) {
    const a = adviceById(id);
    if (a && a.eligible(d)) push(a);
  }
  return out.slice(0, Math.max(MAX_ADVICE_ITEMS, requiredAdvice(d).length));
}

/** Fully offline advice: required items, then top eligible by priority. */
export function fallbackAdvice(d: ForecastDigest): AdviceItem[] {
  const picked = eligibleAdvice(d)
    .filter((a) => a.id !== "retest_hands" && a.id !== "get_care_if_numb_or_waxy")
    .sort((a, b) => a.priority - b.priority)
    .map((a) => a.id);
  return mergeAdvice(d, picked);
}

/** One spoken sentence summarizing the forecast, using only engine numbers. */
export function fallbackSummary(d: ForecastDigest): string {
  if (d.headlineMin === null) {
    return `No threshold is reached within ${d.horizonMin} minutes under these inputs, but conditions change, so keep checking.`;
  }
  const part = d.headlinePart === "hands" ? "hands" : d.headlinePart ?? "body";
  const what = d.headlineMetric === "clumsy" ? "get clumsy" : "reach frostbite risk";
  if (d.headlineMin === 0) return `Your ${part} may already ${what} under these inputs. Warm up now.`;
  return `Your ${part} may ${what} in about ${d.headlineMin} minutes. Plan to warm up before then.`;
}

export interface VoiceCue {
  /** Minutes after the forecast was made. */
  atMin: number;
  text: string;
}

/** Cues at 10 and 5 minutes before the headline time, and at the headline time. */
export function voiceCuePlan(headlineMin: number | null, partLabel = "hands"): VoiceCue[] {
  if (headlineMin === null) return [];
  const cues: VoiceCue[] = [];
  if (headlineMin - 10 > 0) cues.push({ atMin: headlineMin - 10, text: `Ten minutes until your ${partLabel} may be affected. Start warming up.` });
  if (headlineMin - 5 > 0) cues.push({ atMin: headlineMin - 5, text: `Five minutes until your ${partLabel} may be affected. Warm up now.` });
  cues.push({ atMin: headlineMin, text: `Forecast time reached for your ${partLabel}. Warm up and head inside.` });
  return cues;
}
