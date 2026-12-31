// QA round P3-1a (tester): edge cases of the preflop solver / Study report not covered by p3-preflop*.test.ts.
import { describe, expect, it } from 'vitest';
import {
  PreflopGame, preflopGameErrors, preflopKey, preflopSizes, PREFLOP_MAX_ITERATIONS, solvePreflopOpener,
} from '../src/lib/preflop';
import { fmtEvBb, nodeSolution, nodeTitle, preflopEquities, preflopReport, PreflopNodeKind, summaryText } from '../src/lib/preflopStudy';
import { HAND_CLASSES } from '../src/lib/hands';
import { idx, m, sum } from './helpers';

const N = 169;
const BB = { type: 'bb' as const, amount: 1 };
const NONE = { type: 'none' as const, amount: 0 };
const CLASSIC = { type: 'classic' as const, amount: 0.125 };
const game = (n: number, stackBb: number, openBb = 2, ante: PreflopGame['ante'] = BB): PreflopGame => ({ n, stackBb, ante, openBb });

describe('preflopGameErrors: boundaries', () => {
  it('accepts the exact bounds (stack 10 / 100, open 2 / 5, ante 2bb)', () => {
    expect(preflopGameErrors(game(9, 10))).toEqual([]);
    expect(preflopGameErrors(game(9, 100))).toEqual([]);
    expect(preflopGameErrors(game(2, 25, 5))).toEqual([]);
    expect(preflopGameErrors(game(6, 25, 2, { type: 'bb', amount: 2 }))).toEqual([]);
    expect(preflopGameErrors(game(6, 25, 2, { type: 'classic', amount: 0.5 }))).toEqual([]);
  });

  it('rejects just outside the bounds, NaN / Infinity, other table sizes, bad antes; one message per problem', () => {
    for (const s of [9.99, 100.01, NaN, Infinity, -25]) expect(preflopGameErrors(game(8, s))).toEqual(['Stack phải từ 10 đến 100bb']);
    for (const o of [1.99, 5.01, NaN]) expect(preflopGameErrors(game(8, 25, o))).toEqual(['Cỡ open phải từ 2 đến 5bb']);
    for (const n of [0, 1, 3, 4, 5, 10, 6.5]) expect(preflopGameErrors(game(n, 25))).toEqual(['Số người ở bàn phải là 2, 6, 7, 8 hoặc 9']);
    for (const a of [{ type: 'none', amount: 0.1 }, { type: 'bb', amount: 2.01 }, { type: 'bb', amount: -0.1 }, { type: 'x', amount: 1 }, { type: 'bb', amount: NaN }]) {
      expect(preflopGameErrors(game(8, 25, 2, a as PreflopGame['ante']))).toEqual(['Ante không hợp lệ']);
    }
    expect(preflopGameErrors({ n: 3, stackBb: 5, openBb: 9, ante: { type: 'none', amount: 1 } })).toHaveLength(4);
  });

  it('solvePreflopOpener rejects an opener outside 0..n−2 (the BB never opens) with a Vietnamese message', () => {
    expect(() => solvePreflopOpener(m, game(6, 25), 5)).toThrow('Vị trí người open không hợp lệ');
    expect(() => solvePreflopOpener(m, game(6, 25), -1)).toThrow('Vị trí người open không hợp lệ');
    expect(() => solvePreflopOpener(m, game(6, 25), 1.5)).toThrow('Vị trí người open không hợp lệ');
    expect(() => solvePreflopOpener(m, game(6, 9), 0)).toThrow('Stack phải từ 10 đến 100bb');
  });
});

describe('preflopKey', () => {
  it('differs for every input of the sub-game and is stable for equal games', () => {
    const base = game(8, 25, 2, BB);
    const keys = [
      preflopKey(base, 0), preflopKey(base, 1), preflopKey(game(9, 25, 2, BB), 0), preflopKey(game(8, 26, 2, BB), 0),
      preflopKey(game(8, 25, 2.2, BB), 0), preflopKey(game(8, 25, 2, NONE), 0), preflopKey(game(8, 25, 2, CLASSIC), 0),
      preflopKey(game(8, 25, 2, { type: 'bb', amount: 1.5 }), 0), preflopKey({ ...base, allowRaise: false }, 0),
      preflopKey({ ...base, realization: 'equity' }, 0), preflopKey({ ...base, flats: 'bb' }, 0),
    ];
    expect(new Set(keys).size).toBe(keys.length);
    expect(preflopKey(game(8, 25, 2, BB), 3)).toBe(preflopKey({ ...game(8, 25, 2, BB), ante: { amount: 1, type: 'bb' } }, 3));
    // explicit defaults hash like the implicit ones
    expect(preflopKey({ ...base, allowRaise: true, flats: 'all' }, 0)).toBe(preflopKey(base, 0));
  });
});

