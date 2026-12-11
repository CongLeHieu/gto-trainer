// Regression tests for QA round-1 findings (qa/reports/round-1/).
import { describe, it, expect } from 'vitest';
import { HAND_CLASSES, classOf, parseRange, rangePercent, rangeToString } from '../src/lib/hands';
import { rng } from '../src/lib/cards';
import { blockingWeights, buildEquityMatrix, pairEquity, solvePushFold, validComboPairs, N_CLASSES as N } from '../src/lib/pushfold';
import { isNearBoundary } from '../src/lib/trainer';
import { idx, labels, shippedMatrix } from './helpers';


describe('R-1/T-1/P-1: suited/offsuit dash ranges', () => {
  it('parses A5s-A2s in both orders and any case', () => {
    const want = ['A2s', 'A3s', 'A4s', 'A5s'];
    expect(labels(parseRange('A5s-A2s'))).toEqual(want);
    expect(labels(parseRange('A2s-A5s'))).toEqual(want);
    expect(labels(parseRange('a5s-a2s'))).toEqual(want);
  });
  it('parses ATs-A6s (5 classes) and KQo-K9o (4 classes)', () => {
    expect(labels(parseRange('ATs-A6s'))).toHaveLength(5);
    expect(labels(parseRange('KQo-K9o'))).toEqual(['K9o', 'KJo', 'KQo', 'KTo']);
  });
  it('keeps the high card fixed', () => {
    expect(() => parseRange('A2s-K5s')).toThrow();
    expect(() => parseRange('A5s-A2o')).toThrow();
  });
});

describe('P-3: separators and whitespace', () => {
  it('accepts spaces around "-" and ":" and ";" as a separator', () => {
    expect(labels(parseRange('A5s - A2s'))).toEqual(['A2s', 'A3s', 'A4s', 'A5s']);
    expect(labels(parseRange('AA;KK; QQ'))).toEqual(['AA', 'KK', 'QQ']);
    expect(parseRange('AA : 0.5')[idx('AA')]).toBe(0.5);
  });
});

describe('R-7/T-2/P-2: frequency validation', () => {
  it('rejects values outside [0,1], empty and non-finite values', () => {
    for (const s of ['AA:2', 'AA:-1', 'AA:', 'AA:Infinity', 'AA:NaN', 'AA:150%', 'AA:%', 'AA:abc', 'AA:0.5:1']) {
      expect(() => parseRange(s), s).toThrow(/tần suất/i);
    }
  });
  it('accepts 0..1 and percentages', () => {
    expect(parseRange('AA:0')[idx('AA')]).toBe(0);
    expect(parseRange('AA:1')[idx('AA')]).toBe(1);
    expect(parseRange('A5s:50%')[idx('A5s')]).toBe(0.5);
    expect(parseRange('A5s:25%')[idx('A5s')]).toBe(0.25);
    expect(parseRange('A5s : 50 %')[idx('A5s')]).toBe(0.5);
  });
  it('round-trips a percentage-weighted range', () => {
    const r = parseRange('AA, KK:75%, A5s-A2s:0.5');
    expect(parseRange(rangeToString(r))).toEqual(r);
    expect(rangePercent(r)).toBeGreaterThan(0);
  });
});

describe('P-4: precomputed equity matrix', () => {
  const m = shippedMatrix();
  it('is consistent: eq[i][j] + eq[j][i] = 1, diagonal 0.5, exact blocking weights', () => {
    for (let i = 0; i < N; i++) {
      expect(m.eq[i * N + i]).toBe(0.5);
      for (let j = 0; j < N; j++) {
        expect(m.w[i * N + j]).toBe(m.w[j * N + i]);
        if (i !== j) expect(m.eq[i * N + j] + m.eq[j * N + i]).toBeCloseTo(1, 5);
      }
    }
    expect(m.w[idx('AA') * N + idx('KK')]).toBe(36);
    expect(m.w[idx('AKs') * N + idx('AKs')]).toBe(12);
  });
  it('matches published preflop all-in equities within 0.5pp', () => {
    const e = (a: string, b: string) => m.eq[idx(a) * N + idx(b)];
    expect(e('AA', 'KK')).toBeCloseTo(0.8195, 2); // ~81.9%
    expect(e('AKs', 'QQ')).toBeGreaterThan(0.455);
    expect(e('AKs', 'QQ')).toBeLessThan(0.47);
    expect(e('72o', 'AA')).toBeGreaterThan(0.11);
    expect(e('72o', 'AA')).toBeLessThan(0.13);
    expect(e('22', 'AKo')).toBeGreaterThan(0.515); // classic coin flip, pair slightly ahead
    expect(e('22', 'AKo')).toBeLessThan(0.53);
  });
  it('buildEquityMatrix sets the diagonal to 0.5', () => {
    const b = buildEquityMatrix(5, 1);
    for (let i = 0; i < N; i++) expect(b.eq[i * N + i]).toBe(0.5);
  });
});

