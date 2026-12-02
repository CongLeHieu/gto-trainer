import { describe, it, expect } from 'vitest';
import {
  icm, icmEquity, icmInputErrors, bubbleFactor, bubbleFactorMatrix, riskPremiumFromBf, icmReport,
  poolBuyIns, bountyBuyIns, paidOut, fieldGroups, fieldCount, EXACT_MAX_PLAYERS,
} from '../src/lib/icm';
import { generatePayouts, PAYOUT_CURVES } from '../src/lib/tournament';
import { rng } from '../src/lib/cards';
import { sum } from './helpers';

/** Brute-force Malmuth–Harville over every finishing order (test oracle only; n ≤ 7). */
function bruteForce(stacks: number[], payouts: number[]): number[] {
  const n = stacks.length;
  const eq = new Array(n).fill(0);
  const rec = (left: number[], place: number, prob: number) => {
    if (!left.length) return;
    const tot = left.reduce((a, i) => a + stacks[i], 0);
    for (const i of left) {
      const p = (prob * stacks[i]) / tot;
      eq[i] += p * (payouts[place] ?? 0);
      rec(left.filter((x) => x !== i), place + 1, p);
    }
  };
  rec([...Array(n).keys()], 0, 1);
  return eq;
}

const FT9 = [0.3, 0.2, 0.15, 0.1, 0.08, 0.06, 0.05, 0.03, 0.02, 0.01];
const close = (a: number[], b: number[], tol: number) => a.every((x, i) => Math.abs(x - b[i]) <= tol);

describe('icmEquity (exact Malmuth–Harville)', () => {
  it('textbook 3-way: 5000/3000/2000 with 50/30/20', () => {
    const eq = icmEquity([5000, 3000, 2000], [0.5, 0.3, 0.2]);
    // Hand-derived: P1 = .25 + .3·(.3·5/7 + .2·5/8) + .2·(1 − .5 − .3393) = 0.38393; exact values confirmed by two
    // independent oracles (QA B-2). Figures quoted elsewhere such as 0.3290 for P2 are NOT roundings of 0.3275.
    expect(eq[0]).toBeCloseTo(0.383929, 6);
    expect(eq[1]).toBeCloseTo(0.3275, 6);
    expect(eq[2]).toBeCloseTo(0.288571, 6);
  });

  it('matches brute-force permutations for random n ≤ 6 (and 7)', () => {
    const r = rng(42);
    for (let trial = 0; trial < 40; trial++) {
      const n = 2 + (trial % 6);
      const stacks = Array.from({ length: n }, () => 1 + Math.floor(r() * 100));
      const places = 1 + Math.floor(r() * (n + 2)); // fewer, equal or more places than players
      const raw = Array.from({ length: places }, () => r()).sort((a, b) => b - a);
      const payouts = raw.map((x) => x / sum(raw));
      expect(close(icmEquity(stacks, payouts), bruteForce(stacks, payouts.slice(0, n)), 1e-12), `${stacks} ${payouts}`).toBe(true);
    }
    const s7 = [12, 3, 7, 25, 9, 1, 14];
    expect(close(icmEquity(s7, FT9), bruteForce(s7, FT9), 1e-12)).toBe(true);
  });

  it('only payouts.slice(0, n) are used; sums to Σ payouts[0..n)', () => {
    const stacks = [10, 20, 30, 40];
    const eq = icmEquity(stacks, FT9);
    expect(sum(eq)).toBeCloseTo(sum(FT9.slice(0, 4)), 12);
    expect(icmEquity(stacks, FT9.slice(0, 4))).toEqual(eq);
  });

  it('symmetry: equal stacks → equal equity; permuting stacks permutes equity', () => {
    const eq = icmEquity([5, 5, 5, 5, 5], FT9);
    for (const x of eq) expect(x).toBeCloseTo(sum(FT9.slice(0, 5)) / 5, 12);
    const a = icmEquity([3, 9, 1, 6], FT9);
    const b = icmEquity([6, 1, 3, 9], FT9);
    expect(close([a[3], a[2], a[0], a[1]], b, 1e-14)).toBe(true);
  });

  it('scale invariant (chips vs bb) and monotonic in stack; concave vs chip share', () => {
    const stacks = [15, 30, 8, 22, 40, 12];
    expect(close(icmEquity(stacks, FT9), icmEquity(stacks.map((x) => x * 1000), FT9), 1e-12)).toBe(true);
    const eq = icmEquity(stacks, FT9);
    const order = stacks.map((_, i) => i).sort((x, y) => stacks[x] - stacks[y]);
    for (let k = 1; k < order.length; k++) expect(eq[order[k]]).toBeGreaterThan(eq[order[k - 1]]);
    // Increasing one stack (others fixed) increases that player's equity.
    expect(icmEquity([16, 30, 8, 22, 40, 12], FT9)[0]).toBeGreaterThan(eq[0]);
    // Chip leader's equity share < chip share, short stack's > chip share.
    const total = sum(stacks);
    const pool = sum(FT9.slice(0, 6));
    expect(eq[4] / pool).toBeLessThan(40 / total);
    expect(eq[2] / pool).toBeGreaterThan(8 / total);
  });

  it('winner-take-all = chip share; 2 players heads-up', () => {
    expect(close(icmEquity([1, 2, 7], [1]), [0.1, 0.2, 0.7], 1e-14)).toBe(true);
    expect(close(icmEquity([3, 1], [0.65, 0.35]), [0.75 * 0.65 + 0.25 * 0.35, 0.25 * 0.65 + 0.75 * 0.35], 1e-14)).toBe(true);
  });

  it('performance: n = 10 exact in < 50 ms', () => {
    const stacks = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
    icmEquity(stacks, FT9);
    const t = performance.now();
    const eq = icmEquity(stacks, FT9);
    expect(performance.now() - t).toBeLessThan(50);
    expect(sum(eq)).toBeCloseTo(1, 12);
  });

  it('exact up to EXACT_MAX_PLAYERS, Monte Carlo beyond', () => {
    expect(icm(Array(EXACT_MAX_PLAYERS).fill(1), FT9).method).toBe('exact');
    expect(icm(Array(EXACT_MAX_PLAYERS + 1).fill(1), FT9).method).toBe('montecarlo');
  });
});

