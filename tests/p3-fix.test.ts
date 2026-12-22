// QA P3-1a fixes (B-42): solver speedups proven against a golden output, realization model, request handling helpers.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HAND_CLASSES } from '../src/lib/hands';
import { PREFLOP_REACH_EPS, preflopKey, PreflopNodeSolution, solvePreflopOpener } from '../src/lib/preflop';
import { fmtEvBb, keepOpener, nodeTitle, preflopNode, preflopReport, shownEv, summaryText } from '../src/lib/preflopStudy';
import { GOLDEN_CASES, SIMREF_CASES } from './p3-golden-cases';
import { m } from './helpers';

interface Packed { actions: string[]; freq: number[][]; ev?: number[][] }
interface Golden { label: string; exploitability: number; open: Packed; vsRaiseBB: Packed; vsRaiseNext: Packed | null; vs3betNext: Packed | null }
const golden: Golden[] = JSON.parse(readFileSync(new URL('./fixtures/p3-preflop-golden.json', import.meta.url), 'utf8'));
/** Converged results of the removed simultaneous-update solver: range % per action, EV where it plays the action ≥ 5%. */
interface SimNode { actions: string[]; pct: number[]; ev: (number | null)[][] }
const simref: { label: string; iterations: number; open: SimNode; vsRaiseBB: SimNode; vsJamBB: SimNode }[] =
  JSON.parse(readFileSync(new URL('./fixtures/p3-preflop-simref.json', import.meta.url), 'utf8'));

/** Largest |difference| between a node and its golden copy (frequencies, and EVs when stored). */
function maxDiff(s: PreflopNodeSolution | null, g: Packed | null): { freq: number; ev: number } {
  expect(s === null).toBe(g === null);
  if (!s || !g) return { freq: 0, ev: 0 };
  expect(s.actions).toEqual(g.actions);
  let freq = 0, ev = 0;
  s.freq.forEach((f, a) => f.forEach((x, h) => { freq = Math.max(freq, Math.abs(x - g.freq[a][h])); }));
  if (g.ev) s.ev.forEach((f, a) => f.forEach((x, h) => { ev = Math.max(ev, Math.abs(x - g.ev![a][h])); }));
  return { freq, ev };
}

describe('preflop solver golden output (QA P3-1a F-6 / R-4; P3-1a simplify): same output at a fixed iteration count', () => {
  // The fixture is the output of the shipped (alternating-update) solver of the P3-1a QA round, written right before
  // the P3-1a simplify refactor (qa/scripts/fx-p3-golden.ts; the first fixture, from the simultaneous-update solver
  // before the F-6 speedups, is in git history), regenerated in P3-1b for the P-1 best-response continuations (only
  // rows below PREFLOP_REACH_EPS own reach changed; see the script) and again for the P3-1b QA P-3 / P-4 fixes. Refactors may only change floating-point rounding: frequencies within
  // 1e-8, EVs within 1e-6 bb (the fixture keeps 9 significant digits).
  for (const c of GOLDEN_CASES) {
    it(c.label, () => {
      const g = golden.find((x) => x.label === c.label)!;
      const r = solvePreflopOpener(m, c.game, c.k, { target: 0, maxIterations: c.iterations });
      expect(r.iterations).toBe(c.iterations);
      expect(Math.abs(r.exploitability - g.exploitability)).toBeLessThanOrEqual(1e-8);
      const j = c.k + 1, bb = c.game.n - 1;
      for (const [s, p] of [[r.open, g.open], [r.vsRaise[bb], g.vsRaiseBB], [r.vsRaise[j], g.vsRaiseNext], [r.vs3bet[j], g.vs3betNext]] as const) {
        const d = maxDiff(s, p);
        expect(d.freq).toBeLessThanOrEqual(1e-8);
        expect(d.ev).toBeLessThanOrEqual(1e-6);
      }
    }, 60000);
  }
});

describe('alternating updates (QA P3-1a R-4): same equilibrium as the simultaneous B-42 solver, in fewer iterations', () => {
  // The simultaneous-update solver was removed in the P3-1a simplify: its converged results (default target) are frozen in
  // tests/fixtures/p3-preflop-simref.json (qa/scripts/fx-p3-simref.ts, from commit 3312f5e).
  const pct = (f: ArrayLike<number>) => (HAND_CLASSES.reduce((a, h) => a + f[h.index] * h.combos.length, 0) / 1326) * 100;
  for (const c of SIMREF_CASES) {
    it(c.label, () => {
      const sim = simref.find((x) => x.label === c.label)!;
      const alt = solvePreflopOpener(m, c.game, c.k);
      expect(alt.converged).toBe(true);
      expect(alt.iterations).toBeLessThan(sim.iterations);
      // Both are within 0.002 bb of an equilibrium: every action's range within 1 point; the EVs of the actions both
      // play (≥ 5%) within 0.1 bb. (EVs of actions a class never takes depend on barely trained later nodes; facing
      // nodes the opener reaches with < 5% of hands are compared on ranges only: EVs conditional on so narrow a range
      // amplify the 0.002 bb tolerance, e.g. BB vs a 3.7% UTG raise at 19bb: KK jam 24.54 vs 24.71.)
      const reached = (a: string) => pct(alt.open.freq[alt.open.actions.indexOf(a as 'raise')]) >= 5;
      const bb = c.game.n - 1;
      const pairs = [[alt.open, sim.open, true], [alt.vsRaise[bb]!, sim.vsRaiseBB, reached('raise')], [alt.vsJam[bb]!, sim.vsJamBB, reached('allin')]] as const;
      for (const [x, y, evs] of pairs) {
        expect(x.actions).toEqual(y.actions);
        x.freq.forEach((f, a) => {
          expect(Math.abs(pct(f) - y.pct[a])).toBeLessThanOrEqual(1);
          if (evs) for (let h = 0; h < 169; h++) { const e = y.ev[a][h]; if (f[h] >= 0.05 && e !== null) expect(Math.abs(x.ev[a][h] - e)).toBeLessThanOrEqual(0.1); }
        });
      }
    }, 60000);
  }
});