describe('P-4/P-5: push/fold solution is stable and nearly pure', () => {
  const m = shippedMatrix();
  const solved = new Map<number, ReturnType<typeof solvePushFold>>();
  const solve = (stack: number) => solved.get(stack) ?? solved.set(stack, solvePushFold(m, stack)).get(stack)!; // default 5000 iterations

  it('10bb matches published HU Nash (~58% shove, ~37% call)', () => {
    const r = solve(10);
    expect(rangePercent(r.push)).toBeGreaterThan(56.5);
    expect(rangePercent(r.push)).toBeLessThan(59.5);
    expect(rangePercent(r.call)).toBeGreaterThan(35.5);
    expect(rangePercent(r.call)).toBeLessThan(38.5);
  }, 30000);

  it('boundary hands do not flip between 5000 and 10000 iterations (10bb)', () => {
    const a = solve(10), b = solvePushFold(m, 10, 10000);
    for (let i = 0; i < N; i++) {
      expect(Math.abs(a.push[i] - b.push[i]), `push ${HAND_CLASSES[i].label}`).toBeLessThan(0.5);
      expect(Math.abs(a.call[i] - b.call[i]), `call ${HAND_CLASSES[i].label}`).toBeLessThan(0.5);
    }
  }, 30000);

  it('few fractional cells at 5/10/15bb', () => {
    for (const s of [5, 10, 15]) {
      const r = solve(s);
      const frac = [...r.push, ...r.call].filter((f) => f > 0.1 && f < 0.9).length;
      expect(frac, `${s}bb fractional cells`).toBeLessThanOrEqual(6);
    }
  }, 30000);
});

describe('P-10: isNearBoundary', () => {
  // Inline test range (the former UTG cash preset text; B-67 removed the presets from the app).
  const utg = parseRange('22+, A2s+, K9s+, Q9s+, J9s+, T9s, 98s, 87s, AJo+, KQo, ATo:0.5, KJo:0.5, K8s:0.5, 76s:0.5, 65s:0.5, 54s:0.5, 22:0.5, 33:0.5');
  it('isNearBoundary: mixed and edge hands yes, AA and 72o no', () => {
    expect(isNearBoundary(utg, idx('76s'))).toBe(true); // mixed
    expect(isNearBoundary(utg, idx('K7s'))).toBe(true); // fold next to K8s:0.5
    expect(isNearBoundary(utg, idx('AA'))).toBe(false);
    expect(isNearBoundary(utg, idx('72o'))).toBe(false);
  });
});

describe('simplify: shared pushfold helpers', () => {
  it('blockingWeights counts validComboPairs and matches known values', () => {
    for (const [a, b, n] of [['AA', 'AA', 6], ['AA', 'KK', 36], ['AA', 'AKo', 36], ['AKs', 'AKs', 12]] as const) {
      expect(blockingWeights(idx(a), idx(b)), `${a} vs ${b}`).toBe(n);
      expect(validComboPairs(idx(a), idx(b))).toHaveLength(n);
    }
  });
  it('pairEquity: random and stratified picks both estimate AA vs KK (~82%)', () => {
    for (const stratified of [false, true]) {
      const e = pairEquity(idx('AA'), idx('KK'), 4000, rng(3), stratified);
      expect(e).toBeGreaterThan(0.79);
      expect(e).toBeLessThan(0.85);
    }
  });
});
