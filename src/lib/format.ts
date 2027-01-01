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
/**
 * A score compared with a promotion threshold (Accuracy, % Chuẩn/Đúng) as a whole number, rounded down (R-5): 89.6
 * reads "89", never "90" beside "Lên cấp khi Accuracy ≥ 90" while the player is not promoted.
 */
export const fmtFloor = (x: number) => String(Math.floor(x + 1e-9));
/** A duration in ms as seconds with 1 decimal ("3.2 s"). */
export const fmtSecs = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
/**
 * A count or chip amount with the app's one number convention (U-4): thousands "," and decimal "." (en-US grouping,
 * "1,000", "27,888"), rounded to a whole number. Never vi-VN, where "27.888" reads as 27 thousand.
 */
export const fmtInt = (n: number) => fmtNum(n, 0);
/** en-US formatters built once: toLocaleString with options builds a new ICU formatter per call (perf F-1, 70x). */
const MAX_DIGITS: Intl.NumberFormat[] = [];
const FIX2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const SIG3 = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 3 });
/** A number with en-US grouping and at most d decimals ("1,234.5"); fmtInt for counts. */
export const fmtNum = (x: number, d: number) => (MAX_DIGITS[d] ??= new Intl.NumberFormat('en-US', { maximumFractionDigits: d })).format(x);
/**
 * A buy-in amount (U-4 / D-3): 2 decimals ("27.89", "4.50", "0.00", so two amounts side by side compare); below 0.01
 * three significant digits ("0.00123"), below 0.001 "<0.001" (never exponent notation, R-7).
 */
export const fmtBuyIns = (x: number) => {
  const a = Math.abs(x);
  if (x === 0 || !(a < 0.01)) return FIX2.format(x);
  if (a < 0.001) return x > 0 ? '<0.001' : '>-0.001';
  return SIG3.format(x);
};
