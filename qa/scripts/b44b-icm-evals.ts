// B-44b reviewer: ICM utility calls of one getIcm-like request (chain + solve), and how many distinct stack multisets come
// only from the 3-bet / 4-bet-pot lotteries of branches that have no 3-bet / 4-bet to size (never read).
import { loadEquityMatrix } from '../../src/lib/pushfold';
import { withTies } from '../../src/lib/pushfoldMulti';
import matrixData from '../../src/lib/equity-matrix.json';
import tieData from '../../src/lib/equity-ties.json';
import { preflopSizes, resultProfile, solvePreflopOpener, PreflopGame } from '../../src/lib/preflop';
import { preflopFoldValue, preflopIcmGame, preflopIcmPayoff } from '../../src/lib/preflopIcm';
import { defaultPlayersLeft, defaultSettings } from '../../src/lib/tournament';
const m = withTies(loadEquityMatrix(matrixData as any), tieData as any);
const stack = Number(process.argv[2] ?? 30), n = Number(process.argv[3] ?? 9), k = Number(process.argv[4] ?? 6);
const s0 = { ...defaultSettings(), tableSize: n, stage: 'bubble' as const };
const s = { ...s0, playersLeft: defaultPlayersLeft(s0) };
const r = preflopIcmGame(s as any, stack); if (!('game' in r)) throw new Error(r.reason);
const g: PreflopGame = { n, stackBb: stack, ante: s.ante, openBb: s.open.openBb };
const base = preflopIcmPayoff(r.game);
const keys = new Map<string, Set<string>>();
let phase = 'x', calls = 0;
const key = (st: readonly number[]) => [...st].map((x) => Math.max(0, x)).sort((a, b) => a - b).map((x) => x.toFixed(9)).join(',');
// Per sub-game construction the util calls per branch are: sd ×3, srp ×2, tbp ×2, fbp ×2, uncontested ×3 (after uSteal [+ base]).
const pay = { ...base, util: (st: readonly number[], w?: number, l?: number) => { calls++; const kk = key(st); (keys.get(kk) ?? keys.set(kk, new Set()).get(kk)!).add(phase); return base.util(st, w, l); } };
const later = (j: number) => resultProfile(solvePreflopOpener(m, g, j));
const t0 = performance.now();
// Tag calls by position inside the sub-game construction (wrap preflopSubgame's ordering through a counter per sub-game is
// not exposed): approximate by solving with phase tags per call index modulo 12 after the first uSteal call.
let idx = -1;
const tagged = { ...pay, util: (st: readonly number[], w?: number, l?: number) => { idx++; const i = (idx - 1) % 12; phase = idx === 0 ? 'steal' : i < 3 ? 'sd' : i < 5 ? 'srp' : i < 7 ? 'tbp' : i < 9 ? 'fbp' : 'unc'; return pay.util(st, w, l); } };
// Each sub-game construction restarts the counter: wrap preflopFoldValue's per-opener calls.
const sizes = (j: number) => preflopSizes(g, j);
let v: any = null;
for (let j = n - 2; j >= k; j--) {
  idx = -1;
  if (j === n - 2) { /* walk value uses one call */ }
}
const fv = preflopFoldValue(m, g, k, later, { ...tagged, util: (st, w, l) => tagged.util(st, w, l) } as any);
const t1 = performance.now();
const res = solvePreflopOpener(m, g, k, { payoff: tagged as any, foldValue: fv });
const t2 = performance.now();
let onlyUnused = 0;
for (const [, ph] of keys) if ([...ph].every((p) => p === 'tbp' || p === 'fbp')) onlyUnused++;
const sz = sizes(k);
console.log(`${n}-max ${stack}bb k=${k}: util calls ${calls}, distinct multisets ${keys.size}, only from tbp/fbp lotteries ${onlyUnused}; fourBet sizes ${JSON.stringify(sz.fourBet)}; chain ${(t1 - t0).toFixed(0)}ms solve ${(t2 - t1).toFixed(0)}ms`);
void v; void res;
