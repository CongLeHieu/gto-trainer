// Number formats shared by the UI tabs and the lib's Vietnamese texts (drill feedback). No imports: free to load anywhere.

/** bb amount with at most 2 decimals, no trailing zeros ("12.5"). */
export const fmtBb = (x: number) => String(Number(x.toFixed(2)));
/** A probability as a percentage with d decimals ("12.34%"). */
export const pct = (x: number, d = 2) => `${(x * 100).toFixed(d)}%`;
/** Bubble factor at or above this: winning adds practically nothing (seat / prize already locked). */
export const BF_LOCKED = 1e4;
/** A bubble factor: "—" (undefined), "∞" (locked), "> 100", else 2 decimals. */
export const fmtBf = (bf: number) => (Number.isNaN(bf) ? '—' : bf >= BF_LOCKED ? '∞' : bf > 100 ? '> 100' : bf.toFixed(2));
/** A duration in ms as seconds with 1 decimal ("3.2 s"). */
export const fmtSecs = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
