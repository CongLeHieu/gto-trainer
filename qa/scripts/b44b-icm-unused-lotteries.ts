// B-44b reviewer: ICM request cost (fold-value chain + solve) with the current preflop.ts vs a copy (/tmp/patchsrc) that
// skips the 3-bet / 4-bet-pot lotteries of branches without a 3-bet / 4-bet to size. Args: stack n k [patched].
import { loadEquityMatrix } from '../../src/lib/pushfold';
import { withTies } from '../../src/lib/pushfoldMulti';
import matrixData from '../../src/lib/equity-matrix.json';
import tieData from '../../src/lib/equity-ties.json';
import { defaultPlayersLeft, defaultSettings } from '../../src/lib/tournament';
const patched = process.argv[5] === 'patched';
const root = patched ? '/tmp/patchsrc/src/lib/' : '/home/user/gto-trainer/src/lib/';
const P = await import(root + 'preflop.ts'), I = await import(root + 'preflopIcm.ts');
const m = withTies(loadEquityMatrix(matrixData as any), tieData as any);
const stack = Number(process.argv[2] ?? 30), n = Number(process.argv[3] ?? 9), k = Number(process.argv[4] ?? 0);
const s0 = { ...defaultSettings(), tableSize: n, stage: 'bubble' as const };
const s = { ...s0, playersLeft: defaultPlayersLeft(s0) };
const r = I.preflopIcmGame(s as any, stack); if (!('game' in r)) throw new Error(r.reason);
const g = { n, stackBb: stack, ante: s.ante, openBb: s.open.openBb };
const later = new Map<number, any>();
for (let j = k + 1; j <= n - 2; j++) later.set(j, P.resultProfile(P.solvePreflopOpener(m, g, j)));
const base = I.preflopIcmPayoff(r.game);
const seen = new Set<string>(); let calls = 0;
const pay = { ...base, util: (st: readonly number[], w?: number, l?: number) => { calls++; seen.add([...st].map((x) => Math.max(0, x)).sort((a, b) => a - b).map((x) => x.toFixed(9)).join(',')); return base.util(st, w, l); } };
const t0 = performance.now();
const fv = I.preflopFoldValue(m, g, k, (j: number) => later.get(j), pay);
const t1 = performance.now();
const res = P.solvePreflopOpener(m, g, k, { payoff: pay, foldValue: fv });
const t2 = performance.now();
console.log(`${patched ? 'patched' : 'current'} ${n}-max ${stack}bb k=${k}: util calls ${calls}, distinct multisets ${seen.size}, chain ${(t1 - t0).toFixed(0)}ms, solve ${(t2 - t1).toFixed(0)}ms, open jam% ${(100 * res.open.freq[res.open.freq.length - 1].reduce((a: number, f: number) => a + f, 0) / 169).toFixed(3)}`);
