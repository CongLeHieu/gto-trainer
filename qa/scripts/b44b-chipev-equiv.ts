// B-44b reviewer: old (origin/main, exported to /tmp/oldsrc) vs new preflop solver in chipEV — strategy / EV / iteration diffs.
import { loadEquityMatrix } from '../../src/lib/pushfold';
import { withTies } from '../../src/lib/pushfoldMulti';
import matrixData from '../../src/lib/equity-matrix.json';
import tieData from '../../src/lib/equity-ties.json';
import * as NEW from '../../src/lib/preflop';
// @ts-ignore
import * as OLD from '/tmp/oldsrc/src/lib/preflop';
const m = withTies(loadEquityMatrix(matrixData as any), tieData as any);
const games: any[] = [
  { n: 6, stackBb: 20, ante: { type: 'bb', amount: 1 }, openBb: 2 },
  { n: 9, stackBb: 40, ante: { type: 'bb', amount: 1 }, openBb: 2.2 },
  { n: 8, stackBb: 60, ante: { type: 'classic', amount: 0.125 }, openBb: 2.2 },
];
for (const g of games) for (const k of [0, g.n - 3, g.n - 2]) {
  const t0 = performance.now(); const a = OLD.solvePreflopOpener(m, g, k); const t1 = performance.now();
  const b = NEW.solvePreflopOpener(m, g, k); const t2 = performance.now();
  let df = 0, de = 0;
  const cmp = (x: any, y: any) => { if (!x || !y) return; x.freq.forEach((r: any, i: number) => r.forEach((f: number, h: number) => { df = Math.max(df, Math.abs(f - y.freq[i][h])); }));
    x.ev.forEach((r: any, i: number) => r.forEach((e: number, h: number) => { const d = Math.abs(e - y.ev[i][h]); if (Number.isFinite(d)) de = Math.max(de, d); })); };
  cmp(a.open, b.open);
  for (const key of ['vsJam', 'vsRaise', 'vs3bet', 'vs4bet', 'vsResponderJam', 'vs4betRaise', 'vs5bet']) (a as any)[key].forEach((s: any, j: number) => cmp(s, (b as any)[key][j]));
  console.log(`n=${g.n} ${g.stackBb}bb k=${k}: it ${a.iterations}/${b.iterations} expl ${a.exploitability.toExponential(3)}/${b.exploitability.toExponential(3)} maxΔfreq ${df.toExponential(2)} maxΔev ${de.toExponential(2)} ms old ${(t1 - t0).toFixed(0)} new ${(t2 - t1).toFixed(0)}`);
}
