// fixer P3-1a: writes tests/fixtures/p3-preflop-golden.json — solver output at a FIXED iteration count (target 0) of a
// few sub-games; tests/p3-fix.test.ts checks later solver versions against it. Written first from the solver before the
// F-6 speedups (simultaneous updates), then regenerated from the shipped alternating-update solver right before the
// P3-1a simplify refactor (which removed simultaneous updates). Regenerate only from a solver whose output is trusted.
// Usage: npx vite-node qa/scripts/fx-p3-golden.ts
import { writeFileSync } from 'node:fs';
import { shippedTieMatrix } from '../../tests/helpers';
import { PreflopNodeSolution, solvePreflopOpener } from '../../src/lib/preflop';
import { GOLDEN_CASES } from '../../tests/p3-golden-cases';
const m = shippedTieMatrix();
const q = (f: Float64Array) => Array.from(f, (x) => +x.toPrecision(9));
const pack = (s: PreflopNodeSolution | null, ev = true) => s && { actions: s.actions, freq: s.freq.map(q), ...(ev ? { ev: s.ev.map(q) } : {}) };
const out = GOLDEN_CASES.map(({ label, game, k, iterations }) => {
  const r = solvePreflopOpener(m, game, k, { target: 0, maxIterations: iterations });
  const j1 = k + 1, bb = game.n - 1;
  return { label, exploitability: r.exploitability, open: pack(r.open), vsRaiseBB: pack(r.vsRaise[bb]), vsRaiseNext: pack(r.vsRaise[j1], false), vs3betNext: pack(r.vs3bet[j1], false) };
});
writeFileSync(new URL('../../tests/fixtures/p3-preflop-golden.json', import.meta.url), JSON.stringify(out));
console.log('written', out.map((o) => `${o.label}: expl ${o.exploitability}`).join(' | '));
