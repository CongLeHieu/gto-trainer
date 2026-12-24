// poker-critic B-45: what the close-decision set (hardClassesPf) holds at a node: non-hard classes, and hard classes the
// solver plays purely (>= 99%) with the best action >= 0.15bb ahead of the second (i.e. "hard" only by HARD_BB width).
import { readFileSync } from 'node:fs';
import { loadEquityMatrix } from '../../../src/lib/pushfold';
import { withTies } from '../../../src/lib/pushfoldMulti';
import matrixData from '../../../src/lib/equity-matrix.json';
import tieData from '../../../src/lib/equity-ties.json';
import { preflopService } from '../../../src/lib/preflopService';
import { PREFLOP_GRID_ID } from '../../../src/lib/preflopGridId';
import { HAND_CLASSES } from '../../../src/lib/hands';
import { hardClassesPf, usableReport } from '../../../src/lib/drillPreflop';
const m = withTies(loadEquityMatrix(matrixData as any), tieData as any);
const DIR = new URL(`../../../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
const svc = preflopService({ m: m as any, fetchFile: async (n: string) => JSON.parse(readFileSync(new URL(`${n}.json`, DIR), 'utf8')), warn: () => undefined });
const [n, S, kind, hero, opener] = process.argv.slice(2);
(async () => {
  const res: any = await svc.get({ n: +n, stackBb: +S, ante: { type: 'bb', amount: 1 }, openBb: 2 }, +opener);
  const u = usableReport(res, { kind, hero: +hero, opener: +opener } as any, res.equities)!;
  const r = u.r, hard = new Set(u.hard);
  const C = HAND_CLASSES.map((h) => h.combos.length);
  let wH = 0, wT = 0, wPureFold = 0;
  const notHard: string[] = [], pureFoldHard: string[] = [];
  for (let h = 0; h < 169; h++) {
    wT += C[h];
    if (!hard.has(h)) { notHard.push(HAND_CLASSES[h].label); continue; }
    wH += C[h];
    const f = r.actions.indexOf('fold');
    if (r.freq[f][h] >= 0.99) { wPureFold += C[h]; pureFoldHard.push(`${HAND_CLASSES[h].label}(${r.evVsFold.map((e) => e[h].toFixed(2)).join('/')})`); }
  }
  console.log(`${r.labels[+hero]} ${kind} ${S}bb: hard ${hard.size} classes = ${(100 * wH / wT).toFixed(1)}% of combos; pure-fold hard ${(100 * wPureFold / wH).toFixed(1)}% of hard combos`);
  console.log('not hard:', notHard.join(' '));
  console.log('pure-fold hard sample:', pureFoldHard.slice(0, 25).join(' '));
})();
