// QA round-1 edge-case tests (tester agent). Tests only; no src changes.
import { describe, it, expect } from 'vitest';
import { parseCards, parseCard, cardToString, rng } from '../src/lib/cards';
import { evaluate, categoryOf } from '../src/lib/evaluator';
import { parseRange, rangeToString, rangePercent, HAND_CLASSES, HAND_BY_LABEL, classOf } from '../src/lib/hands';
import { calcEquity } from '../src/lib/equity';
import { buildEquityMatrix, solvePushFold } from '../src/lib/pushfold';
import { RFI_RANGES, RFI_TEXTS, POSITIONS } from '../src/lib/presets';

const ev = (s: string) => evaluate(parseCards(s));
const idx = (l: string) => HAND_BY_LABEL.get(l)!.index;
const labels = (r: number[]) => HAND_CLASSES.filter((h) => r[h.index] > 0).map((h) => h.label).sort();
const two = (s: string) => parseCards(s) as [number, number];

describe('cards', () => {
  it('parse / toString round trip for all 52 cards', () => {
    for (let c = 0; c < 52; c++) expect(parseCard(cardToString(c))).toBe(c);
  });
  it('accepts lowercase, spaces and commas', () => {
    expect(parseCards('as kd, 2C')).toEqual(parseCards('AsKd2c'));
    expect(parseCards('')).toEqual([]);
  });
  it('rejects bad input', () => {
    expect(() => parseCards('10s')).toThrow();
    expect(() => parseCards('AsAs')).toThrow(/Duplicate/);
    expect(() => parseCards('Ax')).toThrow();
    expect(() => parseCards('A')).toThrow();
  });
  it('rng is deterministic for a seed and in [0,1)', () => {
    const a = rng(42), b = rng(42);
    for (let i = 0; i < 1000; i++) {
      const x = a();
      expect(x).toBe(b());
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });
});

describe('range parser edge syntax', () => {
  it('pair ranges in either order', () => {
    expect(labels(parseRange('55-22'))).toEqual(labels(parseRange('22-55')));
    expect(labels(parseRange('22-55'))).toEqual(['22', '33', '44', '55']);
  });
  it('AA+ is only AA; 22+ is all 13 pairs', () => {
    expect(labels(parseRange('AA+'))).toEqual(['AA']);
    expect(labels(parseRange('22+')).length).toBe(13);
  });
  it('suited/offsuit plus ranges', () => {
    expect(labels(parseRange('KTs+'))).toEqual(['KJs', 'KQs', 'KTs']);
    expect(labels(parseRange('AKo+'))).toEqual(['AKo']);
  });
  // T-2: suited/offsuit dash ranges are always rejected (case normalisation only lowercases the last S/O).
  it('suited/offsuit dash ranges (A5s-A2s, A2o-A4o)', () => {
    expect(labels(parseRange('A2s-A5s'))).toEqual(['A2s', 'A3s', 'A4s', 'A5s']);
    expect(labels(parseRange('A5s-A2s'))).toEqual(['A2s', 'A3s', 'A4s', 'A5s']);
    expect(labels(parseRange('A2o-A4o'))).toEqual(['A2o', 'A3o', 'A4o']);
  });
  it('bare two-rank token sets both suited and offsuit', () => {
    expect(labels(parseRange('AK'))).toEqual(['AKo', 'AKs']);
    expect(rangePercent(parseRange('AK'))).toBeCloseTo((16 / 1326) * 100, 6);
  });
  it('is case-insensitive and whitespace tolerant', () => {
    expect(parseRange('aks, t9s  qq+\n kqo:0.5')).toEqual(parseRange('AKs, T9s, QQ+, KQo:0.5'));
  });
  it('later token overrides earlier frequency', () => {
    const r = parseRange('22+, 22:0.5');
    expect(r[idx('22')]).toBe(0.5);
    expect(r[idx('33')]).toBe(1);
  });
  it('empty string is an empty range', () => {
    expect(rangePercent(parseRange(''))).toBe(0);
    expect(rangePercent(parseRange('  ,  '))).toBe(0);
  });
  it('rejects malformed tokens', () => {
    for (const bad of ['KAs', 'AKx', 'ZZ', 'AA:abc', 'AKs-QJs', 'A2s-K5s', '22-A5s', 'AK+', 'AAs']) {
      expect(() => parseRange(bad), bad).toThrow();
    }
  });
  // T-3: frequencies outside [0,1] and an empty frequency are silently accepted.
  it('rejects frequency > 1', () => {
    expect(() => parseRange('AA:2')).toThrow();
  });
  it('rejects negative frequency', () => {
    expect(() => parseRange('AA:-1')).toThrow();
  });
  it('rejects empty frequency "AA:"', () => {
    expect(() => parseRange('AA:')).toThrow();
  });
  it('rangePercent stays within [0,100] for any parsed input', () => {
    for (const s of ['AA:2', 'AA:-1', '22+:5']) {
      let p: number;
      try { p = rangePercent(parseRange(s)); } catch { continue; } // throwing is acceptable
      expect(p, s).toBeGreaterThanOrEqual(0);
      expect(p, s).toBeLessThanOrEqual(100);
    }
  });
});

describe('range serializer', () => {
  it('round-trips every preset exactly', () => {
    for (const p of POSITIONS) {
      const r = RFI_RANGES[p];
      expect(parseRange(rangeToString(r)), p).toEqual(r);
    }
  });
  it('round-trips a full range', () => {
    const full = new Array(169).fill(1);
    expect(parseRange(rangeToString(full))).toEqual(full);
    expect(rangePercent(full)).toBeCloseTo(100, 9);
  });
  it('presets text parses without error', () => {
    for (const p of POSITIONS) expect(() => parseRange(RFI_TEXTS[p])).not.toThrow();
  });
});

describe('hand grid', () => {
  it('layout corners', () => {
    expect(HAND_CLASSES[0].label).toBe('AA');
    expect(HAND_CLASSES[1].label).toBe('AKs');
    expect(HAND_CLASSES[13].label).toBe('AKo');
    expect(HAND_CLASSES[168].label).toBe('22');
    expect(HAND_CLASSES.reduce((s, h) => s + h.combos.length, 0)).toBe(1326);
  });
  it('classOf is order independent', () => {
    const [a, b] = parseCards('7h2h');
    expect(classOf(a, b)).toBe(classOf(b, a));
    expect(classOf(a, b)).toBe(idx('72s'));
  });
});

describe('evaluator ties and kickers', () => {
  it('board plays: identical score when board is the best hand', () => {
    expect(ev('2c3d' + 'AsKsQsJsTs')).toBe(ev('4h5h' + 'AsKsQsJsTs'));
    expect(ev('2c3d' + 'TdJcQhKsAd')).toBe(ev('4h5h' + 'TdJcQhKsAd'));
  });
  it('wheel is the lowest straight', () => {
    expect(ev('As2d3c4h5s')).toBeLessThan(ev('2d3c4h5s6s'));
    expect(ev('As2s3s4s5s')).toBeLessThan(ev('2s3s4s5s6s'));
    expect(categoryOf(ev('As2s3s4s5s'))).toBe('Straight flush');
  });
  it('broadway straight beats king-high straight; no wrap-around', () => {
    expect(ev('AsKdQcJhTs')).toBeGreaterThan(ev('KdQcJhTs9s'));
    expect(categoryOf(ev('QsKdAc2h3s'))).toBe('High card');
  });
  it('high card: fifth kicker matters, sixth/seventh do not', () => {
    expect(ev('AsKdQc9h7s')).toBeGreaterThan(ev('AsKdQc9h6s'));
    expect(ev('AsKdQc9h7s' + '5c4d')).toBe(ev('AsKdQc9h7s' + '3c2d'));
  });
  it('pair kickers', () => {
    expect(ev('AsAdKcQh9s')).toBeGreaterThan(ev('AsAdKcQh8s'));
    expect(ev('AsAdKcQh9s4c')).toBe(ev('AsAdKcQh9s3c'));
  });
  it('two pair: with three pairs the best kicker includes the third pair', () => {
    // AA KK QQ 2 -> AAKK with Q kicker beats AAKK J kicker
    expect(ev('AsAdKcKhQsQd2c')).toBeGreaterThan(ev('AsAdKcKhJs3d2c'));
    expect(ev('AsAdKcKhQsQd2c')).toBe(ev('AsAdKcKhQs4d2c'));
    expect(categoryOf(ev('AsAdKcKhQsQd2c'))).toBe('Two pair');
  });
  it('trips kickers', () => {
    expect(ev('7s7d7cAhKs')).toBeGreaterThan(ev('7s7d7cAhQs'));
    expect(ev('7s7d7cAhKs2c')).toBe(ev('7s7d7cAhKs3c'));
  });
  it('full house: two trips use the higher as trips; higher pair wins', () => {
    expect(ev('9s9d9cAhAsAd2c')).toBe(ev('AhAsAd9s9d3c2c'));
    expect(ev('KsKdKc2h2s')).toBeGreaterThan(ev('QsQdQcAhAs'));
    expect(ev('KsKdKc3h3s')).toBeGreaterThan(ev('KsKdKc2h2s'));
  });
  it('quads kicker from board', () => {
    expect(ev('9s9d9c9hAs2c3d')).toBeGreaterThan(ev('9s9d9c9hKs2c3d'));
    expect(ev('9s9d9c9hAsKcQd')).toBe(ev('9s9d9c9hAs2c3d'));
  });
  it('flush compares all five cards and uses best five of six suited', () => {
    expect(ev('AsJs9s7s3s')).toBeGreaterThan(ev('AsJs9s7s2s'));
    expect(ev('AsJs9s7s3s2s')).toBe(ev('AsJs9s7s3s'));
    expect(ev('2s3s4s5s7sAd')).toBeLessThan(ev('2s3s4s5s8sAd'));
  });
  it('flush beats straight, straight flush beats quads', () => {
    expect(ev('2s4s6s8sTs9d7c')).toBeGreaterThan(ev('6d7c8h9dTc2s3s'));
    expect(categoryOf(ev('2s4s6s8sTs3d5c'))).toBe('Flush');
    expect(ev('5s6s7s8s9s9d9c')).toBeGreaterThan(ev('AsAdAcAhKs2d3c'));
  });
  it('category monotonic: every category beats all lower ones', () => {
    const reps = ['AsKdQc9h7s2c3d', 'AsAdKcQh9s2c3d', 'AsAdKcKh9s2c3d', 'AsAdAcKh9s2c3d', 'AsKdQcJhTs2c3d',
      'As9s7s5s3s2c2d', 'AsAdAcKhKs2c3d', 'AsAdAcAhKs2c3d', 'AsKsQsJsTs2c3d'];
    const scores = reps.map(ev);
    for (let i = 1; i < scores.length; i++) expect(scores[i]).toBeGreaterThan(scores[i - 1]);
  });
});

describe('equity edge cases', () => {
  it('full board is deterministic', () => {
    const r = calcEquity([{ cards: two('AsAh') }, { cards: two('KsKh') }], parseCards('Kd7c2d3h4s'), [], 2000, 1);
    expect(r.equity).toEqual([0, 1]);
    expect(r.win).toEqual([0, 1]);
  });
  it('chopped board gives exactly 0.5 / 0.5', () => {
    const r = calcEquity([{ cards: two('2c3d') }, { cards: two('4h5h') }], parseCards('AsKsQsJsTs'), [], 1000, 1);
    expect(r.equity).toEqual([0.5, 0.5]);
    expect(r.tie).toEqual([1, 1]);
  });
  it('3-way chop gives 1/3 each', () => {
    const r = calcEquity([{ cards: two('2c3d') }, { cards: two('4h5h') }, { cards: two('6c7c') }], parseCards('AsKsQsJsTs'), [], 500, 1);
    for (const e of r.equity) expect(e).toBeCloseTo(1 / 3, 10);
  });
  it('equities sum to 1 multiway', () => {
    const r = calcEquity([{ cards: two('AsKs') }, { range: parseRange('22+') }, { cards: two('7c8c') }, { range: parseRange('AK, AQs') }], [], [], 20000, 3);
    expect(r.equity.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
  });
  it('card removal: AA range vs AsAh can only be AdAc (~50%)', () => {
    const r = calcEquity([{ range: parseRange('AA') }, { cards: two('AsAh') }], [], [], 20000, 2);
    expect(r.equity[0]).toBeGreaterThan(0.47);
    expect(r.equity[0]).toBeLessThan(0.53);
  });
  it('symmetric ranges ~50%', () => {
    const r = calcEquity([{ range: parseRange('22+, A2s+') }, { range: parseRange('22+, A2s+') }], [], [], 40000, 5);
    expect(Math.abs(r.equity[0] - 0.5)).toBeLessThan(0.015);
  });
  it('dead cards are respected', () => {
    // P1 range AA, with As Ah Ad dead -> impossible
    expect(() => calcEquity([{ range: parseRange('AA') }, { cards: two('KsKh') }], [], parseCards('AsAhAd'), 100, 1)).toThrow();
  });
  it('conflicting exact cards throw', () => {
    expect(() => calcEquity([{ cards: two('AsAh') }, { cards: two('AsKh') }], [], [], 100, 1)).toThrow(/conflict/);
    expect(() => calcEquity([{ cards: two('AsAh') }, { cards: two('KsKh') }], parseCards('As2d3c'), [], 100, 1)).toThrow(/conflict/);
  });
  it('empty range throws', () => {
    expect(() => calcEquity([{ range: parseRange('') }, { cards: two('KsKh') }], [], [], 100, 1)).toThrow();
  });
  it('same seed -> same result', () => {
    const a = calcEquity([{ cards: two('AsKs') }, { range: parseRange('QQ+') }], [], [], 5000, 9);
    const b = calcEquity([{ cards: two('AsKs') }, { range: parseRange('QQ+') }], [], [], 5000, 9);
    expect(a).toEqual(b);
  });
});

describe('push/fold solver', () => {
  const m = buildEquityMatrix(120, undefined, 777);
  const N = 169;
  const pct = (a: number[]) => HAND_CLASSES.reduce((s, h) => s + a[h.index] * h.combos.length, 0) / 13.26;

  it('matrix is consistent: eq[i][j] + eq[j][i] = 1, w symmetric, exact blocking counts', () => {
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      expect(m.w[i * N + j]).toBe(m.w[j * N + i]);
      if (i !== j && m.w[i * N + j] > 0) expect(m.eq[i * N + j] + m.eq[j * N + i]).toBeCloseTo(1, 5);
    }
    expect(m.w[idx('AA') * N + idx('AA')]).toBe(6);
    expect(m.w[idx('AKs') * N + idx('AKs')]).toBe(12);
    expect(m.w[idx('AA') * N + idx('KK')]).toBe(36);
    expect(m.w[idx('AA') * N + idx('AKo')]).toBe(6 * 6); // per AA combo: 2 aces left x 3 offsuit kings
  });

  it('ranges widen (weakly) as the stack shrinks: push and call', () => {
    const stacks = [2, 4, 6, 8, 10, 13, 16, 20, 25, 30];
    const res = stacks.map((s) => solvePushFold(m, s, 400));
    const push = res.map((r) => pct(r.push));
    const call = res.map((r) => pct(r.call));
    for (let k = 1; k < stacks.length; k++) {
      expect(push[k], `push ${stacks[k - 1]}bb=${push[k - 1].toFixed(1)} vs ${stacks[k]}bb=${push[k].toFixed(1)}`).toBeLessThanOrEqual(push[k - 1] + 0.5);
      expect(call[k], `call ${stacks[k - 1]}bb=${call[k - 1].toFixed(1)} vs ${stacks[k]}bb=${call[k].toFixed(1)}`).toBeLessThanOrEqual(call[k - 1] + 0.5);
    }
  }, 60000);

  it('frequencies are in [0,1], premiums always in, SB EV within [-sb, +bb]', () => {
    for (const s of [1, 5, 15, 30]) {
      const r = solvePushFold(m, s, 300);
      for (let i = 0; i < N; i++) {
        expect(r.push[i]).toBeGreaterThanOrEqual(0); expect(r.push[i]).toBeLessThanOrEqual(1);
        expect(r.call[i]).toBeGreaterThanOrEqual(0); expect(r.call[i]).toBeLessThanOrEqual(1);
      }
      expect(r.push[idx('AA')]).toBe(1);
      expect(r.call[idx('AA')]).toBe(1);
      expect(r.call[idx('KK')]).toBe(1);
      expect(r.sbEV).toBeGreaterThanOrEqual(-0.5);
      expect(r.sbEV).toBeLessThanOrEqual(1);
    }
  });

  it('at 1bb effective SB shoves everything', () => {
    const r = solvePushFold(m, 1, 300);
    expect(pct(r.push)).toBeGreaterThan(99);
  });
});
