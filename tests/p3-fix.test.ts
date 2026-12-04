// QA P3-1a fixes (B-42): solver speedups proven against a golden output, realization model, request handling helpers.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HAND_CLASSES } from '../src/lib/hands';
import { PreflopGame, preflopKey, PreflopNodeSolution, solvePreflopOpener } from '../src/lib/preflop';
import { fmtEvBb, keepOpener, nodeTitle, preflopNode, preflopReport, shownEv, summaryText } from '../src/lib/preflopStudy';
import { GOLDEN_CASES } from './p3-golden-cases';
import { m } from './helpers';

interface Packed { actions: string[]; freq: number[][]; ev?: number[][] }
interface Golden { label: string; exploitability: number; open: Packed; vsRaiseBB: Packed; vsRaiseNext: Packed | null; vs3betNext: Packed | null }
const golden: Golden[] = JSON.parse(readFileSync(new URL('./fixtures/p3-preflop-golden.json', import.meta.url), 'utf8'));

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

describe('preflop solver speedups (QA P3-1a F-6 / R-4): same output as before at a fixed iteration count', () => {
  // The fixture was written by the (simultaneous-update) solver BEFORE the speedups (qa/scripts/fx-p3-golden.ts). Fused / derived sums only
  // change floating-point rounding: frequencies within 1e-8, EVs within 1e-6 bb (the fixture keeps 9 significant digits).
  for (const c of GOLDEN_CASES) {
    it(c.label, () => {
      const g = golden.find((x) => x.label === c.label)!;
      const r = solvePreflopOpener(m, c.game, c.k, { target: 0, maxIterations: c.iterations, updates: 'simultaneous' });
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
  const pct = (f: ArrayLike<number>) => (HAND_CLASSES.reduce((a, h) => a + f[h.index] * h.combos.length, 0) / 1326) * 100;
  const cases: [string, PreflopGame, number][] = [
    ['8-max 25bb BTN', { n: 8, stackBb: 25, ante: { type: 'bb', amount: 1 }, openBb: 2 }, 5],
    ['HU 40bb', { n: 2, stackBb: 40, ante: { type: 'bb', amount: 1 }, openBb: 2 }, 0],
    ['9-max 19bb classic 0.5 UTG (the R-4 worst case)', { n: 9, stackBb: 19, ante: { type: 'classic', amount: 0.5 }, openBb: 2 }, 0],
  ];
  for (const [label, g, k] of cases) {
    it(label, () => {
      const alt = solvePreflopOpener(m, g, k);
      const sim = solvePreflopOpener(m, g, k, { updates: 'simultaneous' });
      expect(alt.converged && sim.converged).toBe(true);
      expect(alt.iterations).toBeLessThan(sim.iterations);
      // Both are within 0.002 bb of an equilibrium: every action's range within 1 point; the EVs of the actions both
      // play (≥ 5%) within 0.1 bb. (EVs of actions a class never takes depend on barely trained later nodes; facing
      // nodes the opener reaches with < 5% of hands are compared on ranges only: EVs conditional on so narrow a range
      // amplify the 0.002 bb tolerance, e.g. BB vs a 3.7% UTG raise at 19bb: KK jam 24.54 vs 24.71.)
      const reached = (a: string) => pct(alt.open.freq[alt.open.actions.indexOf(a as 'raise')]) >= 5;
      const pairs = [[alt.open, sim.open, true], [alt.vsRaise[g.n - 1]!, sim.vsRaise[g.n - 1]!, reached('raise')], [alt.vsJam[g.n - 1]!, sim.vsJam[g.n - 1]!, reached('allin')]] as const;
      for (const [x, y, evs] of pairs) {
        x.freq.forEach((f, a) => {
          expect(Math.abs(pct(f) - pct(y.freq[a]))).toBeLessThanOrEqual(1);
          if (evs) for (let h = 0; h < 169; h++) if (f[h] >= 0.05 && y.freq[a][h] >= 0.05) expect(Math.abs(x.ev[a][h] - y.ev[a][h])).toBeLessThanOrEqual(0.1);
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
    const r = preflopReport(null, res, { kind: 'rfi', hero: 3, opener: 3 });
    expect(nodeTitle(r)).toBe('BTN open (RFI) — 30bb — chipEV');
    expect(summaryText(r)).toMatch(/· hỗn hợp: \d+ loại tay$/);
  });
});
