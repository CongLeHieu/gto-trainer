// Number formats and colours shared by the UI tabs. Kept free of lib imports: every tab can load it for free.

/** bb amount with at most 2 decimals, no trailing zeros ("12.5"). */
export const fmtBb = (x: number) => String(Number(x.toFixed(2)));
/** A probability as a percentage with d decimals ("12.34%"). */
export const pct = (x: number, d = 2) => `${(x * 100).toFixed(d)}%`;
/** Bubble factor at or above this: winning adds practically nothing (seat / prize already locked). */
export const BF_LOCKED = 1e4;
/** A bubble factor: "—" (undefined), "∞" (locked), "> 100", else 2 decimals. */
export const fmtBf = (bf: number) => (Number.isNaN(bf) ? '—' : bf >= BF_LOCKED ? '∞' : bf > 100 ? '> 100' : bf.toFixed(2));

/** Diverging colour scale: UP = green (more / better), DOWN = red (less / worse), as "r,g,b" for rgba(). */
export const UP = '63,182,139';
export const DOWN = '229,72,77';
/** rgba() colour of the diverging scale: green when `up`, else red, with this alpha (number or preformatted string). */
export const diverging = (up: boolean, alpha: number | string): string => `rgba(${up ? UP : DOWN},${alpha})`;
