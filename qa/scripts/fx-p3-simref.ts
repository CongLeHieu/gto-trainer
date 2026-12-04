// P3-1a simplify: writes tests/fixtures/p3-preflop-simref.json — the converged results (default target) of the
// simultaneous-update preflop solver (B-42 order), removed from src/lib/preflop.ts in the P3-1a simplify. The R-4 test
// (tests/p3-fix.test.ts) compares the shipped alternating-update solver against it. Per case and compared node: range %
// per action and, for classes the simultaneous solver plays an action ≥ 5%, that action's EV (else null).
// Usage (needs the solver of commit 3312f5e):
//   git show 3312f5e:src/lib/preflop.ts > src/lib/_preflop_sim.ts && npx vite-node qa/scripts/fx-p3-simref.ts && rm src/lib/_preflop_sim.ts
import { writeFileSync } from 'node:fs';
import { shippedTieMatrix } from '../../tests/helpers';
// @ts-expect-error temporary copy of the old solver (see Usage)
import { solvePreflopOpener } from '../../src/lib/_preflop_sim';
import { HAND_CLASSES } from '../../src/lib/hands';
import { SIMREF_CASES } from '../../tests/p3-golden-cases';
const m = shippedTieMatrix();
const pct = (f: ArrayLike<number>) => (HAND_CLASSES.reduce((a, h) => a + f[h.index] * h.combos.length, 0) / 1326) * 100;
type Node = { actions: string[]; freq: Float64Array[]; ev: Float64Array[] };
const pack = (s: Node) => ({
  actions: s.actions, pct: s.freq.map(pct),
  ev: s.freq.map((f, a) => Array.from(f, (x, h) => (x >= 0.05 ? +s.ev[a][h].toPrecision(9) : null))),
});
const out = SIMREF_CASES.map(({ label, game, k }) => {
  const r = solvePreflopOpener(m, game, k, { updates: 'simultaneous' });
  const bb = game.n - 1;
  return { label, iterations: r.iterations, open: pack(r.open), vsRaiseBB: pack(r.vsRaise[bb]), vsJamBB: pack(r.vsJam[bb]) };
});
writeFileSync(new URL('../../tests/fixtures/p3-preflop-simref.json', import.meta.url), JSON.stringify(out));
console.log('written', out.map((o) => `${o.label}: ${o.iterations} iterations`).join(' | '));
