// Shared test helpers.
import { HAND_BY_LABEL, HAND_CLASSES, rangePercent } from '../src/lib/hands';
import { loadEquityMatrix } from '../src/lib/pushfold';
import { parsePayoutTable } from '../src/lib/tournament';
import matrixData from '../src/lib/equity-matrix.json';
import tieData from '../src/lib/equity-ties.json';
import { MultiGame, withTies } from '../src/lib/pushfoldMulti';

/** Grid index of a hand class label ("AKs"). */
export const idx = (l: string) => HAND_BY_LABEL.get(l)!.index;
/** Sorted labels of every class with a non-zero frequency. */
export const labels = (r: number[]) => HAND_CLASSES.filter((h) => r[h.index] > 0).map((h) => h.label).sort();
/** The precomputed matrix the app ships. */
export const shippedMatrix = () => loadEquityMatrix(matrixData);
/** The shipped matrix plus the shipped tie probabilities (what the multiway solver uses in the app). */
export const shippedTieMatrix = () => withTies(shippedMatrix(), tieData);

/** Multiway push/fold: BB ante of 1bb, a chipEV game with it, a range's percentage of hands. */
export const BB_ANTE = { type: 'bb' as const, amount: 1 };
export const chip = (stacks: number[], ante: MultiGame['ante'] = BB_ANTE): MultiGame => ({ stacks, ante, mode: 'chipEV' });
export const pct = (r: number[]) => rangePercent(r);

export const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
/** Rounds every entry to `d` decimals (stable comparisons of float tables). */
export const round = (a: number[], d = 6) => a.map((x) => +x.toFixed(d));
export const nonIncreasing = (a: number[]) => a.every((v, i) => i === 0 || v <= a[i - 1] + 1e-12);
/** A successful parsePayoutTable result (throws with the Vietnamese message otherwise). */
export const ok = (r: ReturnType<typeof parsePayoutTable>) => {
  if ('error' in r) throw new Error('unexpected parse error: ' + r.error);
  return r;
};
