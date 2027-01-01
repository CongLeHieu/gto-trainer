// The settled ranges (settledRows) against the one-caller solution and the cut ones: npx vite-node qa/scripts/settled.mts
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { settledRows } from '../../src/lib/manyCallers';
import { rangeWidth, realStrategy } from '../../src/lib/shortRanges';
import { shippedTieMatrix } from '../../tests/helpers';
const m = shippedTieMatrix(), w = (x: number[]) => rangeWidth(x).toFixed(0), bb = { type: 'bb', amount: 1 } as const, none = { type: 'none', amount: 0 } as const;
const pko = { payouts: [.25, .18, .12, .1, .08, .07, .06, .05, .05, .04], field: [{ count: 20, stack: 5 }], mode: 'icm' };
const games: [string, number[], object, number[]][] = [
  ['3bb', Array(8).fill(3), {}, [0, 3, 5]], ['5bb', Array(8).fill(5), {}, [0, 3, 5]], ['7bb', Array(8).fill(7), {}, [0]], ['10bb', Array(8).fill(10), {}, [0]], ['3bb no ante', Array(8).fill(3), { ante: none }, [0, 3]],
  ['P-2', [5, 12, 3, 25, 6, 9], {}, [1]], ['P-3', [20, 20, 20, 3, 20, 20], {}, [1, 2]], ['P-4', Array(6).fill(3), { mode: 'icm', payouts: Array.from({ length: 30 }, (_, i) => (30 - i) / 465), field: [{ count: 30, stack: 20 }] }, [0, 3]],
  ['PKO 5bb', Array(8).fill(5), { ...pko, bounty: { units: Array(8).fill(1.4), share: .5, progressive: .5, buyIn: 1 / 200 } }, [0]],
];
for (const [name, stacks, more, openers] of games) {
  const g = { stacks, ante: bb, mode: 'chipEV', ...more } as never, res = solveMultiPushFold(m, g, { evs: false }), cut = realStrategy(g, res);
  for (const k of openers) {
    const t = Date.now(), s = settledRows(g, cut, k), ms = Date.now() - t, rows = (x: { push: number[]; call: number[][] }) => `${w(x.push)} | ${x.call.slice(k + 1).map(w).join(' ')}`;
    console.log(`${name} seat ${k}: one ${rows({ push: res.push[k], call: res.call[k] })}  cut ${rows({ push: cut.push[k], call: cut.call[k] })}  settled ${rows(s)}  ${ms}ms`);
  }
}
