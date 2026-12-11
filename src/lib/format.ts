// Number formats shared by the UI tabs and the lib's Vietnamese texts (drill feedback). No imports: free to load anywhere.

/** bb amount with at most 2 decimals, no trailing zeros ("12.5"). */
export const fmtBb = (x: number) => String(Number(x.toFixed(2)));
/**
 * A number with its sign ("+1.25", "−0.50", "0.00"), d decimals; signed by the shown value (−1e-12 → "0.00").
 * `forceSign`: a value shown as zero gets "+" too ("+0.00").
 */
export const signed = (x: number, d: number, { forceSign = false } = {}) => {
  const r = +x.toFixed(d);
  return `${r > 0 || (forceSign && r === 0) ? '+' : r < 0 ? '−' : ''}${Math.abs(r).toFixed(d)}`;
};
/** A probability as a percentage with d decimals ("12.34%"). */
export const pct = (x: number, d = 2) => `${(x * 100).toFixed(d)}%`;
/** A share as a percentage with d decimals; a positive share that would round to zero reads "<0.01%" (d = 2), never "0.00%" (B-17). */
export const pctShare = (x: number, d = 2) => (x > 0 && x * 100 < 0.5 * 10 ** -d ? `<${(10 ** -d).toFixed(d)}%` : pct(x, d));
/** Bubble factor at or above this: winning adds practically nothing (seat / prize already locked). */
export const BF_LOCKED = 1e4;
/** A bubble factor: "—" (undefined), "∞" (locked), "> 100", else 2 decimals. */
export const fmtBf = (bf: number) => (Number.isNaN(bf) ? '—' : bf >= BF_LOCKED ? '∞' : bf > 100 ? '> 100' : bf.toFixed(2));
/** A duration in ms as seconds with 1 decimal ("3.2 s"). */
export const fmtSecs = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
