// B-18: exact ICM for fields of any size (icmField.ts), against the finishing-order DP (icmOracle.ts) and invariants.
import { describe, expect, it } from 'vitest';
import { icm, icmFinalEquity, icmReport, realisticField } from '../src/lib/icm';
import { binomialPmf, convolve } from '../src/lib/icmField';
import { gameFromSettings, solveMultiPushFold } from '../src/lib/pushfoldMulti';
import { generatePayouts, PAYOUT_CURVES, satellitePayouts, sitePreset, withFieldSize, withStage } from '../src/lib/tournament';
import { dpEquity } from './icmOracle';
import { m, sum } from './helpers';

const maxDiff = (a: ArrayLike<number>, b: ArrayLike<number>) => Math.max(...Array.from(a, (x, i) => Math.abs(x - b[i])));

describe('icm = finishing-order DP', () => {
  const pay = generatePayouts(1000, PAYOUT_CURVES.top15);
  const cases: [string, number[], number[], { count: number; stack: number }[]][] = [
    ['one other player', [3, 8, 20, 0.4, 55], [0.5, 0.3, 0.2], [{ count: 1, stack: 12 }]],
    ['bubble of a 40-player field, uneven groups', [3, 8, 20, 0.4, 55, 17], pay.slice(0, 45), realisticField(40, 20)],
    ['bubble of 151, one group', [40, 5, 25, 12], pay, [{ count: 147, stack: 25 }]],
    ['everyone left is paid', [6, 30, 14], pay, realisticField(30, 18)],
    ['satellite bubble', [6, 30, 14, 2], satellitePayouts(10), realisticField(7, 18)],
    ['very different stacks', [0.01, 900, 14], pay.slice(0, 20), [{ count: 12, stack: 0.5 }, { count: 9, stack: 300 }]],
    ['no field, 10 players', [0.2, 1, 3, 9, 27, 81, 5, 5, 40, 12], [0.4, 0.25, 0.15, 0.1, 0.06, 0.04], []],
  ];
  for (const [name, stacks, payouts, groups] of cases) {
    it(name, () => {
      const r = icm(stacks, payouts, groups);
      const o = dpEquity(stacks, payouts, groups);
      expect(maxDiff(r.equity, o.table)).toBeLessThan(1e-12);
      if (groups.length) expect(maxDiff(r.groupEach, o.each)).toBeLessThan(1e-12);
    });
  }

  it('the longest exact plain list (26 players)', () => {
    const stacks = Array.from({ length: 26 }, (_, i) => 1 + ((i * 7) % 11));
    const r = icm(stacks, pay.slice(0, 5), undefined, { method: 'exact' });
    // The oracle with equal stacks grouped (the DP over 2^26 subsets would not fit).
    const values = [...new Set(stacks)];
    const o = dpEquity([], pay.slice(0, 5), values.map((stack) => ({ stack, count: stacks.filter((x) => x === stack).length })));
    stacks.forEach((x, i) => expect(r.equity[i]).toBeCloseTo(o.each[values.indexOf(x)], 12));
  });
});

describe('large fields', () => {
  it('10,000 entries, 1,501 left, 1,500 paid: pool conserved, $EV rises with the stack, short stack not undervalued', () => {
    const s = withStage(withFieldSize(sitePreset('gg'), 10_000), 'bubble');
    const pay = generatePayouts(10_000, PAYOUT_CURVES.top15);
    const stacks = [2, 5, 9, 14, 20, 30, 45, 70, 100];
    const others = realisticField(1501 - 9, s.avgStackBb);
    const r = icmReport({ stacks, payouts: pay, others });
    expect(r.method).toBe('exact');
    expect(sum(r.equity) + sum(others.map((g, i) => g.count * r.groupEach[i]))).toBeCloseTo(sum(pay.slice(0, 1501)), 11);
    for (let i = 1; i < stacks.length; i++) expect(r.equity[i]).toBeGreaterThan(r.equity[i - 1]);
    expect(r.equity[0]).toBeGreaterThan(0.5 * pay[1499]); // 2bb still has a real chance of a min-cash
  });

  it('100,000 players in play conserve the pool (the wide-pmf shortcut of convolve)', () => {
    const pay = generatePayouts(100_000, PAYOUT_CURVES.top15);
    const others = realisticField(20_000, 30);
    const r = icm([4, 30, 90], pay, others);
    expect(sum(r.equity) + sum(others.map((g, i) => g.count * r.groupEach[i]))).toBeCloseTo(sum(pay.slice(0, 20_003)), 11);
  });

  it('convolve: the wide-pmf shortcut equals the full sum', () => {
    const a = binomialPmf(8000, 0.3, 0.7), b = binomialPmf(12_000, 0.12, 0.88);
    const full = new Float64Array(a.p.length + b.p.length - 1);
    a.p.forEach((x, i) => b.p.forEach((y, j) => { full[i + j] += x * y; }));
    const c = convolve(a, b);
    expect(c.lo).toBe(a.lo + b.lo);
    expect(maxDiff(c.p, full)).toBeLessThan(1e-13);
  });

  it('a result does not depend on what was computed before', () => {
    const pay = generatePayouts(2000, PAYOUT_CURVES.top15);
    const others = realisticField(300, 25);
    const one = icm([10, 20, 30], pay, others).equity;
    icm([0.01, 29.99, 30], pay, others); // the same grid, extended much further
    expect(icm([10, 20, 30], pay, others).equity).toEqual(one);
  });

  it('push/fold on a 10,000-entry bubble keeps the 3 field groups and solves fast', () => {
    const s = withStage(withFieldSize(sitePreset('stars'), 10_000), 'bubble');
    const sg = gameFromSettings(s, { mode: 'icm', stackSource: 'uniform', uniformBb: 10, pko: false });
    expect(sg.fieldGroups).toBe(3);
    const t0 = performance.now();
    expect(solveMultiPushFold(m, sg.game).converged).toBe(true);
    expect(performance.now() - t0).toBeLessThan(5000); // ≈ 0.4 s
  });
});

describe('icmFinalEquity', () => {
  it('busted players split the places they take; alive ones as icm', () => {
    const pay = [0.4, 0.25, 0.15, 0.1, 0.06, 0.04];
    const field = [{ count: 2, stack: 10 }];
    const eq = icmFinalEquity([0, 12, 0, 20], pay, field);
    const alive = icm([12, 20], pay, field).equity;
    expect(eq[0]).toBeCloseTo((pay[4] + pay[5]) / 2, 14);
    expect(eq[2]).toBe(eq[0]);
    expect([eq[1], eq[3]]).toEqual(alive);
    expect(icmFinalEquity([0, 30], [0.6, 0.4])).toEqual([0.4, 0.6]);
  });
});
