// fixer P3-1a: converged alternating vs simultaneous CFR+ (range % per node, max EV difference of reached classes).
// Since the P3-1a simplify the shipped solver has no `updates` option: run against the solver of commit 3312f5e.
import { shippedTieMatrix } from '../../tests/helpers';
import { HAND_CLASSES } from '../../src/lib/hands';
import { PreflopGame, PreflopNodeSolution, solvePreflopOpener } from '../../src/lib/preflop';
const m = shippedTieMatrix();
const pct = (f: ArrayLike<number>) => (HAND_CLASSES.reduce((a, h) => a + f[h.index] * h.combos.length, 0) / 1326) * 100;
const target = Number(process.argv[2] ?? 0.002);
const cases: [string, PreflopGame, number][] = [
  ['8max 25bb UTG', { n: 8, stackBb: 25, ante: { type: 'bb', amount: 1 }, openBb: 2 }, 0],
  ['8max 25bb BTN', { n: 8, stackBb: 25, ante: { type: 'bb', amount: 1 }, openBb: 2 }, 5],
  ['9max 19bb classic UTG', { n: 9, stackBb: 19, ante: { type: 'classic', amount: 0.5 }, openBb: 2 }, 0],
  ['HU 40bb', { n: 2, stackBb: 40, ante: { type: 'bb', amount: 1 }, openBb: 2 }, 0],
];
for (const [l, g, k] of cases) {
  const a = solvePreflopOpener(m, g, k, { target });
  const s = solvePreflopOpener(m, g, k, { target, updates: 'simultaneous' });
  const cmp = (x: PreflopNodeSolution, y: PreflopNodeSolution) => {
    let dp = 0, dev = 0;
    x.freq.forEach((f, i) => { dp = Math.max(dp, Math.abs(pct(f) - pct(y.freq[i]))); });
    x.ev.forEach((e, i) => e.forEach((v, h) => { dev = Math.max(dev, Math.abs(v - y.ev[i][h])); }));
    return `range Δ ${dp.toFixed(2)} pts, EV Δ ${dev.toFixed(3)}`;
  };
  console.log(`${l}: it ${a.iterations} vs ${s.iterations}; open ${cmp(a.open, s.open)}; BB vsRaise ${cmp(a.vsRaise[g.n - 1]!, s.vsRaise[g.n - 1]!)}`);
}
// Detail: EV differences restricted to actions played ≥ 5% in both, and the worst unrestricted entry.
{
  const [l, g, k] = cases[0];
  const a = solvePreflopOpener(m, g, k, { target });
  const s = solvePreflopOpener(m, g, k, { target, updates: 'simultaneous' });
  for (const [name, x, y] of [['open', a.open, s.open], ['BB', a.vsRaise[g.n - 1]!, s.vsRaise[g.n - 1]!]] as const) {
    let worst = { d: 0, at: '' }, played = 0;
    x.ev.forEach((e, i) => e.forEach((v, h) => {
      const d = Math.abs(v - y.ev[i][h]);
      if (d > worst.d) worst = { d, at: `${HAND_CLASSES[h].label} ${x.actions[i]} ${v.toFixed(2)} vs ${y.ev[i][h].toFixed(2)} freq ${x.freq[i][h].toFixed(3)}/${y.freq[i][h].toFixed(3)}` };
      if (x.freq[i][h] >= 0.05 && y.freq[i][h] >= 0.05) played = Math.max(played, d);
    }));
    console.log(`${l} ${name}: worst ${worst.d.toFixed(3)} at ${worst.at}; played ≥ 5% max Δ ${played.toFixed(4)}`);
  }
}
