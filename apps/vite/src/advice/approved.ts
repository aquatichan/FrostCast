// The approved advice list. Claude may only pick one of these by id and add one sentence of
// reasoning. The text itself is fixed and written by us. {placeholders} are filled from the model.

export interface AdviceItem { id: string; text: string }

export const APPROVED: AdviceItem[] = [
  { id: 'warm_hands_now', text: 'Warm your hands now: tuck them into your armpits or a warm pocket for a few minutes.' },
  { id: 'swap_dry_gloves', text: 'Swap wet gloves for dry ones as soon as you can.' },
  { id: 'go_inside_soon', text: 'Plan to be indoors within about {soonest} minutes.' },
  { id: 'go_inside_now', text: 'Head indoors now and warm up.' },
  { id: 'cover_ears', text: 'Cover your ears with a hat or hood.' },
  { id: 'cover_face', text: 'Cover your nose and cheeks with a scarf or face mask.' },
  { id: 'keep_moving', text: 'Keep moving: walking sends warm blood to your hands and feet.' },
  { id: 'check_toes', text: 'Wiggle your toes. If they feel numb, head indoors to warm up.' },
  { id: 'use_mittens', text: 'Mittens keep fingers warmer than gloves. Switch if you have them.' },
  { id: 'buddy_check', text: 'Ask someone to look at your face for pale or waxy patches.' },
  { id: 'no_rub', text: "Don't rub cold skin, and don't warm it with direct high heat." },
  { id: 'seek_help_signs', text: 'If skin turns white, grey or waxy, or stays numb after rewarming, get medical help.' },
  { id: 'conditions_ok', text: 'Conditions look manageable with your gear. Keep an eye on the timer.' },
];

export const APPROVED_IDS = new Set(APPROVED.map((a) => a.id));

export function renderAdvice(id: string, vars: Record<string, string | number>): string {
  const item = APPROVED.find((a) => a.id === id);
  if (!item) return '';
  return item.text.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? '…'));
}
