/** Fixed-window in-memory rate limiter. Per-instance only; fine for a hackathon, not for production scale. */

export interface RateLimiter {
  allow(key: string, now?: number): boolean;
}

export function createRateLimiter(limit: number, windowMs: number): RateLimiter {
  const hits = new Map<string, { start: number; count: number }>();
  return {
    allow(key, now = Date.now()) {
      if (hits.size > 5000) for (const [k, v] of hits) if (now - v.start > windowMs) hits.delete(k);
      const h = hits.get(key);
      if (!h || now - h.start >= windowMs) {
        hits.set(key, { start: now, count: 1 });
        return true;
      }
      if (h.count >= limit) return false;
      h.count++;
      return true;
    },
  };
}
