// fixer P3-1a: writes tests/fixtures/p3-preflop-golden.json — solver output at a FIXED iteration count (target 0) of a
// few sub-games; tests/p3-fix.test.ts checks later solver versions against it. Written first from the solver before the
// F-6 speedups (simultaneous updates), then regenerated from the shipped alternating-update solver right before the
// P3-1a simplify refactor (which removed simultaneous updates). Regenerated deliberately in P3-1b for the QA dogfood
// 2026-12-10 P-1 fix (publishBestResponses): the strategies of every row with own reach ≥ PREFLOP_REACH_EPS were
// unchanged (≤ 5e-10, the fixture's rounding); rows below it became best responses, so the EVs of actions taken < 0.5%
// moved by up to 2.9bb (the bug), other EVs by ≤ 0.13bb through those rows (80-iteration 19bb case), and the
// exploitability fell in all four cases. Regenerated again in the P3-1b QA fix for P-4 (convergence slivers < 1% on an
// action > 0.05bb below the row's best set to 0 when the exploitability does not rise: frequencies moved by ≤ 0.01,
// only on those rows and their renormalization) and P-3 (shown open / vs-raise EVs with best-response continuations
// below PREFLOP_DISPLAY_EPS own reach). Regenerate only from a solver whose output is trusted.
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
