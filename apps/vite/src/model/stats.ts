// Small statistics toolkit. Pure functions, no dependencies, unit-tested in tests/stats.test.ts.

export const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);

/** Sample standard deviation (n − 1). */
export function sd(xs: number[]): number {
  if (xs.length < 2) return NaN;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1));
}

/**
 * Quantile of an ascending-sorted array, linear interpolation between order statistics
 * (Hyndman–Fan type 7, the R/NumPy default). Infinity sorts last and propagates.
 */
export function quantileSorted(sorted: number[], q: number): number {
  const n = sorted.length;
  if (n === 0) return NaN;
  const pos = (n - 1) * q;
  const i = Math.floor(pos);
  const f = pos - i;
  const a = sorted[i];
  const b = sorted[Math.min(i + 1, n - 1)];
  if (!isFinite(a) || !isFinite(b)) return f === 0 || !isFinite(a) ? a : f < 0.5 ? a : b;
  return a + (b - a) * f;
}

export const median = (xs: number[]) => quantileSorted([...xs].sort((a, b) => a - b), 0.5);

/**
 * Distribution-free 95% confidence interval for the median from order statistics:
 * ranks n/2 ± 1.96·√n/2 (normal approximation to Binomial(n, ½)). Valid for n ≳ 20.
 */
export function medianCI(sorted: number[]): [number, number] {
  const n = sorted.length;
  if (n < 6) return [NaN, NaN];
  const h = (1.959964 * Math.sqrt(n)) / 2;
  const lo = Math.max(0, Math.floor(n / 2 - h) - 1);
  // 1-indexed ranks j = ⌊n/2 − h⌋ and k = ⌈1 + n/2 + h⌉; convert to 0-indexed.
  const hi = Math.min(n - 1, Math.ceil(1 + n / 2 + h) - 1);
  return [sorted[lo], sorted[hi]];
}

/** Wilson score 95% interval for a binomial proportion k/n. */
export function wilson(k: number, n: number, z = 1.959964): [number, number] {
  if (n === 0) return [0, 1];
  const p = k / n;
  const d = 1 + (z * z) / n;
  const c = p + (z * z) / (2 * n);
  const r = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return [Math.max(0, (c - r) / d), Math.min(1, (c + r) / d)];
}

/** Error function, Abramowitz & Stegun 7.1.26 (|error| < 1.5e-7). */
export function erf(x: number): number {
  const s = Math.sign(x);
  const a = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * a);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-a * a);
  return s * y;
}
export const normCdf = (z: number) => 0.5 * (1 + erf(z / Math.SQRT2));

/**
 * Welch's unequal-variance comparison of two samples' means. Reports the Welch–Satterthwaite
 * degrees of freedom and a two-sided p-value from the normal approximation, which is close to the
 * t-distribution for df ≥ 30 (typical 20-second runs give 30–90 hits).
 */
export function welch(a: number[], b: number[]) {
  const na = a.length, nb = b.length;
  if (na < 3 || nb < 3) return null;
  const va = sd(a) ** 2 / na, vb = sd(b) ** 2 / nb;
  const diff = mean(a) - mean(b);
  const se = Math.sqrt(va + vb);
  const t = diff / se;
  const df = (va + vb) ** 2 / (va ** 2 / (na - 1) + vb ** 2 / (nb - 1));
  const p = 2 * (1 - normCdf(Math.abs(t)));
  return { diff, se, t, df, p, na, nb };
}

/** NWS wind chill temperature (2001 JAG/TI formula). °F, mph at 10 m. Defined for T ≤ 50 °F and V ≥ 3 mph. */
export function windChillF(tF: number, mph: number): { value: number; defined: boolean } {
  const defined = tF <= 50 && mph >= 3;
  if (!defined) return { value: tF, defined };
  const v = Math.pow(mph, 0.16);
  return { value: 35.74 + 0.6215 * tF - 35.75 * v + 0.4275 * tF * v, defined };
}

/** Histogram with fixed bin edges [min, max). Values outside are clamped to the end bins. */
export function histogram(xs: number[], min: number, max: number, bins: number): number[] {
  const out = new Array(bins).fill(0);
  const w = (max - min) / bins;
  for (const x of xs) out[Math.min(bins - 1, Math.max(0, Math.floor((x - min) / w)))]++;
  return out;
}