describe('Monte Carlo engine', () => {
  it('n = 9: within 4 standard errors (and 0.002) of exact; seeded = reproducible', () => {
    const stacks = [5, 3, 2, 4, 6, 7, 8, 9, 1];
    const exact = icmEquity(stacks, FT9);
    const mc = icm(stacks, FT9, undefined, { method: 'montecarlo', samples: 50000, seed: 3 });
    expect(mc.method).toBe('montecarlo');
    expect(mc.stdErr).toBeGreaterThan(0);
    expect(mc.stdErr).toBeLessThan(0.001);
    for (let i = 0; i < 9; i++) expect(Math.abs(mc.equity[i] - exact[i])).toBeLessThan(Math.min(0.002, 4 * mc.stdErr + 1e-4));
    expect(icm(stacks, FT9, undefined, { method: 'montecarlo', samples: 50000, seed: 3 }).equity).toEqual(mc.equity);
  });

  it('large field (n = 300) sums to the paid pool and stays monotonic in stack on average', () => {
    const stacks = Array.from({ length: 300 }, (_, i) => 1 + (i % 30));
    const payouts = generatePayouts(1000, PAYOUT_CURVES.top15).slice(0, 45);
    const r = icm(stacks, payouts, undefined, { seed: 9 });
    expect(r.method).toBe('montecarlo');
    expect(sum(r.equity)).toBeCloseTo(sum(payouts), 9);
    const avg = (s: number) => sum(r.equity.filter((_, i) => stacks[i] === s)) / 10;
    expect(avg(30)).toBeGreaterThan(avg(15));
    expect(avg(15)).toBeGreaterThan(avg(1));
  });
});

