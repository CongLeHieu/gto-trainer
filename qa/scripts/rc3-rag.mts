// Is 43o dealt behind a UTG open at 25bb, and what does each action score? npx vite-node qa/scripts/rc3-rag.mts
import { readFileSync } from 'node:fs';
import { m, BB_ANTE } from '../../tests/helpers';
import { HAND_CLASSES } from '../../src/lib/hands';
import { PREFLOP_GRID_ID } from '../../src/lib/preflopGridId';
import { decodeOpener, evaluateDecoded, preflopGridRef, remapOpenerResult, PREFLOP_GRID_FINGERPRINT } from '../../src/lib/preflopGrid';
import { scorePreflop, dealable, usableReport } from '../../src/lib/drillPreflop';
import { preflopEquities } from '../../src/lib/preflopStudy';
for (const S of [15, 20, 25, 30]) for (const [k, hero] of [[0, 2], [0, 5], [6, 7]]) {
  const ref = preflopGridRef({ n: 8, stackBb: S, ante: { ...BB_ANTE }, openBb: 2, sbLimp: true } as never, k)!;
  const res: any = remapOpenerResult(evaluateDecoded(m, decodeOpener(JSON.parse(readFileSync(new URL(`../../public/preflop/${PREFLOP_GRID_ID}/${ref.file}.json`, import.meta.url), 'utf8')), ref.kFile, PREFLOP_GRID_FINGERPRINT)), 8);
  const u = usableReport(res, { kind: 'vsRaise', hero, opener: k } as never, (preflopEquities as any)(m, res)); if (!u) continue;
  for (const l of ['43o', '72o']) { const h = HAND_CLASSES.findIndex((c) => c.label === l); console.log(S, `seat ${hero} vs ${k}`, l, dealable(u.r, h) ? 'dealt' : 'not dealt', u.hard.includes(h) ? 'hard' : '', u.r.actions.map((a, i) => `${a} f${u.r.freq[i][h].toFixed(2)} ev${u.r.evVsFold[i][h].toFixed(2)} ${scorePreflop(u.r, h, i).grade}`).join(' | ')); }
}
