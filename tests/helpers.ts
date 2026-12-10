// Shared test helpers.
import { readFileSync } from 'node:fs';
import { HAND_BY_LABEL, HAND_CLASSES, rangePercent } from '../src/lib/hands';
import { loadEquityMatrix } from '../src/lib/pushfold';
import { parsePayoutTable } from '../src/lib/tournament';
import matrixData from '../src/lib/equity-matrix.json';
import tieData from '../src/lib/equity-ties.json';
import { MultiGame, solveMultiPushFold, withTies } from '../src/lib/pushfoldMulti';
import type { StudyChoice } from '../src/lib/study';
import { chartFileName, ChartFile, chartKey, decodeChartFile, NashChart, SHIPPED_SETUPS } from '../src/lib/nashChart';
import { heroNote, PreflopChoice, preflopNode, requestedHero } from '../src/lib/preflopStudy';

/** Grid index of a hand class label ("AKs"). */
export const idx = (l: string) => HAND_BY_LABEL.get(l)!.index;
/** Sorted labels of every class with a non-zero frequency. */
export const labels = (r: number[]) => HAND_CLASSES.filter((h) => r[h.index] > 0).map((h) => h.label).sort();
/** The precomputed matrix the app ships. */
export const shippedMatrix = () => loadEquityMatrix(matrixData);
/** The shipped matrix plus the shipped tie probabilities (what the multiway solver uses in the app). */
export const shippedTieMatrix = () => withTies(shippedMatrix(), tieData);

/** The shipped chart file (src/lib/nash-charts/*.json) of a SHIPPED_SETUPS key ("9|bb|1"), and its decoded chart. */
export const shippedChartFile = (key: string): ChartFile => {
  const s = SHIPPED_SETUPS.find((x) => chartKey(x) === key);
  if (!s) throw new Error(`not a shipped setup: ${key}`);
  return JSON.parse(readFileSync(new URL(`../src/lib/nash-charts/${chartFileName(s)}.json`, import.meta.url), 'utf8'));
};
export const shippedChart = (key: string): NashChart => decodeChartFile(shippedChartFile(key));
/**
 * A non-shipped chart for storage tests (B-19: shipped setups are never stored): the shipped 6-max BB-ante-1bb chart
 * relabelled to a BB ante of `amount` (default 0.5bb). Its numbers are not that setup's solution; only the key matters.
 */
export const nonShippedChart = (amount = 0.5): NashChart => ({ ...shippedChart('6|bb|1'), ante: { type: 'bb', amount } });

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

/** Study view (B-5) tests: the shipped tie matrix, no ante, a study choice (BTN open, 10bb chipEV) and a solve with EVs. */
export const m = shippedTieMatrix();
export const NO_ANTE = { type: 'none' as const, amount: 0 };
export const choice = (patch: Partial<StudyChoice> = {}): StudyChoice => ({
  mode: 'chipEV', stackSource: 'uniform', uniformBb: 10, pko: false, action: 'open', heroFromBb: 2, openerFromBb: 2, ...patch,
});
export const solve = (g: MultiGame) => solveMultiPushFold(m, g, { evs: true });

/** The Preflop Study hero note as PreflopStudy.tsx computes it (requested hero vs the node's hero). */
export const facingHeroNote = (n: number, c: Pick<PreflopChoice, 'kind' | 'heroFromBb' | 'openerFromBb'>, heroDefault: number) =>
  heroNote(n, c.kind, requestedHero(n, c, heroDefault), preflopNode(n, c, heroDefault).hero);
