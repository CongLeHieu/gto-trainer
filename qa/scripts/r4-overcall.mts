// Realism 4, R-4: what an overcall is worth by hand, beside how often the solution calls the shove alone.
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { shippedTieMatrix } from '../../tests/helpers';
import { overcallEv } from '../../src/lib/overcall';
import { resolveHand } from '../../src/lib/tourneyRun';
import { HAND_CLASSES } from '../../src/lib/hands';
const m = shippedTieMatrix();
function mk(stacks: number[], opener: number, callers: number[], hero: number, icm = false) {
  const game: any = { stacks, ante: { type: 'bb', amount: 1 }, mode: icm ? 'icm' : 'chipEV', ...(icm ? { payouts: [0.5, 0.3, 0.2] } : {}) };
  const s: any = solveMultiPushFold(m, game, {});
  const AA = HAND_CLASSES.findIndex((h) => h.label === 'AA'), low = HAND_CLASSES.findIndex((h) => h.label === '72o');
  const n = stacks.length, inn = [opener, ...callers];
  const plan = (cls: number): any => ({ no: 1, seat: stacks.map((_, i) => i), heroPos: hero, labels: [], stacks, game, cards: stacks.map((_, p) => p === hero ? HAND_CLASSES[cls].combos[0] : [0, 1]), board: [], cls: stacks.map((_, p) => p === hero ? cls : inn.includes(p) ? AA : low), u: stacks.map((_, p) => inn.includes(p) ? 0 : 0.999999), left: n, settings: {} });
  let t = Date.now(), k = 0;
  const bad: string[] = [], missed: string[] = [];
  for (let c = 0; c < 169; c++) {
    const p = plan(c), st = resolveHand(p, s); if (!st.stop) { console.log('no stop'); return; }
    const f = s.call[opener][hero][c], label = HAND_CLASSES[c].label; if (f < 0.5 && c % 3) continue;
    const r = overcallEv(p, s, st, 3000)!; k++;
    if (f >= 0.5 && r.diff < 0) bad.push(`${label} ${r.diff.toFixed(1)}`);
    if (f < 0.5 && r.diff > 0.2) missed.push(`${label} ${r.diff.toFixed(1)}`);
    if (c === AA) console.log(stacks.join(' '), 'op', opener, 'call', callers, 'hero', hero, 'toCall', st.toCall, 'pot', st.pot, icm ? 'icm' : '');
  }
  console.log(`  calls alone ${s.call[opener][hero].filter((x: number) => x >= 0.5).length} classes; of them losing overcalls: ${bad.join(', ')} | winning, not a call alone: ${missed.join(', ')} ${((Date.now() - t) / k).toFixed(0)}ms`);
}
const ten = Array(6).fill(10);
const jobs = [() => mk(ten, 2, [3], 5), () => mk(ten, 0, [2], 4), () => mk([10, 10, 5, 10, 10, 10], 2, [3], 4), () => mk([12, 9, 7, 15, 11, 20], 2, [3], 5), () => mk(ten, 2, [3], 5, true), () => mk(ten, 1, [2, 3], 5)];
for (const [i, job] of jobs.entries()) if (process.argv[2] === undefined || +process.argv[2] === i) job();
