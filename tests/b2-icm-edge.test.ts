// QA round B-2 (tester): ICM edge cases not covered by tests/icm.test.ts.
import { describe, it, expect } from 'vitest';
import {
  icm, icmEquity, icmInputErrors, bubbleFactor, bubbleFactorMatrix, icmReport, riskPremiumFromBf, EXACT_MAX_PLAYERS,
} from '../src/lib/icm';
import { generatePayouts, PAYOUT_CURVES, satellitePayouts, sitePreset, withEventType, withFieldSize, withStage } from '../src/lib/tournament';
import { sum } from './helpers';

const P3 = [0.5, 0.3, 0.2];

describe('B-2 ICM: extreme stack magnitudes', () => {
  // Each stack is finite and > 0, so validation accepts them; the result must still be a valid distribution.
  it('two stacks of 1e308 (chip total overflows to Infinity): equity still sums to the paid pool', () => {
    const eq = icmEquity([1e308, 1e308], [0.6, 0.4]);
    expect(eq.every(Number.isFinite)).toBe(true);
    expect(sum(eq)).toBeCloseTo(1, 9); // actual: [0, 0]
  });

  it('report on overflowing stacks: chip shares are finite and sum to 1', () => {
    const r = icmReport({ stacks: [1e308, 1e308], payouts: [0.6, 0.4] });
    expect(sum(r.chipShare)).toBeCloseTo(1, 9); // actual: Infinity / Infinity terms → [0, 0]
  });

  it('a denormal stack (1e-320) next to normal stacks never yields Infinity / NaN equity', () => {
    const solo = icmEquity([1e-320, 10], [0.6, 0.4]);
    expect(solo.every(Number.isFinite)).toBe(true); // actual: [NaN, 0.6]
    const withField = icm([1e-320, 10], generatePayouts(1000, PAYOUT_CURVES.top15), { count: 8, stack: 25 });
    expect(withField.equity.every(Number.isFinite)).toBe(true); // actual: [Infinity, 0.037] (shown as "Infinity%" in the ICM tab)
  });

  it('large but sane magnitudes (chips in the billions) are scale invariant', () => {
    const a = icm([10, 30, 5], P3, { count: 4, stack: 20 }).equity;
    const b = icm([10e9, 30e9, 5e9], P3, { count: 4, stack: 20e9 }).equity;
    a.forEach((x, i) => expect(b[i]).toBeCloseTo(x, 12));
  });
});

describe('B-2 ICM: validation corners', () => {
  it('rejects Infinity stacks and non-array input', () => {
    expect(icmInputErrors([10, Infinity], P3).length).toBe(1);
    expect(icmInputErrors([], P3).join()).toMatch(/ít nhất 1 stack/);
    expect(icmInputErrors([10, 20], []).join()).toMatch(/trả thưởng/);
  });

  it('a field of 0 players ignores its (invalid) stack', () => {
    expect(icmInputErrors([10, 20], P3, { count: 0, stack: NaN })).toEqual([]);
    expect(icm([10, 20], P3, { count: 0, stack: NaN }).equity).toEqual(icmEquity([10, 20], P3));
  });

  it('negative field count is rejected', () => {
    expect(icmInputErrors([10, 20], P3, { count: -1, stack: 10 }).join()).toMatch(/nguyên ≥ 0/);
  });

  it('trailing zero payouts are allowed and change nothing', () => {
    expect(icmInputErrors([10, 20, 30], [0.7, 0.3, 0])).toEqual([]);
    expect(icmEquity([10, 20, 30], [0.7, 0.3, 0])).toEqual(icmEquity([10, 20, 30], [0.7, 0.3]));
  });

  it('payouts summing to < 100% (custom partial table) are accepted', () => {
    expect(icmInputErrors([10, 20], [0.4, 0.2])).toEqual([]);
    expect(sum(icmEquity([10, 20], [0.4, 0.2]))).toBeCloseTo(0.6, 12);
  });
});

