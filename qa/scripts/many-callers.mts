// Widths of the played-out push/fold nodes with few bb (B-136) against the reference of multicall-nash.mts: npx vite-node qa/scripts/many-callers.mts [stacks ...]
import { HAND_CLASSES } from '../../src/lib/hands';
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { rangeWidth } from '../../src/lib/shortRanges';
import { studyReport, type StudyNode } from '../../src/lib/study';
import { shippedTieMatrix } from '../../tests/helpers';
const m = shippedTieMatrix();
for (const S of (process.argv.slice(2).length ? process.argv.slice(2) : ['1.5', '2', '3', '4', '5', '6', '10']).map(Number)) {
  const g = { stacks: Array(8).fill(S), ante: { type: 'bb', amount: 1 }, mode: 'chipEV' } as never, res = solveMultiPushFold(m, g, { evs: true }), t = Date.now();
  const w = (node: StudyNode) => { const r = studyReport(m, g, res, node); return `${rangeWidth(r.freq).toFixed(0)}${r.many ? '' : 's'}`; };
  console.log(`${S}bb shove`, [0, 1, 2, 3, 4, 5, 6].map((p) => w({ action: 'open', hero: p, opener: p })).join(' '), '| call vs 0', [1, 2, 3, 4, 5, 6, 7].map((p) => w({ action: 'call', hero: p, opener: 0 })).join(' '), '| vs 5', [6, 7].map((p) => w({ action: 'call', hero: p, opener: 5 })).join(' '), `${((Date.now() - t) / 16).toFixed(0)}ms per node`);
}
const g = { stacks: Array(8).fill(3), ante: { type: 'bb', amount: 1 }, mode: 'chipEV' } as never, r = studyReport(m, g, solveMultiPushFold(m, g, { evs: true }), { action: 'open', hero: 0, opener: 0 });
console.log(['AA', 'TT', '22', 'A5o', 'KTo', 'T9s', '87s', '72o'].map((l) => { const h = HAND_CLASSES.findIndex((c) => c.label === l); return `${l} ${r.diffBb[h].toFixed(2)} eq ${(100 * r.equity[h]).toFixed(0)} called ${(100 * r.pCalled![h]).toFixed(0)}`; }).join(' | '));
