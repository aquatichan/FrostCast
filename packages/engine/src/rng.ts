/** Small seeded PRNG so forecasts are reproducible across client and server. */

export type Rng = () => number;

/** mulberry32: fast, 32-bit state, good enough for Monte Carlo of this size. */
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Standard normal via Box-Muller. */
export function normal(rng: Rng): number {
  let u = 0;
  while (u === 0) u = rng();
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export function lognormal(rng: Rng, median: number, sigma: number): number {
  return median * Math.exp(sigma * normal(rng));
}

export function uniform(rng: Rng, lo: number, hi: number): number {
  return lo + (hi - lo) * rng();
}

/** Triangular distribution on [lo, hi] with mode `mode`. */
export function triangular(rng: Rng, lo: number, mode: number, hi: number): number {
  const u = rng();
  const c = (mode - lo) / (hi - lo);
  if (u < c) return lo + Math.sqrt(u * (hi - lo) * (mode - lo));
  return hi - Math.sqrt((1 - u) * (hi - lo) * (hi - mode));
}

export function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

/** Derive a per-run seed so runs are independent of how many runs were requested. */
export function runSeed(seed: number, runIndex: number): number {
  return (Math.imul(seed >>> 0 ^ 0x9e3779b9, 2654435761) + Math.imul(runIndex + 1, 40503)) >>> 0;
}