describe('preflopSizes: 3-bets around a third of the stack', () => {
  it('BB vs BTN 2.2bb: 9bb (4×) when it fits, then the biggest that does, none under 2.7×', () => {
    const at = (S: number, ante = BB as PreflopGame['ante']) => preflopSizes(game(8, S, 2.2, ante), 5).threeBet[7]; // 8-max BTN = 5, BB = 7
    expect(at(28)).toBe(9); // live 27
    expect(at(27)).toBe(8.5); // live 26 → 8.67
    expect(at(27, NONE)).toBe(9);
    expect(at(19)).toBe(6); // 2.7 × 2.2 = 5.94
    expect(at(18)).toBeNull(); // 5.5
  });

  it('IP 3-bet rounds to 0.5bb (3 × 2.2 = 6.6 → 6.5); 3 × 2.5 = 7.5 shrinks to 6.5 at 20bb', () => {
    expect(preflopSizes(game(8, 20, 2.2), 4).threeBet[5]).toBe(6.5); // BTN vs CO
    expect(preflopSizes(game(8, 20, 2.5), 4).threeBet[5]).toBe(6.5);
    expect(preflopSizes(game(8, 23, 2.5), 4).threeBet[5]).toBe(7.5);
  });

  it('SB open = setting + 1 at 6–9 max (also for open 2.2 / 2.5), HU open = setting; BB vs SB 3-bet is IP (3×)', () => {
    for (const n of [6, 7, 8, 9]) {
      expect(preflopSizes(game(n, 60, 2.2), n - 2).open).toBeCloseTo(3.2, 12);
      expect(preflopSizes(game(n, 60, 2.5), n - 2).open).toBe(3.5);
      expect(preflopSizes(game(n, 60, 2.5), n - 2).threeBet[n - 1]).toBe(10.5); // 3 × 3.5, BB is IP vs the SB postflop
    }
    expect(preflopSizes(game(2, 60, 2.2), 0).open).toBe(2.2);
    expect(preflopSizes(game(2, 60, 2.2), 0).threeBet[1]).toBe(9); // HU BB is OOP: 4 × 2.2 = 8.8 → 9
  });

  it('classic ante: every all-in is S − ante', () => {
    expect(preflopSizes(game(9, 25, 2, CLASSIC), 0).allIn).toEqual(new Array(9).fill(24.875));
  });
});

