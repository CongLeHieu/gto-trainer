// Calls of a short shove with a bounty: against the chip-only shove range (as "Stack lệch" does) and in the push/fold equilibrium with the same bounty. npx vite-node qa/scripts/poker-uneven-bounty-eq.mts
import { HAND_CLASSES, rangePercent } from '../../src/lib/hands';
import { solveMultiPushFold, type MultiGame } from '../../src/lib/pushfoldMulti';
import { shippedTieMatrix } from '../../tests/helpers';
const m = shippedTieMatrix(), N = 30;
for (const [k, short] of [[2, 12], [4, 12], [5, 12], [4, 8]] as const) for (const bb of [0, 4.4, 11.3]) {
  const stacks = Array(8).fill(N); stacks[k] = short;
  const g: MultiGame = { stacks, ante: { type: 'bb', amount: 1 }, mode: 'chipEV', bounty: { units: Array(8).fill(1), share: 1, progressive: 0, buyIn: bb } };
  const r = solveMultiPushFold(m, g, { fromSeat: k });
  console.log(`seat ${k} shoves ${short}bb, bounty ${bb}bb: shove ${rangePercent(r.push[k]).toFixed(1)}%`, r.call[k].map((c, j) => (j > k ? `${r.labels[j]} ${rangePercent(c).toFixed(1)}%` : '')).filter(Boolean).join(' '));
}
