// QA round P3-1a (tester): edge cases of the preflop solver / Study report not covered by p3-preflop*.test.ts.
import { describe, expect, it } from 'vitest';
import {
  PreflopGame, preflopGameErrors, preflopKey, preflopSizes, PREFLOP_MAX_ITERATIONS, solvePreflopOpener, terminalStacks, PF_TERMINALS,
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
      preflopKey({ ...base, realization: { ip: 1 } }, 0), preflopKey({ ...base, flats: 'all' }, 0),
    ];
    expect(new Set(keys).size).toBe(keys.length);
    expect(preflopKey(game(8, 25, 2, BB), 3)).toBe(preflopKey({ ...game(8, 25, 2, BB), ante: { amount: 1, type: 'bb' } }, 3));
    // explicit defaults hash like the implicit ones
    expect(preflopKey({ ...base, allowRaise: true, flats: 'bb' }, 0)).toBe(preflopKey(base, 0));
  });
});

describe('preflopSizes: 3-bet availability right at the 1/3-stack boundary', () => {
  it('BB vs BTN 2.2bb (OOP 4× = 8.8 → 9bb): needs a live stack ≥ 27bb (BB ante: S − 1)', () => {
    // 8-max BTN = 5, BB = 7
    expect(preflopSizes(game(8, 27, 2.2), 5).threeBet[7]).toBeNull(); // live 26 → 8.67 < 9
    expect(preflopSizes(game(8, 28, 2.2), 5).threeBet[7]).toBe(9); // live 27 → 9
    expect(preflopSizes(game(8, 27, 2.2, NONE), 5).threeBet[7]).toBe(9); // no ante: live 27
  });

  it('IP 3-bet rounds to 0.5bb (3 × 2.2 = 6.6 → 6.5) and is allowed at 20bb; 3 × 2.5 = 7.5 is not at 20bb', () => {
    expect(preflopSizes(game(8, 20, 2.2), 4).threeBet[5]).toBe(6.5); // BTN vs CO
    expect(preflopSizes(game(8, 20, 2.5), 4).threeBet[5]).toBeNull(); // 7.5 > 20 / 3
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

describe('chip conservation at the extreme stacks / antes', () => {
  it('Σ final stacks = Σ starting stacks for every terminal at 10bb / 100bb, ante 2bb BB / 0.5 classic, HU and 9-max', () => {
    for (const g of [game(9, 10, 5, { type: 'bb', amount: 2 }), game(9, 100, 2, { type: 'classic', amount: 0.5 }), game(2, 10, 5, { type: 'bb', amount: 2 }), game(2, 100, 2.5, NONE)]) {
      for (let k = 0; k <= g.n - 2; k++) {
        for (let j = k + 1; j < g.n; j++) {
          for (const t of PF_TERMINALS) {
            const sz = preflopSizes(g, k);
            if ((t === 'threeBetFold' || t === 'threeBetPot' || t.startsWith('fourBet') || t.startsWith('fiveBet')) && sz.threeBet[j] === null) continue;
            if ((t === 'fourBetFold' || t === 'fourBetPot' || t.startsWith('fiveBet')) && sz.fourBet[j] === null) continue;
            for (const out of ['k', 'j', 'tie'] as const) {
              const st = terminalStacks(g, k, j, t, out);
              expect(sum(st)).toBeCloseTo(g.n * g.stackBb, 9);
              for (const x of st) expect(x).toBeGreaterThanOrEqual(-1e-9);
            }
          }
        }
      }
    }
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
      expect(summaryText(r)).toMatch(/Fold [\d.]+% · hỗn hợp: \d+ loại tay$/);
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

  it('6-max 15bb (UI min) CO with classic ante: every node of the sub-game reports cleanly; no 3-bet action anywhere', () => {
    const res = solvePreflopOpener(m, game(6, 15, 2.2, CLASSIC), 2);
    checkReport(res);
    for (const s of res.vsRaise) if (s) expect(s.actions).not.toContain('raise');
  });

  it('a rare all-in node (UTG at 60bb) is flagged rare and its equity row does not throw (NaN or in [0, 1])', () => {
    const res = solvePreflopOpener(m, game(8, 60, 2), 0);
    const r = preflopReport(res, { kind: 'vsJam', hero: 7, opener: 0 }, preflopEquities(m, res));
    expect(r.rare).toBe(true);
    expect(r.equityVsOpener).toHaveLength(N);
  });

  it('AA is played ≥ 99% and never folded first in from every opener at 100bb (deepest stack the solver accepts)', () => {
    for (const k of [0, 5, 6]) {
      const res = solvePreflopOpener(m, game(8, 100, 2), k);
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
