// B-44b reviewer: the non-linear (ICM) code path with winner-take-all payoffs (ICM ≡ chipEV) must reproduce chipEV
// strategies AND EVs to round-off — a stricter version of the 0.002 test in tests/b44b-icm.test.ts. Also a 40–60bb
// game, where the 4-bet-to-size branch and stack-off lotteries (mix) are live.
import { loadEquityMatrix } from '../../src/lib/pushfold';
import { withTies } from '../../src/lib/pushfoldMulti';
import matrixData from '../../src/lib/equity-matrix.json';
import tieData from '../../src/lib/equity-ties.json';
import { resultProfile, solvePreflopOpener, PreflopGame } from '../../src/lib/preflop';
import { preflopFoldValue, preflopIcmPayoff } from '../../src/lib/preflopIcm';
const m = withTies(loadEquityMatrix(matrixData as any), tieData as any);
const cases: [PreflopGame, number][] = [
  [{ n: 6, stackBb: 20, ante: { type: 'bb', amount: 1 }, openBb: 2 }, 3],
  [{ n: 6, stackBb: 60, ante: { type: 'bb', amount: 1 }, openBb: 2.2 }, 2],
  [{ n: 9, stackBb: 40, ante: { type: 'bb', amount: 1 }, openBb: 2.2 }, 5],
];
for (const [g, k] of cases) {
  const icm: any = { stacks: Array(g.n).fill(g.stackBb), ante: g.ante, mode: 'icm', payouts: [1], field: [] };
  const pay = preflopIcmPayoff(icm);
  const fv = preflopFoldValue(m, g, k, (j) => resultProfile(solvePreflopOpener(m, g, j)), pay);
  const a = solvePreflopOpener(m, g, k, { payoff: pay, foldValue: fv, target: 0, maxIterations: 200 });
  const b = solvePreflopOpener(m, g, k, { target: 0, maxIterations: 200 });
  let df = 0, de = 0;
  const cmp = (x: any, y: any) => { if (!x || !y) return; x.freq.forEach((r: any, i: number) => r.forEach((f: number, h: number) => { df = Math.max(df, Math.abs(f - y.freq[i][h])); }));
    x.ev.forEach((r: any, i: number) => r.forEach((e: number, h: number) => { const d = Math.abs(e - y.ev[i][h]); if (Number.isFinite(d)) de = Math.max(de, d); })); };
  cmp(a.open, b.open);
  for (const key of ['vsJam', 'vsRaise', 'vs3bet', 'vs4bet', 'vsResponderJam', 'vs4betRaise', 'vs5bet']) (a as any)[key].forEach((s: any, j: number) => cmp(s, (b as any)[key][j]));
  console.log(`WTA n=${g.n} ${g.stackBb}bb k=${k} (200 it fixed): maxΔfreq ${df.toExponential(2)} maxΔev ${de.toExponential(2)} expl ${a.exploitability.toExponential(3)}/${b.exploitability.toExponential(3)} fv[k] ${fv[k].toFixed(6)}`);
}