describe('B-2 ICM: table + field invariants', () => {
  const pay = generatePayouts(1000, PAYOUT_CURVES.top15);

  it('Σ table + field equity = Σ payouts[0..playersLeft) for several field sizes (exact engine)', () => {
    for (const m of [1, 5, 40, 141, 142, 300, 991]) {
      const t = [30, 12, 25, 8];
      const r = icm(t, pay, { count: m, stack: 20 });
      expect(r.method).toBe('exact');
      expect(sum(r.equity) + m * r.groupEach[0]).toBeCloseTo(sum(pay.slice(0, t.length + m)), 9);
    }
  });

  it('merged engine also conserves the paid pool exactly', () => {
    const t = [30, 12, 25, 8, 40];
    const r = icm(t, pay, { count: 500, stack: 20 }, { stateBudget: 16 });
    expect(r.method).toBe('merged');
    expect(sum(r.equity) + 500 * r.groupEach[0]).toBeCloseTo(sum(pay.slice(0, 505)), 12);
  });

  it('table players with the field average get exactly the per-field-player equity', () => {
    const r = icm([20, 20, 50], pay, { count: 200, stack: 20 });
    expect(r.equity[0]).toBeCloseTo(r.groupEach[0], 12);
    expect(r.equity[1]).toBeCloseTo(r.groupEach[0], 12);
  });

  it('moving chips from the field to a table player raises that player’s equity', () => {
    const base = icm([20, 30], pay, { count: 100, stack: 25 }).equity[0];
    const more = icm([45, 30], pay, { count: 100, stack: 24.75 }).equity[0]; // same total chips
    expect(more).toBeGreaterThan(base);
  });

  it('report chip shares (table + field) sum to 1', () => {
    const r = icmReport({ stacks: [10, 40, 25, 7], payouts: pay, others: { count: 300, stack: 22 } });
    expect(sum(r.chipShare) + 300 * r.groupChipShare[0]).toBeCloseTo(1, 12);
  });

  it(`rejects more than ${EXACT_MAX_PLAYERS} table players when a field is given`, () => {
    expect(() => icm(Array(EXACT_MAX_PLAYERS + 1).fill(10), pay, { count: 5, stack: 10 })).toThrow(/Tối đa/);
  });
});

describe('B-2 ICM: satellites and bubble factors', () => {
  it('everyone left is paid an equal seat: equity = seat value for all, BF undefined (NaN)', () => {
    const seats = satellitePayouts(3);
    const eq = icmEquity([10, 50, 5], seats);
    eq.forEach((x) => expect(x).toBeCloseTo(1 / 3, 12));
    const m = bubbleFactorMatrix([10, 50, 5], seats);
    m.bf.flat().forEach((x) => expect(x).toBeNaN());
    expect(riskPremiumFromBf(NaN)).toBeNaN();
  });

  it('satellite bubble from the settings preset: every BF ≥ 1 and the matrix is finite off the diagonal', () => {
    const s = withStage(withEventType(sitePreset('gg'), 'satellite'), 'bubble');
    const t = [30, 8, 15, 22];
    const m = bubbleFactorMatrix(t, s.payouts, { count: s.playersLeft - t.length, stack: s.avgStackBb });
    for (let i = 0; i < t.length; i++) for (let j = 0; j < t.length; j++) {
      if (i !== j) expect(m.bf[i][j]).toBeGreaterThanOrEqual(1 - 1e-9);
    }
  });

  it('BF of a big stack vs a short stack only risks the short stack (effective stack)', () => {
    const stacks = [60, 10, 30];
    const pay = [0.5, 0.3, 0.2];
    const base = icmEquity(stacks, pay)[0];
    const win = icmEquity([70, 0.0, 30].map((x, i) => (i === 1 ? 1e-300 : x)), pay)[0]; // ~busted short stack
    const lose = icmEquity([50, 20, 30], pay)[0];
    expect(bubbleFactor(stacks, pay, 0, 1)).toBeCloseTo((base - lose) / (win - base), 6);
  });

  it('matrix entries equal pairwise bubbleFactor with a field (exact engine)', () => {
    const pay = generatePayouts(500, PAYOUT_CURVES.top12_5);
    const t = [25, 9, 40, 14];
    const others = { count: 60, stack: 20 };
    const m = bubbleFactorMatrix(t, pay, others);
    expect(m.method).toBe('exact');
    for (let i = 0; i < t.length; i++) for (let j = 0; j < t.length; j++) {
      if (i !== j) expect(m.bf[i][j]).toBeCloseTo(bubbleFactor(t, pay, i, j, others), 10);
    }
  });

  it('huge field from the settings (100k, ITM) finishes quickly with the merged matrix', () => {
    const s = withStage(withFieldSize(sitePreset('gg'), 100000), 'itm');
    const t0 = performance.now();
    const r = icmReport({ stacks: Array(8).fill(s.avgStackBb), payouts: s.payouts, others: { count: s.playersLeft - 8, stack: s.avgStackBb } });
    expect(performance.now() - t0).toBeLessThan(5000);
    expect(r.matrix.method).toBe('merged');
    expect(r.equity.every(Number.isFinite)).toBe(true);
  });
});
