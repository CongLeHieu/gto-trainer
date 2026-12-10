// Small numeric guards shared by the pure lib modules.

/** A finite number (not NaN / ±Infinity, not a numeric string). */
export const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
/** A finite integer. */
export const isInt = (x: unknown): x is number => isNum(x) && Number.isInteger(x);
/** x limited to [lo, hi]. */
export const clamp = (x: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, x));
/** A plain object (not null, not an array): untrusted JSON before its fields are read. */
export const isObject = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);

/**
 * Largest-remainder rounding of `raw` (≥ 0, summing to `total` up to float noise) to integers summing to `total`: the
 * floors of raw + `eps`, then one more for the largest remainders — compared exactly, or rounded to 1 / `remScale` when
 * given (float noise must not break a tie) — equal remainders in `tie` order (default: the first index).
 */
export function largestRemainder(
  raw: readonly number[], total: number, tie: (a: number, b: number) => number = (a, b) => a - b, opts: { eps?: number; remScale?: number } = {},
): number[] {
  const { eps = 0, remScale } = opts;
  const out = raw.map((x) => Math.floor(x + eps));
  let rest = total - out.reduce((a, b) => a + b, 0);
  const rem = raw.map((x, i) => (remScale ? Math.round((x - out[i]) * remScale) : x - out[i]));
  const order = raw.map((_, i) => i).sort((a, b) => rem[b] - rem[a] || tie(a, b));
  for (let i = 0; rest > 0 && i < order.length; i++, rest--) out[order[i]]++;
  return out;
}
