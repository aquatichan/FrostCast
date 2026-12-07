/**
 * Checker for the AI advice layer.
 *
 * The model computes every number. The AI may only (a) pick advice IDs from the approved,
 * currently eligible list and (b) write ONE short sentence of reasoning. This checker rejects
 * anything else: invented numbers, diagnosis-like claims, reassurance ("safe"), medical
 * instructions, multiple sentences, links, markdown, and ineligible or unknown advice IDs.
 */

import { adviceById, MAX_ADVICE_ITEMS } from "./advice";
import type { ForecastDigest } from "./render";

export interface AiAdviceOutput {
  adviceIds: string[];
  reasoning: string;
}

export type RejectionCode =
  | "not_json_object"
  | "bad_advice_ids"
  | "unknown_advice_id"
  | "ineligible_advice_id"
  | "too_many_advice_ids"
  | "no_advice"
  | "reasoning_missing"
  | "reasoning_too_long"
  | "multiple_sentences"
  | "invented_number"
  | "spelled_number"
  | "diagnosis_like"
  | "reassurance"
  | "medical_instruction"
  | "formatting_or_link";

export interface Rejection {
  code: RejectionCode;
  detail: string;
}

export interface CheckResult {
  ok: boolean;
  rejections: Rejection[];
}

export const MAX_REASONING_CHARS = 220;

const NUMBER_WORDS =
  /\b(two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|half|dozen)\b/i;
const ONE_WITH_UNIT = /\bone\s+(hour|minute|min|degree|hours|minutes|mile|miles)\b/i;
const HOUR_WORDS = /\b(an hour|a couple of (hours|minutes)|a few (hours|minutes))\b/i;

const DIAGNOSIS_PATTERNS: RegExp[] = [
  /\byou\s+(have|has|got|are\s+suffering|suffer|likely\s+have|probably\s+have|might\s+have|may\s+have)\b/i,
  /\bdiagnos/i,
  /\bfrostbitten\b/i,
  /\b(frostnip|hypothermi|raynaud|chilblain|pernio|trench\s+foot|gangrene|nerve\s+damage|tissue\s+damage|first[- ]degree|second[- ]degree|third[- ]degree)/i,
  /\b(signs?|symptoms?)\s+of\s+(frost|hypo|cold)/i,
  /\b(is|are|has|have)\s+(already\s+)?(frozen|frostbitten|damaged|injured)\b/i,
  /\byour\s+(skin|fingers|toes|hands|feet|ears|nose)\s+(is|are)\s+(frozen|damaged|injured|dying|dead)\b/i,
];

const REASSURANCE_PATTERNS: RegExp[] = [
  /\b(safe|safely|no\s+risk|no\s+danger|not\s+at\s+risk|nothing\s+to\s+worry|don'?t\s+worry|no\s+need\s+to\s+worry|all\s+clear|nothing\s+wrong|fine\s+to\s+stay|ok\s+to\s+stay|okay\s+to\s+stay|low\s+risk|minimal\s+risk|no\s+problem|you'?re\s+fine|you\s+are\s+fine|nothing\s+to\s+be\s+concerned)\b/i,
];

const MEDICAL_PATTERNS: RegExp[] = [
  /\b(ibuprofen|aspirin|tylenol|acetaminophen|medication|medicine|painkiller|pill|dose|dosage|\d+\s?mg)\b/i,
  /\b(rub|massage)\b.*\b(snow|skin|hands|fingers|toes)\b/i,
  /\b(hot\s+water|boiling|heating\s+pad|fire|stove|hair\s?dryer|campfire)\b/i,
  /\b(thaw|rewarm|re-warm)\b/i,
  /\b(amputat|surgery|antibiotic|blister)/i,
  /\b(stop\s+taking|start\s+taking)\b/i,
];

const FORMAT_PATTERNS: RegExp[] = [/https?:\/\//i, /www\./i, /[*_`#>\[\]{}|\\<]/, /\n/];

function sentenceCount(s: string): number {
  // Count terminal punctuation followed by space+letter, or multiple terminal marks, as extra sentences.
  const trimmed = s.trim();
  const inner = trimmed.slice(0, -1);
  const boundaries = inner.match(/[.!?]+\s+[A-Za-z"']/g);
  return 1 + (boundaries ? boundaries.length : 0);
}

/** Extract numeric tokens as absolute values. Handles 1,200, 3.5, -10, 10°C, 25%. */
export function extractNumbers(text: string): number[] {
  const out: number[] = [];
  const re = /-?\d+(?:[.,]\d+)*/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const raw = m[0].replace(/,(?=\d{3}\b)/g, "");
    const n = Number(raw.replace(",", "."));
    if (Number.isFinite(n)) out.push(Math.abs(n));
  }
  return out;
}

export function checkAdvice(raw: unknown, digest: ForecastDigest): CheckResult {
  const rejections: Rejection[] = [];
  const add = (code: RejectionCode, detail: string) => rejections.push({ code, detail });

  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ok: false, rejections: [{ code: "not_json_object", detail: "Output was not a JSON object." }] };
  }
  const o = raw as Record<string, unknown>;

  // Advice IDs
  const ids = o["adviceIds"];
  if (!Array.isArray(ids) || !ids.every((x) => typeof x === "string")) {
    add("bad_advice_ids", "adviceIds must be an array of strings.");
  } else {
    if (ids.length === 0) add("no_advice", "No advice IDs were chosen.");
    if (ids.length > MAX_ADVICE_ITEMS) add("too_many_advice_ids", `At most ${MAX_ADVICE_ITEMS} advice IDs are allowed.`);
    for (const id of ids as string[]) {
      const item = adviceById(id);
      if (!item) add("unknown_advice_id", `Unknown advice ID: ${id.slice(0, 40)}`);
      else if (!item.eligible(digest)) add("ineligible_advice_id", `Advice not eligible right now: ${id}`);
    }
  }

  // Reasoning
  const reasoning = o["reasoning"];
  if (typeof reasoning !== "string" || reasoning.trim().length === 0) {
    add("reasoning_missing", "reasoning must be a non-empty string.");
  } else {
    const r = reasoning.trim();
    if (r.length > MAX_REASONING_CHARS) add("reasoning_too_long", `Reasoning exceeds ${MAX_REASONING_CHARS} characters.`);
    if (sentenceCount(r) > 1) add("multiple_sentences", "Reasoning must be one sentence.");

    const allowed = new Set(digest.allowedNumbers);
    for (const n of extractNumbers(r)) {
      if (!allowed.has(n)) add("invented_number", `Number not produced by the model: ${n}`);
    }
    if (NUMBER_WORDS.test(r) || ONE_WITH_UNIT.test(r) || HOUR_WORDS.test(r)) {
      add("spelled_number", "Quantities must be written as numbers the model produced.");
    }
    if (DIAGNOSIS_PATTERNS.some((p) => p.test(r))) add("diagnosis_like", "Diagnosis-like wording is not allowed.");
    if (REASSURANCE_PATTERNS.some((p) => p.test(r))) add("reassurance", "Reassurance or all-clear wording is not allowed.");
    if (MEDICAL_PATTERNS.some((p) => p.test(r))) add("medical_instruction", "Medical or treatment instructions are not allowed.");
    if (FORMAT_PATTERNS.some((p) => p.test(r))) add("formatting_or_link", "Links, markdown and line breaks are not allowed.");
  }

  return { ok: rejections.length === 0, rejections };
}
