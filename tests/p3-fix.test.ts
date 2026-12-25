// QA P3-1a fixes (B-42): request handling helpers, Study texts, best-response continuations.
import { describe, expect, it } from 'vitest';
import { HAND_CLASSES } from '../src/lib/hands';
import { PREFLOP_REACH_EPS, preflopKey, PreflopNodeSolution, solvePreflopOpener } from '../src/lib/preflop';
import { fmtEvBb, keepOpener, nodeTitle, preflopNode, preflopReport, shownEv, summaryText } from '../src/lib/preflopStudy';
import { m } from './helpers';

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
  const g = { n: 8, stackBb: 25, ante: { type: 'bb' as const, amount: 1 }, openBb: 2 };
  const r = solvePreflopOpener(m, g, 5); // BTN 25bb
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
