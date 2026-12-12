/** Small HTTP helpers built on the Web Request/Response standard, so handlers mount in Next route handlers. */

export const MAX_BODY_BYTES = 20_000;

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });
}

export function errorResponse(status: number, message: string, extra: Record<string, unknown> = {}): Response {
  return json({ error: message, ...extra }, status);
}

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function readJson(req: Request, maxBytes: number = MAX_BODY_BYTES): Promise<unknown> {
  const len = Number(req.headers.get("content-length") ?? "0");
  if (len > maxBytes) throw new HttpError(413, "Request body too large.");
  const text = await req.text();
  if (text.length > maxBytes) throw new HttpError(413, "Request body too large.");
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, "Body must be valid JSON.");
  }
}

export function wrap(fn: (req: Request) => Promise<Response>): (req: Request) => Promise<Response> {
  return async (req) => {
    try {
      return await fn(req);
    } catch (e) {
      if (e instanceof HttpError) return errorResponse(e.status, e.message);
      // Never echo internals to the client.
      return errorResponse(500, "Internal error.");
    }
  };
}

export function clientKey(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  return (fwd?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "unknown").slice(0, 64);
}

/**
 * Adds CORS and basic security headers. Origins come from FROSTCAST_ALLOWED_ORIGINS (comma separated);
 * with none configured, cross-origin browser calls are not allowed (same-origin only).
 */
export function withCors(
  handler: (req: Request) => Promise<Response>,
  allowed: string[] = (process.env["FROSTCAST_ALLOWED_ORIGINS"] ?? "").split(",").map((x) => x.trim()).filter(Boolean),
): (req: Request) => Promise<Response> {
  return async (req) => {
    const origin = req.headers.get("origin");
    const ok = origin !== null && allowed.includes(origin);
    const cors: Record<string, string> = ok
      ? { "access-control-allow-origin": origin!, "access-control-allow-methods": "GET,POST,OPTIONS", "access-control-allow-headers": "content-type", vary: "origin" }
      : {};
    if (req.method === "OPTIONS") return new Response(null, { status: ok ? 204 : 403, headers: cors });
    const res = await handler(req);
    const headers = new Headers(res.headers);
    for (const [k, v] of Object.entries({ ...cors, "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" })) headers.set(k, v);
    return new Response(res.body, { status: res.status, headers });
  };
}