describe('Study preflop: switching hero keeps the opener (QA P3-1a R-2)', () => {
  // 8-max: BB 0, SB 1, BTN 2, CO 3, HJ 4, LJ 5, UTG+1 6, UTG 7 (from the BB).
  const vsRaise = { kind: 'vsRaise' as const, openerFromBb: 7 }; // opener UTG
  it('BB → BTN / HJ with opener UTG: the opener (and so the sub-game key) is unchanged', () => {
    for (const hero of [2, 4, 1]) {
      expect(keepOpener(8, vsRaise, hero)).toBe(7);
      const node = preflopNode(8, { ...vsRaise, heroFromBb: hero, openerFromBb: keepOpener(8, vsRaise, hero) }, 5);
      expect(node.opener).toBe(0);
      const g = { n: 8, stackBb: 25, ante: { type: 'bb' as const, amount: 1 }, openBb: 2 };
      expect(preflopKey(g, node.opener)).toBe(preflopKey(g, 0));
    }
  });
  it('an opener that no longer acts before the new hero falls back to the default; RFI / default openers stay null', () => {
    expect(keepOpener(8, { kind: 'vsRaise', openerFromBb: 3 }, 3)).toBeNull(); // CO opener, hero CO
    expect(keepOpener(8, { kind: 'vsRaise', openerFromBb: 3 }, 4)).toBeNull(); // CO opener, hero HJ (acts before CO)
    expect(keepOpener(8, { kind: 'vsJam', openerFromBb: 3 }, 2)).toBe(3); // CO opener, hero BTN
    expect(keepOpener(8, { kind: 'rfi', openerFromBb: 7 }, 2)).toBeNull();
    expect(keepOpener(8, { kind: 'vsRaise', openerFromBb: null }, 0)).toBeNull();
  });
});

describe('Study preflop texts (QA P3-1a T-4 / P-8)', () => {
  it('EV differences that round to 0 show "+0.00bb" and are neither green nor red', () => {
    for (const x of [-0.004, -0.0049, -0, 0, 0.004]) {
      expect(fmtEvBb(x)).toBe('+0.00bb');
      expect(shownEv(x)).toBe(0);
      expect(Object.is(shownEv(x), -0)).toBe(false);
    }
    expect(fmtEvBb(-0.005)).toBe('−0.01bb');
    expect(shownEv(-0.006)).toBeLessThan(0);
  });
  it('RFI title says "open (RFI)", the summary counts hand classes ("loại tay")', () => {
    const res = solvePreflopOpener(m, { n: 6, stackBb: 30, ante: { type: 'bb', amount: 1 }, openBb: 2 }, 3, { maxIterations: 30 });
    const r = preflopReport(res, { kind: 'rfi', hero: 3, opener: 3 });
    expect(nodeTitle(r)).toBe('BTN open (RFI) — 30bb — chipEV');
    expect(summaryText(r)).toMatch(/· hỗn hợp: \d+ loại tay$/);
  });
});

describe('QA dogfood 2026-12-10 P-1: EVs of actions a class (almost) never takes use best-response continuations', () => {
  // The references were measured on the batch 1 model (no stack-off, no 4-bet to size; B-44 §9.2).
  const g = { n: 8, stackBb: 25, ante: { type: 'bb' as const, amount: 1 }, openBb: 2, fourBet: false, realization: { commitSpr: 0 } };
  const r = solvePreflopOpener(m, g, 5); // BTN 25bb
  const ix = (l: string) => HAND_CLASSES.find((h) => h.label === l)!.index;
  const raiseVsFold = (l: string) => r.open.ev[1][ix(l)] - r.open.ev[0][ix(l)];
  it('BTN 25bb raise EV vs fold: 54s −0.34, 65s −0.29, 32o −0.66 (best-response reference; the average continuation read −0.94 / −0.70 / −2.11)', () => {
    for (const [l, ref] of [['54s', -0.34], ['65s', -0.29], ['76s', -0.22], ['32o', -0.66], ['J3o', -0.28]] as const) {
      expect(r.open.freq[1][ix(l)]).toBeLessThan(PREFLOP_REACH_EPS);
      expect(Math.abs(raiseVsFold(l) - ref)).toBeLessThanOrEqual(0.01);
    }
  });
  it('every published continuation of a class below ε own reach is a pure best response (no EV loss), opener and 3-bettor', () => {
    let rows = 0;
    const check = (s: PreflopNodeSolution | null, own: ArrayLike<number>) => {
      if (!s) return;
      for (let h = 0; h < 169; h++) {
        if (!(own[h] < PREFLOP_REACH_EPS)) continue;
        const a = s.freq.findIndex((f) => f[h] === 1);
        expect(a).toBeGreaterThanOrEqual(0);
        expect(Math.max(...s.ev.map((e) => e[h])) - s.ev[a][h]).toBeLessThanOrEqual(1e-9);
        rows++;
      }
    };
    for (let j = 6; j < 8; j++) {
      check(r.vs3bet[j], r.open.freq[1]);
      check(r.vsResponderJam[j], r.open.freq[1]);
      const v = r.vsRaise[j]!;
      check(r.vs4bet[j], v.freq[v.actions.indexOf('raise')] ?? new Float64Array(169).fill(1));
    }
    expect(rows).toBeGreaterThan(300);
    expect(r.converged).toBe(true);
  });
});
