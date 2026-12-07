import { describe, expect, it } from "vitest";
import { createAdviceHandler, createRateLimiter, type LlmClient, type AdviceResponse } from "../src/index";
import { post, scenarioBody } from "./helpers";

const llmReturning = (text: string): LlmClient => ({ complete: async () => text });
const call = async (handler: ReturnType<typeof createAdviceHandler>, body: unknown = scenarioBody(), headers = {}) => {
  const res = await handler(post("/api/advice", body, headers));
  return { res, data: (await res.json()) as AdviceResponse & { error?: string } };
};

describe("POST /api/advice", () => {
  it("uses the fixed fallback when no LLM is configured", async () => {
    const { res, data } = await call(createAdviceHandler({ llm: null }));
    expect(res.status).toBe(200);
    expect(data.source).toBe("fallback");
    expect(data.validator.fallbackReason).toBe("no_llm");
    expect(data.advice.length).toBeGreaterThan(0);
    expect(data.reasoning).toBeNull();
  });

  it("accepts a checked LLM answer and always keeps required advice first", async () => {
    // find the headline minute from the fallback path, then craft a valid sentence
    const probe = await call(createAdviceHandler({ llm: null }));
    const h = probe.data.headline.actWithinMin!;
    const answer = JSON.stringify({ adviceIds: ["keep_moving_gently"], reasoning: `Wind and wet gear may bring trouble in about ${h} minutes.` });
    const { data } = await call(createAdviceHandler({ llm: llmReturning("```json\n" + answer + "\n```") }));
    expect(data.source).toBe("llm");
    expect(data.validator.accepted).toBe(true);
    expect(data.reasoning).toMatch(/minutes/);
    const ids = data.advice.map((a) => a.id);
    if (h <= 15) expect(ids[0]).toBe("move_indoors");
  });

  it("rejects an invented number and falls back, exposing the reason for the validator feed", async () => {
    const answer = JSON.stringify({ adviceIds: ["warm_hands_now"], reasoning: "Your hands will get clumsy in about 911 minutes." });
    const { data } = await call(createAdviceHandler({ llm: llmReturning(answer) }));
    expect(data.source).toBe("fallback");
    expect(data.validator.fallbackReason).toBe("checker_rejected");
    expect(data.validator.rejections.map((r) => r.code)).toContain("invented_number");
    expect(data.validator.rejectedExcerpt).toMatch(/911/);
    expect(data.reasoning).toBeNull();
  });

  it("rejects a diagnosis and reassurance", async () => {
    for (const reasoning of ["You have frostbite.", "You are safe for now."]) {
      const { data } = await call(createAdviceHandler({ llm: llmReturning(JSON.stringify({ adviceIds: ["warm_hands_now"], reasoning })) }));
      expect(data.source).toBe("fallback");
      expect(data.validator.rejections.length).toBeGreaterThan(0);
    }
  });

  it("falls back on unparseable output, LLM errors and timeouts", async () => {
    expect((await call(createAdviceHandler({ llm: llmReturning("sorry, I cannot help") }))).data.validator.fallbackReason).toBe("unparseable");
    const boom: LlmClient = { complete: async () => { throw new Error("down"); } };
    expect((await call(createAdviceHandler({ llm: boom }))).data.validator.fallbackReason).toBe("llm_error");
    const slow: LlmClient = { complete: ({ signal }) => new Promise((_, reject) => signal?.addEventListener("abort", () => reject(new Error("aborted")))) };
    expect((await call(createAdviceHandler({ llm: slow, timeoutMs: 30 }))).data.validator.fallbackReason).toBe("timeout");
  });

  it("an LLM that tries to drop required advice cannot", async () => {
    const hot = scenarioBody({
      segments: [{ fromMin: 0, env: { airTempC: -22, windMs: 9, wetness: 0.5, activity: "rest" } }],
      gear: { hands: "bare", feet: "light", ears: "bare", nose: "bare" },
    });
    const probe = await call(createAdviceHandler({ llm: null }), hot);
    expect(probe.data.headline.actWithinMin!).toBeLessThanOrEqual(15);
    const answer = JSON.stringify({ adviceIds: ["retest_hands"], reasoning: "Rechecking your hands soon is useful." });
    const { data } = await call(createAdviceHandler({ llm: llmReturning(answer) }), hot);
    expect(data.advice.map((a) => a.id)).toContain("move_indoors");
  });

  it("rate limits LLM calls per client but still answers with the fallback", async () => {
    const handler = createAdviceHandler({ llm: llmReturning("{}"), limiter: createRateLimiter(1, 60_000) });
    const a = await call(handler, scenarioBody(), { "x-forwarded-for": "1.2.3.4" });
    const b = await call(handler, scenarioBody(), { "x-forwarded-for": "1.2.3.4" });
    expect(a.data.validator.fallbackReason).not.toBe("rate_limited");
    expect(b.data.validator.fallbackReason).toBe("rate_limited");
    expect(b.res.status).toBe(200);
  });

  it("passes only validated numbers and enums to the model (no free text)", async () => {
    let seen = "";
    const spy: LlmClient = { complete: async (r) => { seen = r.user; return "{}"; } };
    await call(createAdviceHandler({ llm: spy }), scenarioBody());
    expect(seen).toContain("allowedNumbers");
    expect(seen).not.toMatch(/ignore|system prompt/i);
  });

  it("validates input: bad JSON, wrong method, oversized and malformed scenarios", async () => {
    const h = createAdviceHandler({ llm: null });
    expect((await h(new Request("http://x/api/advice", { method: "POST", body: "{nope" }))).status).toBe(400);
    expect((await h(new Request("http://x/api/advice", { method: "GET" }))).status).toBe(405);
    expect((await h(post("/api/advice", { scenario: { ...scenarioBody().scenario, runs: 100000 } }))).status).toBe(400);
    expect((await h(post("/api/advice", { scenario: { ...scenarioBody().scenario, gear: { hands: "mega" } } }))).status).toBe(400);
    expect((await h(post("/api/advice", { scenario: { ...scenarioBody().scenario, segments: [{ fromMin: 0, env: { airTempC: "cold", windMs: 1, wetness: 0, activity: "rest" } }] } }))).status).toBe(400);
    expect((await h(post("/api/advice", {}))).status).toBe(400);
    const big = "x".repeat(25_000);
    expect((await h(post("/api/advice", { scenario: scenarioBody().scenario, pad: big }))).status).toBe(413);
  });

  it("never leaks internals on unexpected errors", async () => {
    const h = createAdviceHandler({ llm: null });
    const res = await h(post("/api/advice", { scenario: { ...scenarioBody().scenario, segments: [null] } }));
    expect([400, 500]).toContain(res.status);
    const text = await res.text();
    expect(text).not.toMatch(/at \w+|node_modules|\.ts:/);
  });
});