describe('table + rest of the field', () => {
  const payouts = generatePayouts(1000, PAYOUT_CURVES.top15); // 150 paid
  const table = [40, 35, 30, 25, 20, 18, 15, 12, 5];

  it('field of identical stacks = explicit players with those stacks (exact)', () => {
    const r = icm([10, 30, 5], [0.5, 0.3, 0.2], { count: 3, stack: 20 });
    const explicit = icmEquity([10, 30, 5, 20, 20, 20], [0.5, 0.3, 0.2]);
    expect(r.method).toBe('exact');
    expect(close(r.equity, explicit.slice(0, 3), 1e-12)).toBe(true);
    expect(r.groupEach[0]).toBeCloseTo(explicit[3], 12);
  });

  it('bubble (151 left, 150 paid): totals and ordering', () => {
    const r = icm(table, payouts, { count: 142, stack: 25 });
    expect(r.method).toBe('exact');
    expect(sum(r.equity) + 142 * r.groupEach[0]).toBeCloseTo(sum(payouts), 9);
    for (let i = 1; i < table.length; i++) expect(r.equity[i]).toBeLessThan(r.equity[i - 1]);
  });

  it('merged-field approximation (over the state budget) stays close to exact', () => {
    const others = { count: 142, stack: 25 };
    const exact = icm(table, payouts, others);
    const approx = icm(table, payouts, others, { stateBudget: 1000 });
    expect(approx.method).toBe('merged');
    for (let i = 0; i < table.length; i++) expect(Math.abs(approx.equity[i] - exact.equity[i]) / exact.equity[i]).toBeLessThan(0.02);
    const bfExact = bubbleFactor(table, payouts, 8, 0, others);
    const bfApprox = bubbleFactor(table, payouts, 8, 0, others, { stateBudget: 1000 });
    expect(Math.abs(bfApprox - bfExact) / bfExact).toBeLessThan(0.03);
  });

  it('exact while the state count 2^t × min(m + 1, k) fits the budget, merged one state below', () => {
    for (const [m, states] of [[142, 512 * 143], [5000, 512 * 150]]) {
      const others = { count: m, stack: 25 };
      expect(icm(table, payouts, others, { stateBudget: states }).method).toBe('exact');
      expect(icm(table, payouts, others, { stateBudget: states - 1 }).method).toBe('merged');
    }
  });
});

describe('bubble factors', () => {
  const stacks = [5000, 3000, 2000];
  const payouts = [0.5, 0.3, 0.2];

  it('3-way textbook: definition by hand', () => {
    const base = icmEquity(stacks, payouts)[2];
    const win = icmEquity([3000, 3000, 4000], payouts)[2];
    const lose = 0.2; // the short stack busts → 3rd place
    expect(bubbleFactor(stacks, payouts, 2, 0)).toBeCloseTo((base - lose) / (win - base), 12);
  });

  it("chip leader's bubble factor < short stack's (both against each other)", () => {
    expect(bubbleFactor(stacks, payouts, 0, 2)).toBeLessThan(bubbleFactor(stacks, payouts, 2, 0));
    const t = [40, 35, 30, 25, 20, 18, 15, 12, 5];
    const m = bubbleFactorMatrix(t, FT9);
    expect(m.bf[0][8]).toBeLessThan(m.bf[8][0]);
    for (let i = 0; i < 9; i++) for (let j = 0; j < 9; j++) {
      if (i === j) expect(m.bf[i][j]).toBeNaN();
      else {
        expect(m.bf[i][j]).toBeGreaterThanOrEqual(1 - 1e-9); // ICM never rewards gambling with these payouts
        expect(m.bf[i][j]).toBeCloseTo(bubbleFactor(t, FT9, i, j), 12);
      }
    }
  });

  it('winner-take-all → BF = 1, risk premium 0', () => {
    expect(bubbleFactor([10, 20, 30], [1], 0, 1)).toBeCloseTo(1, 12);
    expect(riskPremiumFromBf(bubbleFactor([10, 20, 30], [1], 0, 1))).toBeCloseTo(0, 12);
  });

  it('risk premium = BF/(1+BF) − 0.5', () => {
    const bf = bubbleFactor(stacks, payouts, 2, 0);
    expect(riskPremiumFromBf(bf)).toBeCloseTo(bf / (1 + bf) - 0.5, 12);
    expect(riskPremiumFromBf(1)).toBe(0);
    expect(riskPremiumFromBf(Infinity)).toBe(0.5);
  });

  it('satellite bubble: extreme bubble factors for the medium stack', () => {
    // 4 left, 3 equal seats: the medium stack is nearly locked in, risking it against a big stack is terrible.
    const sat = [1 / 3, 1 / 3, 1 / 3];
    expect(bubbleFactor([100, 100, 30, 10], sat, 2, 0)).toBeGreaterThan(5);
    expect(bubbleFactor([100, 100, 30, 10], sat, 0, 2)).toBeGreaterThan(1.3);
  });

  it('rejects bad seat indices', () => {
    expect(() => bubbleFactor(stacks, payouts, 0, 0)).toThrow();
    expect(() => bubbleFactor(stacks, payouts, 0, 3)).toThrow();
  });

  it(`one table-size rule: at most ${EXACT_MAX_PLAYERS} seats for bubble factors and whenever there is a field`, () => {
    const big = Array(EXACT_MAX_PLAYERS + 1).fill(10);
    expect(() => bubbleFactor(big, payouts, 0, 1)).toThrow(`Bubble factor: tối đa ${EXACT_MAX_PLAYERS} người ở bàn`);
    expect(() => bubbleFactorMatrix(big, payouts)).toThrow(`Bubble factor: tối đa ${EXACT_MAX_PLAYERS} người ở bàn`);
    expect(() => icmReport({ stacks: big, payouts })).toThrow(`Bubble factor: tối đa ${EXACT_MAX_PLAYERS} người ở bàn`);
    expect(() => icm(big, payouts, { count: 1, stack: 10 })).toThrow(`Tối đa ${EXACT_MAX_PLAYERS} người ở bàn khi có người ngoài bàn`);
    expect(icm(big, payouts).method).toBe('montecarlo'); // plain lists: any size
  });
});

