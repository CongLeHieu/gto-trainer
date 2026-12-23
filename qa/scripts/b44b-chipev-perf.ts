// B-44b reviewer: chipEV solve time, old (origin/main at /tmp/oldsrc) vs new, interleaved, median of 3.
import { loadEquityMatrix } from '../../src/lib/pushfold';
import { withTies } from '../../src/lib/pushfoldMulti';
import matrixData from '../../src/lib/equity-matrix.json';
import tieData from '../../src/lib/equity-ties.json';
import * as NEW from '../../src/lib/preflop';
// @ts-ignore
import * as OLD from '/tmp/oldsrc/src/lib/preflop';
const m = withTies(loadEquityMatrix(matrixData as any), tieData as any);
const g: any = { n: 9, stackBb: 40, ante: { type: 'bb', amount: 1 }, openBb: 2.2 };
const g2: any = { n: 8, stackBb: 60, ante: { type: 'classic', amount: 0.125 }, openBb: 2.2 };
for (const G of [g, g2]) {
  const to: number[] = [], tn: number[] = [];
  for (let r = 0; r < 4; r++) {
    for (const [mod, arr] of (r % 2 ? [[NEW, tn], [OLD, to]] : [[OLD, to], [NEW, tn]]) as any) {
      const t = performance.now(); mod.solvePreflopOpener(m, G, 0, { maxIterations: 300, target: 0 }); arr.push(performance.now() - t);
    }
  }
  const med = (a: number[]) => a.slice(1).sort((x, y) => x - y)[1].toFixed(0);
  console.log(`n=${G.n} ${G.stackBb}bb k=0 300 it: old ${to.map((x) => x.toFixed(0))} new ${tn.map((x) => x.toFixed(0))} median(old) ${med(to)} median(new) ${med(tn)}`);
}
