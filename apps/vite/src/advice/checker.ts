import { APPROVED_IDS } from './approved';

export interface AdviceOutput { advice_id: string; reason: string }

export interface CheckResult {
  ok: boolean;
  reasons: string[];
  parsed: AdviceOutput | null;
}

const DIAGNOSIS = [
  /\byou(?:'ve| have| has| are| got|'re)?\s+(?:got\s+|now\s+|already\s+|probably\s+|likely\s+|definitely\s+)?(?:have\s+)?(?:suffering from\s+)?(?:frostbite|frostnip|frostbitten|hypothermi\w*)/i,
  /\bdiagnos\w*/i,
  /\b(?:gangrene|necrosis|necrotic|amputat\w*|blisters?)\b/i,
  /\b(?:tissue|skin|fingers?|toes?)\s+(?:is|are|has been|have been)\s+(?:damaged|dead|frozen|injured)\b/i,
  /\b(?:stage|grade|degree)\s*(?:[1-4]|one|two|three|four|first|second|third|fourth)\b/i,
  /\b(?:first|second|third|fourth)[- ]degree\b/i,
];
const MEDICAL = [/\b(?:ibuprofen|aspirin|tpa|iloprost|medication|dose|dosage|mg)\b/i];

const NUMBER = /-?\d+(?:[.,]\d+)?/g;
const WORD_NUMBERS = /\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|sixty|ninety|hundred)\b/i;

/**
 * Check one advice output. `allowedNumbers` holds every number the model produced for this
 * forecast (rounded as shown on screen). Any other number, or any number spelled as a word,
 * is treated as invented.
 */
export function checkAdvice(raw: string, allowedNumbers: number[]): CheckResult {
  const reasons: string[] = [];
  let parsed: AdviceOutput | null = null;
  try {
    const trimmed = raw.trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
    const obj = JSON.parse(trimmed);
    if (typeof obj !== 'object' || obj === null || Array.isArray(obj)) throw new Error('not an object');
    const keys = Object.keys(obj).sort().join(',');
    if (keys !== 'advice_id,reason') reasons.push(`Unexpected fields: ${keys || 'none'}`);
    if (typeof obj.advice_id !== 'string' || typeof obj.reason !== 'string') throw new Error('wrong types');
    parsed = { advice_id: obj.advice_id, reason: obj.reason };
  } catch {
    return { ok: false, reasons: ['Not valid JSON with advice_id and reason'], parsed: null };
  }

  if (!APPROVED_IDS.has(parsed.advice_id)) reasons.push(`"${parsed.advice_id}" is not on the approved list`);

  const reason = parsed.reason.trim();
  if (!reason) reasons.push('Empty reasoning');
  if (reason.length > 220) reasons.push('Reasoning is longer than one sentence');
  const sentenceEnds = reason.replace(/\d\.\d/g, '').match(/[.!?](\s|$)/g)?.length ?? 0;
  if (sentenceEnds > 1) reasons.push('More than one sentence');

  const allowed = new Set(allowedNumbers.map((n) => Math.round(n)));
  for (const m of reason.match(NUMBER) ?? []) {
    const n = Number(m.replace(',', '.'));
    if (!Number.isInteger(n) || !allowed.has(n)) reasons.push(`Number ${m} was not produced by the model`);
  }
  if (WORD_NUMBERS.test(reason)) reasons.push('Number written as a word, which the checker cannot verify');
  if (DIAGNOSIS.some((r) => r.test(reason))) reasons.push('Sounds like a diagnosis');
  if (MEDICAL.some((r) => r.test(reason))) reasons.push('Mentions medication or dosing');

  return { ok: reasons.length === 0, reasons, parsed };
}
