// Unscaled frequency of each called-pot line: scaling to a top weight of 1 hides how rare it is.
import { readFileSync } from 'node:fs';
import { HAND_CLASSES } from '../../../src/lib/hands';
import { preflopGridUrl, preflopService } from '../../../src/lib/preflopService';
import { withTies } from '../../../src/lib/pushfoldMulti';
import { loadEquityMatrix } from '../../../src/lib/pushfold';
import matrixData from '../../../src/lib/equity-matrix.json';
import tieData from '../../../src/lib/equity-ties.json';
import { PF_GRID } from '../../../src/lib/preflopGrid';
import { calledPotChips } from '../../../src/lib/preflop';
const m = withTies(loadEquityMatrix(matrixData as any), tieData as any);
const svc = preflopService({ m, saveData: () => true, fetchFile: async (name: string) => JSON.parse(readFileSync(new URL(`../../../public${preflopGridUrl('/', name)}`, import.meta.url), 'utf8')) } as any);
console.log('grid', JSON.stringify({ s: PF_GRID.stacks, o: PF_GRID.opens, t: PF_GRID.tables }));
const L = ['UTG', 'UTG1', 'MP', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'];
const pct = (w: any) => (w as number[]).reduce((x, y, h) => x + y * HAND_CLASSES[h].combos.length, 0) / 13.26;
const f = (s: any, a: string) => { const i = s?.actions.indexOf(a) ?? -1; return i < 0 ? new Array(169).fill(0) : Array.from(s.freq[i] as number[]); };
const mul = (a: number[], b: number[]) => a.map((x, i) => x * b[i]);
for (const S of PF_GRID.stacks) for (const [k, j] of [[6, 8], [7, 8], [5, 6], [0, 8]]) {
  const g: any = { n: 9, stackBb: S, ante: { type: 'bb', amount: 1 }, openBb: 2.2 };
  const r: any = await svc.get(g, k), rr = r.raiseReach[j], tb = f(r.vsRaise[j], 'raise');
  const o3c = mul(rr, f(r.vs3bet[j], 'call')), o4 = mul(rr, f(r.vs3bet[j], 'raise')), c4 = mul(tb, f(r.vs4betRaise[j], 'call'));
  console.log(S, L[k], L[j], 'open', pct(rr).toFixed(1), '| 3bet', pct(tb).toFixed(2), 'top', Math.max(...tb).toFixed(2), 'jam', pct(f(r.vsRaise[j], 'allin')).toFixed(1), 'call', pct(f(r.vsRaise[j], 'call')).toFixed(1), '| call3b', pct(o3c).toFixed(2), 'top', Math.max(...o3c).toFixed(2), '| 4bet', pct(o4).toFixed(2), 'top', Math.max(...o4).toFixed(2), 'call4b', pct(c4).toFixed(2), 'top', Math.max(...c4).toFixed(2), '| 4bpot', !!calledPotChips(g, k, j, 'fourBetPot'));
}