describe('validation, report, units', () => {
  it('rejects bad stacks / payouts with Vietnamese messages', () => {
    expect(icmInputErrors([10, 20], [0.6, 0.4])).toEqual([]);
    expect(icmInputErrors([10, 0], [0.6, 0.4]).join()).toMatch(/stack/);
    expect(icmInputErrors([10, -1], [0.6, 0.4]).length).toBe(1);
    expect(icmInputErrors([10, NaN], [0.6, 0.4]).length).toBe(1);
    expect(icmInputErrors([10, 20], [0.4, 0.6]).join()).toMatch(/giảm dần/);
    expect(icmInputErrors([10, 20], [0.7, 0.6]).join()).toMatch(/100%/);
    expect(icmInputErrors([10, 20], [0.5, -0.1]).length).toBe(1);
    expect(icmInputErrors([10], [1]).join()).toMatch(/2 người/);
    expect(icmInputErrors([10], [1], { count: 5, stack: 10 })).toEqual([]);
    expect(icmInputErrors([10], [1], { count: 5, stack: 0 }).length).toBe(1);
    expect(icmInputErrors([10], [1], { count: 1.5, stack: 3 }).join()).toMatch(/nguyên/);
    expect(icmInputErrors([10], [1], { count: 2_000_000, stack: 3 }).join()).toMatch(/tối đa/);
    expect(() => icmEquity([10, 0], [1])).toThrow(/stack/);
  });

  it('report: chip shares, equity, matrix', () => {
    const r = icmReport({ stacks: [10, 20, 30], payouts: [0.5, 0.3, 0.2], others: { count: 2, stack: 20 } });
    expect(sum(r.chipShare) + 2 * r.groupChipShare[0]).toBeCloseTo(1, 12);
    expect(r.chipShare[0]).toBeCloseTo(10 / 100, 12);
    expect(r.matrix.bf.length).toBe(3);
    expect(r.method).toBe('exact');
  });

  it('money units: non-bounty pool and bounty value in buy-ins', () => {
    expect(poolBuyIns(1000)).toBe(1000);
    expect(poolBuyIns(1000, 0.5)).toBe(500);
    expect(bountyBuyIns(2, 0.5)).toBe(1);
  });

  it('paidOut: money already paid to busted players (only places that exist in the field)', () => {
    const pay = [0.4, 0.25, 0.15, 0.1, 0.06, 0.04];
    expect(paidOut(pay, 10, 100)).toEqual({ players: 0, share: 0 }); // not yet in the money
    expect(paidOut(pay, 6, 100)).toEqual({ players: 0, share: 0 });
    const four = paidOut(pay, 4, 100); // places 5–6 paid out
    expect(four.players).toBe(2);
    expect(four.share).toBeCloseTo(0.1, 12);
    const small = paidOut(pay, 3, 5); // 5 entries: only 5 places exist
    expect(small.players).toBe(2);
    expect(small.share).toBeCloseTo(0.16, 12);
    expect(paidOut(pay, NaN, 100)).toEqual({ players: 0, share: 0 });
    expect(paidOut(pay, 2.5, 100)).toEqual({ players: 0, share: 0 });
  });

  it('fieldGroups drops empty groups; fieldCount ignores invalid counts', () => {
    const g = [{ count: 0, stack: NaN }, { count: 3, stack: 10 }, { count: 2, stack: 5 }];
    expect(fieldGroups(g)).toEqual([g[1], g[2]]);
    expect(fieldGroups({ count: 4, stack: 1 })).toEqual([{ count: 4, stack: 1 }]);
    expect(fieldGroups(undefined)).toEqual([]);
    expect(fieldCount(g)).toBe(5);
    expect(fieldCount([{ count: 1.5, stack: 1 }, { count: 2, stack: 1 }])).toBe(2);
  });
});
