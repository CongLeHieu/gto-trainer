// B-46 review: chip conservation of the limp line, sameSolution on old records, solve time around a limp solve.
// Usage: npx vite-node qa/scripts/b46-review-probe.mts
import { withTies } from '../../src/lib/chips';
import { loadEquityMatrix } from '../../src/lib/pushfold';
import a from '../../src/lib/equity-matrix.json';
import b from '../../src/lib/equity-ties.json';
import { solvePreflopOpener } from '../../src/lib/preflop';
import { HAND_CLASSES } from '../../src/lib/hands';
import { sameSolution, pfdReplay, readPfdDecision } from '../../src/lib/drillPreflopHistory';
import { defaultSettings } from '../../src/lib/tournament';
const m = withTies(loadEquityMatrix(a as any), b as any);
const C = HAND_CLASSES.map((h) => h.combos.length);
// disjoint combo pairs per class pair
const W = HAND_CLASSES.map((h) => HAND_CLASSES.map((x) => { let c = 0; for (const p of h.combos) for (const q of x.combos) if (!p.some((z: number) => q.includes(z))) c++; return c; }));
for (const [n, S] of [[2, 25], [2, 10], [8, 25]]) {
  const g: any = { n, stackBb: S, ante: { type: 'bb', amount: 1 }, openBb: 2, sbLimp: true }, k = n - 2, j = n - 1;
  const r: any = solvePreflopOpener(m, g, k, { target: 0.0005, maxIterations: 6000 });
  const L = r.open.freq[1]; let sb = 0, bb = 0, t = 0;
  for (let h = 0; h < 169; h++) for (let x = 0; x < 169; x++) {
    const q = W[h][x] * L[h]; t += q; sb += q * r.open.ev[1][h];
    let e = 0; r.vsLimp[j].actions.forEach((_: any, i: number) => (e += r.vsLimp[j].freq[i][x] * r.vsLimp[j].ev[i][x])); bb += q * e;
  }
  console.log(`n${n} ${S}bb: SB ${(sb / t).toFixed(4)} + BB ${(bb / t).toFixed(4)} = ${((sb + bb) / t).toFixed(4)} (chips of the two seats: ${n === 2 ? 2 * S : 2 * S})  expl ${r.exploitability.toFixed(5)}`);
}
const time = (limp: boolean) => { const t0 = performance.now(); solvePreflopOpener(m, { n: 2, stackBb: 25, ante: { type: 'bb', amount: 1 }, openBb: 2, sbLimp: limp } as any, 0, { target: 0, maxIterations: 400 }); return Math.round(performance.now() - t0); };
console.log('ms/400 it raise-only', time(false), time(false), 'limp', time(true), time(true), 'raise-only again', time(false), time(false));
const now = defaultSettings();
const old: any = { session_id: 's', created_at: '2026-12-01T00:00:00Z', node: 'rfi', stack_bb: 25, model: 'chipEV', hand: 'AKs', action: 'raise', best: 'raise', grade: 'best', ev_loss_bb: 0, stake_bb: 1,
  spot: { n: now.tableSize, hero: 0, opener: 0, ante: now.ante, openBb: now.open.openBb, title: 't', act: 'a', bestAct: 'a' } };
const rec = readPfdDecision(old)!;
console.log('settings SB:', now.open.sb, '| old UTG record valid:', !!rec, '| Study link shown:', sameSolution(pfdReplay(now, rec).settings, now, 'chipEV'));
