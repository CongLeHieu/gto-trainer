// Regression tests for QA round-1 findings (qa/reports/round-1/).
import { describe, it, expect } from 'vitest';
import { HAND_BY_LABEL, HAND_CLASSES, classOf, parseRange, rangePercent, rangeToString } from '../src/lib/hands';
import { rng } from '../src/lib/cards';
import { buildEquityMatrix, loadEquityMatrix, solvePushFold } from '../src/lib/pushfold';
import { RFI_RANGES, POSITIONS } from '../src/lib/presets';
import { boundaryClasses, dealCards, grade, isNearBoundary } from '../src/lib/trainer';

const idx = (l: string) => HAND_BY_LABEL.get(l)!.index;
const labels = (r: number[]) => HAND_CLASSES.filter((h) => r[h.index] > 0).map((h) => h.label).sort();
const N = 169;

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
      expect(() => parseRange(s), s).toThrow(/frequency/);
    }
  });
  it('accepts 0..1 and percentages', () => {
    expect(parseRange('AA:0')[idx('AA')]).toBe(0);
    expect(parseRange('AA:1')[idx('AA')]).toBe(1);
    expect(parseRange('A5s:50%')[idx('A5s')]).toBe(0.5);
    expect(parseRange('A5s:25%')[idx('A5s')]).toBe(0.25);
  });
  it('round-trips a percentage-weighted range', () => {
    const r = parseRange('AA, KK:75%, A5s-A2s:0.5');
    expect(parseRange(rangeToString(r))).toEqual(r);
    expect(rangePercent(r)).toBeGreaterThan(0);
  });
});

describe('P-4: precomputed equity matrix', () => {
  const m = loadEquityMatrix();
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
    const b = buildEquityMatrix(5, undefined, 1);
    for (let i = 0; i < N; i++) expect(b.eq[i * N + i]).toBe(0.5);
  });
});

describe('P-4/P-5: push/fold solution is stable and nearly pure', () => {
  const m = loadEquityMatrix();
  const pct = (a: number[]) => HAND_CLASSES.reduce((s, h) => s + a[h.index] * h.combos.length, 0) / 13.26;

  it('10bb matches published HU Nash (~58% shove, ~37% call)', () => {
    const r = solvePushFold(m, 10);
    expect(pct(r.push)).toBeGreaterThan(56.5);
    expect(pct(r.push)).toBeLessThan(59.5);
    expect(pct(r.call)).toBeGreaterThan(35.5);
    expect(pct(r.call)).toBeLessThan(38.5);
  }, 30000);

  it('boundary hands do not flip between 5000 and 10000 iterations; few fractional cells', () => {
    for (const s of [5, 10, 15]) {
      const a = solvePushFold(m, s, 5000), b = solvePushFold(m, s, 10000);
      for (let i = 0; i < N; i++) {
        expect(Math.abs(a.push[i] - b.push[i]), `${s}bb push ${HAND_CLASSES[i].label}`).toBeLessThan(0.5);
        expect(Math.abs(a.call[i] - b.call[i]), `${s}bb call ${HAND_CLASSES[i].label}`).toBeLessThan(0.5);
      }
      const frac = [...a.push, ...a.call].filter((f) => f > 0.1 && f < 0.9).length;
      expect(frac, `${s}bb fractional cells`).toBeLessThanOrEqual(6);
    }
  }, 60000);
});

describe('P-9: CO preset has no Q7s hole', () => {
  it('Q7s is at least as wide as Q6s at CO', () => {
    expect(RFI_RANGES.CO[idx('Q7s')]).toBeGreaterThanOrEqual(RFI_RANGES.CO[idx('Q6s')]);
  });
});

describe('P-8: preset sizes', () => {
  it('UTG < HJ < CO < BTN and HJ/CO near ~21%/~27%', () => {
    const p = Object.fromEntries(POSITIONS.map((x) => [x, rangePercent(RFI_RANGES[x])]));
    expect(p.UTG).toBeLessThan(p.HJ);
    expect(p.HJ).toBeLessThan(p.CO);
    expect(p.CO).toBeLessThan(p.BTN);
    expect(p.HJ).toBeGreaterThan(19); expect(p.HJ).toBeLessThan(23);
    expect(p.CO).toBeGreaterThan(25); expect(p.CO).toBeLessThan(29);
    expect(RFI_RANGES.UTG[idx('76s')]).toBe(0.5);
    expect(RFI_RANGES.UTG[idx('65s')]).toBe(0.5);
  });
});

describe('P-10: trainer dealing and grading', () => {
  const utg = RFI_RANGES.UTG;
  it('isNearBoundary: mixed and edge hands yes, AA and 72o no', () => {
    expect(isNearBoundary(utg, idx('76s'))).toBe(true); // mixed
    expect(isNearBoundary(utg, idx('K7s'))).toBe(true); // fold next to K8s:0.5
    expect(isNearBoundary(utg, idx('AA'))).toBe(false);
    expect(isNearBoundary(utg, idx('72o'))).toBe(false);
  });
  it('grades severity', () => {
    expect(grade(utg, idx('AA'), 'fold').verdict).toBe('severe');
    expect(grade(utg, idx('72o'), 'raise').verdict).toBe('severe');
    expect(grade(utg, idx('K7s'), 'raise').verdict).toBe('minor');
    expect(grade(utg, idx('76s'), 'fold')).toMatchObject({ verdict: 'mixed', correct: true });
    expect(grade(utg, idx('AA'), 'raise')).toMatchObject({ verdict: 'correct', correct: true, freq: 1 });
    expect(grade(utg, idx('72o'), 'raise').correct).toBe(false);
  });
  it('deals about half of the spots from near-boundary hands, and valid distinct cards', () => {
    const rand = rng(42);
    const hard = new Set(boundaryClasses(utg));
    let nHard = 0;
    const T = 4000;
    for (let k = 0; k < T; k++) {
      const [a, b] = dealCards(utg, rand);
      expect(a).not.toBe(b);
      expect(a >= 0 && a < 52 && b >= 0 && b < 52).toBe(true);
      if (hard.has(classOf(a, b))) nHard++;
    }
    const base = [...hard].reduce((s, i) => s + HAND_CLASSES[i].combos.length, 0) / 1326;
    // expected share = 0.5 + 0.5 * base
    expect(nHard / T).toBeGreaterThan(0.5 + 0.5 * base - 0.04);
    expect(nHard / T).toBeLessThan(0.5 + 0.5 * base + 0.04);
  });
});
