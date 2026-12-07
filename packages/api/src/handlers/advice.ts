import {
  ADVICE_CATALOG,
  checkAdvice,
  eligibleAdvice,
  fallbackAdvice,
  fallbackSummary,
  forecast,
  makeDigest,
  mergeAdvice,
  requiredAdvice,
  MAX_ADVICE_ITEMS,
  MAX_REASONING_CHARS,
  type ForecastDigest,
  type Rejection,
} from "@frostcast/engine";
import { clientKey, errorResponse, HttpError, json, readJson, wrap } from "../http";
import { extractJsonObject, type LlmClient } from "../llm";
import { createRateLimiter, type RateLimiter } from "../ratelimit";
import { parseScenario } from "../validate";

export interface AdviceDeps {
  llm: LlmClient | null;
  limiter?: RateLimiter;
  timeoutMs?: number;
}

export const ADVICE_SYSTEM_PROMPT = [
  "You help a frostbite-forecast app choose safety advice. You never calculate or estimate anything.",
  "You will receive a JSON digest of numbers computed by a physics model, and a list of approved advice items.",
  "Rules:",
  "1. Choose between 1 and 3 advice IDs, only from the eligible list you are given.",
  "2. Write exactly ONE sentence of reasoning, at most 200 characters.",
  "3. You may quote numbers only if they appear in allowedNumbers. Never compute, convert, add, or round numbers. Write numerals, never number words.",
  "4. Never diagnose, never name a medical condition, never say or imply the person is safe, fine, or not at risk, and never give treatment or medication instructions.",
  "5. No links, markdown, lists, or line breaks.",
  'Reply with ONLY a JSON object: {"adviceIds": ["..."], "reasoning": "..."}',
].join("\n");

export function buildAdviceUserMessage(d: ForecastDigest): string {
  const eligible = eligibleAdvice(d).map((a) => ({ id: a.id, text: a.text }));
  return JSON.stringify({
    digest: d,
    eligibleAdvice: eligible,
    alwaysIncluded: requiredAdvice(d).map((a) => a.id),
    limits: { maxAdviceIds: MAX_ADVICE_ITEMS, maxReasoningChars: MAX_REASONING_CHARS },
  });
}

export interface AdviceResponse {
  engineVersion: string;
  headline: { actWithinMin: number | null; text: string };
  summary: string;
  advice: Array<{ id: string; text: string }>;
  /** One checked sentence from the AI, or null when the fallback was used. */
  reasoning: string | null;
  source: "llm" | "fallback";
  validator: {
    accepted: boolean;
    /** Why the fallback was used, if it was. */
    fallbackReason: "no_llm" | "rate_limited" | "llm_error" | "timeout" | "unparseable" | "checker_rejected" | null;
    rejections: Rejection[];
    /** Short excerpt of what the model produced, shown in the validator feed when rejected. */
    rejectedExcerpt: string | null;
  };
}

export function createAdviceHandler(deps: AdviceDeps) {
  const limiter = deps.limiter ?? createRateLimiter(20, 60_000);
  const timeoutMs = deps.timeoutMs ?? 4000;

  return wrap(async (req) => {
    if (req.method !== "POST") throw new HttpError(405, "Use POST.");
    const body = (await readJson(req)) as { scenario?: unknown };
    const scenario = parseScenario(body?.scenario);
    const f = forecast(scenario);
    const digest = makeDigest(f, scenario);

    const base = {
      engineVersion: f.engineVersion,
      headline: { actWithinMin: f.headline.actWithinMin, text: f.headline.text },
      summary: fallbackSummary(digest),
    };
    const fallback = (reason: NonNullable<AdviceResponse["validator"]["fallbackReason"]>, rejections: Rejection[] = [], excerpt: string | null = null): Response => {
      const res: AdviceResponse = {
        ...base,
        advice: fallbackAdvice(digest).map((a) => ({ id: a.id, text: a.text })),
        reasoning: null,
        source: "fallback",
        validator: { accepted: false, fallbackReason: reason, rejections, rejectedExcerpt: excerpt },
      };
      return json(res);
    };

    if (!deps.llm) return fallback("no_llm");
    if (!limiter.allow(clientKey(req))) return fallback("rate_limited");

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    let text: string;
    try {
      text = await deps.llm.complete({ system: ADVICE_SYSTEM_PROMPT, user: buildAdviceUserMessage(digest), maxTokens: 250, signal: ctrl.signal });
    } catch (e) {
      return fallback(ctrl.signal.aborted ? "timeout" : "llm_error");
    } finally {
      clearTimeout(timer);
    }

    let parsed: unknown;
    try {
      parsed = extractJsonObject(text);
    } catch {
      return fallback("unparseable", [], text.slice(0, 160));
    }

    const check = checkAdvice(parsed, digest);
    if (!check.ok) return fallback("checker_rejected", check.rejections, text.slice(0, 160));

    const o = parsed as { adviceIds: string[]; reasoning: string };
    const merged = mergeAdvice(digest, o.adviceIds);
    const res: AdviceResponse = {
      ...base,
      advice: merged.map((a) => ({ id: a.id, text: a.text })),
      reasoning: o.reasoning.trim(),
      source: "llm",
      validator: { accepted: true, fallbackReason: null, rejections: [], rejectedExcerpt: null },
    };
    return json(res);
  });
}

/** Exposed for the docs and the client: the approved list. */
export const APPROVED_ADVICE = ADVICE_CATALOG.map((a) => ({ id: a.id, text: a.text }));
void errorResponse;
