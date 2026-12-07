/** Minimal LLM client interface and an Anthropic Messages API implementation using fetch (no SDK). */

export interface LlmRequest {
  system: string;
  user: string;
  maxTokens: number;
  signal?: AbortSignal;
}

export interface LlmClient {
  complete(req: LlmRequest): Promise<string>;
}

export const DEFAULT_MODEL = "claude-haiku-5-5";

export function anthropicClient(opts: { apiKey: string; model?: string; fetchImpl?: typeof fetch }): LlmClient {
  const f = opts.fetchImpl ?? fetch;
  const model = opts.model ?? DEFAULT_MODEL;
  return {
    async complete(req) {
      const res = await f("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": opts.apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model,
          max_tokens: req.maxTokens,
          system: req.system,
          messages: [{ role: "user", content: req.user }],
        }),
        signal: req.signal,
      });
      if (!res.ok) throw new Error(`LLM request failed with status ${res.status}`);
      const data = (await res.json()) as { content?: Array<{ type: string; text?: string }> };
      const text = data.content?.find((c) => c.type === "text")?.text;
      if (typeof text !== "string") throw new Error("LLM response had no text.");
      return text;
    },
  };
}

/** Build a client from environment variables, or null when no key is configured. */
export function llmFromEnv(env: Record<string, string | undefined> = process.env): LlmClient | null {
  const apiKey = env["ANTHROPIC_API_KEY"];
  if (!apiKey) return null;
  return anthropicClient({ apiKey, model: env["FROSTCAST_MODEL"] || DEFAULT_MODEL });
}

/** Pull the first JSON object out of model text, tolerating code fences and stray prose. */
export function extractJsonObject(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) throw new Error("No JSON object found.");
  return JSON.parse(text.slice(start, end + 1));
}
