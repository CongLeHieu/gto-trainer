// What the shipped preflop grid tells a player to do at a node after a cold call, hand by hand (npx vite-node qa/scripts/pfd-table.mts <stack>).
import { readFileSync } from 'node:fs';
import { m, BB_ANTE, idx } from '../../tests/helpers';
import { decodeOpener, evaluateDecoded, preflopGridRef, remapOpenerResult } from '../../src/lib/preflopGrid';
import { PREFLOP_GRID_FINGERPRINT } from '../../src/lib/preflopGrid';
import { callNode, preflopReport, summaryText, nodeTitle } from '../../src/lib/preflopStudy';
import { scorePreflop, actionLabels, dealable } from '../../src/lib/drillPreflop';
const S = +(process.argv[2] ?? 40), n = 8;
const game = { n, stackBb: S, ante: { ...BB_ANTE }, openBb: 2 };
const hands = 'AA KK QQ JJ AKs AKo AQs 77 22 A5s A2s KTs K7s Q8s J8s T8s 98s 87s 76s 65s 54s 97s 64s KQo KTo QTo JTo T9o A9o A5o 98o'.split(' ');
for (const [k, c] of [[0, 1], [2, 5], [4, 5]] as const) {
  const ref = preflopGridRef(game, k)!;
  const file = JSON.parse(readFileSync(new URL(`../../public/preflop/72c0d168d8/${ref.file}.json`, import.meta.url), 'utf8'));
  const res = remapOpenerResult(evaluateDecoded(m, decodeOpener(file, ref.kFile, PREFLOP_GRID_FINGERPRINT)), n);
  const r = preflopReport(res, callNode('vsCall', k, c, 7));
  const L = actionLabels(r);
  console.log(`\n${nodeTitle(r)}\n${summaryText(r)}`);
  for (const h of hands) {
    const i = idx(h);
    console.log(h.padEnd(4), dealable(r, i) ? 'dealt' : '  -  ', L.map((l, a) => `${l} ${(100 * r.freq[a][i]).toFixed(0)}% ${r.evVsFold[a][i].toFixed(2)} ${scorePreflop(r, i, a).grade}`).join(' | '));
  }
}