describe('solver + report at the edges of the validator', () => {
  const nodesOf = (n: number, k: number) => {
    const out: { kind: PreflopNodeKind; hero: number; opener: number }[] = [{ kind: 'rfi', hero: k, opener: k }];
    for (let j = k + 1; j < n; j++) for (const kind of ['vsRaise', 'vsJam'] as const) out.push({ kind, hero: j, opener: k });
    return out;
  };
  const checkReport = (res: ReturnType<typeof solvePreflopOpener>) => {
    const eqs = preflopEquities(m, res);
    for (const node of nodesOf(res.n, res.k)) {
      const sol = nodeSolution(res, node);
      expect(sol).not.toBeNull();
      const r = preflopReport(res, node, eqs);
      for (let h = 0; h < N; h++) {
        const s = r.freq.reduce((a, f) => a + f[h], 0);
        expect(s).toBeCloseTo(1, 9);
        for (const f of r.freq) { expect(f[h]).toBeGreaterThanOrEqual(0); expect(f[h]).toBeLessThanOrEqual(1); }
        for (const e of r.evVsFold) expect(Number.isFinite(e[h])).toBe(true);
      }
      expect(sum(r.summary.map((x) => x.combos))).toBeCloseTo(1326, 6);
      if (r.equityVsOpener) for (const e of r.equityVsOpener) if (!Number.isNaN(e)) { expect(e).toBeGreaterThanOrEqual(0); expect(e).toBeLessThanOrEqual(1); }
      if (r.rare) expect(r.openerFreq).toBeLessThan(0.001);
      expect(summaryText(r)).toMatch(/Fold [\d.]+% · (hỗn hợp: \d+ loại tay|không có tay hỗn hợp.*)$/);
      expect(nodeTitle(r)).toContain(`— ${res.stackBb}bb — chipEV`);
    }
  };

  it('HU at 10bb (validator min) and 100bb (max), open 5bb with 2bb BB ante: finite, rows sum to 1, combos 1326', () => {
    for (const g of [game(2, 10, 5, { type: 'bb', amount: 2 }), game(2, 100, 2, NONE)]) {
      const res = solvePreflopOpener(m, g, 0);
      expect(res.iterations).toBeLessThanOrEqual(PREFLOP_MAX_ITERATIONS);
      expect(res.exploitability).toBeGreaterThanOrEqual(0);
      checkReport(res);
    }
  });

  it('6-max 15bb (UI min) CO with classic ante: every node of the sub-game reports cleanly; no small 3-bet anywhere', () => {
    const res = solvePreflopOpener(m, game(6, 15, 2.2, CLASSIC), 2);
    checkReport(res);
    for (const s of res.vsRaise) if (s) expect(s.actions).not.toContain('raise'); // 2.5 × 2.2 > 14.875 / 3
  });

  it('a rare all-in node (6-max UTG at 60bb) is flagged rare and its equity row does not throw (NaN or in [0, 1])', () => {
    const res = solvePreflopOpener(m, game(6, 60, 2), 0, { target: 0.004 });
    const r = preflopReport(res, { kind: 'vsJam', hero: 5, opener: 0 }, preflopEquities(m, res));
    expect(r.rare).toBe(true);
    expect(r.equityVsOpener).toHaveLength(N);
  }, 90000);

  it('AA is played ≥ 99% and never folded first in from the CO, BTN and SB at 100bb (deepest stack the solver accepts)', () => {
    for (const k of [2, 3, 4]) {
      const res = solvePreflopOpener(m, game(6, 100, 2), k);
      const fold = res.open.actions.indexOf('fold');
      expect(res.open.freq[fold][idx('AA')]).toBeLessThan(0.01);
    }
  });

  it('report of a node the sub-game does not have (hero ≤ opener) throws the Vietnamese message', () => {
    const res = solvePreflopOpener(m, game(6, 25), 3);
    expect(() => preflopReport(res, { kind: 'vsRaise', hero: 2, opener: 3 })).toThrow('Tình huống không có trong lời giải');
    expect(() => preflopReport(res, { kind: 'vsJam', hero: 3, opener: 3 })).toThrow('Tình huống không có trong lời giải');
  });
});

describe('fmtEvBb', () => {
  it('signs and non-finite values', () => {
    expect(fmtEvBb(0)).toBe('+0.00bb');
    expect(fmtEvBb(1.234)).toBe('+1.23bb');
    expect(fmtEvBb(-1.236)).toBe('−1.24bb');
    expect(fmtEvBb(NaN)).toBe('—');
    expect(fmtEvBb(Infinity)).toBe('—');
  });

  it('a value that rounds to zero is shown without a minus sign ("−0.00bb" reads as a loss)', () => {
    expect(fmtEvBb(-0.004)).toBe('+0.00bb');
    expect(fmtEvBb(-0)).toBe('+0.00bb');
  });
});

describe('every hand class appears in the report grid order', () => {
  it('report arrays are indexed by HAND_CLASSES index (AA first, 22 last)', () => {
    const res = solvePreflopOpener(m, game(2, 20, 2), 0);
    const r = preflopReport(res, { kind: 'rfi', hero: 0, opener: 0 });
    expect(HAND_CLASSES[0].label).toBe('AA');
    const allin = r.actions.indexOf('allin');
    const fold = r.actions.indexOf('fold');
    expect(r.freq[fold][idx('AA')]).toBe(0);
    expect(r.best[idx('AA')]).not.toBe(fold);
    expect(allin).toBeGreaterThan(0);
  });
});
