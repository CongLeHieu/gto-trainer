// QA round-1 verify pass: extra edge cases not covered by core/edge/round1-fixes tests.
import { describe, it, expect } from 'vitest';
import { parseCards, rng } from '../src/lib/cards';
import { evaluate, categoryOf } from '../src/lib/evaluator';
import { emptyRange, parseRange, rangePercent, rangeToString, HAND_CLASSES } from '../src/lib/hands';
import { calcEquity } from '../src/lib/equity';
import { solvePushFold, DEFAULT_ITERATIONS } from '../src/lib/pushfold';
import { boundaryClasses, dealCards, grade, isNearBoundary } from '../src/lib/trainer';
import { idx, labels, shippedMatrix } from './helpers';

const ev = (s: string) => evaluate(parseCards(s));
const two = (s: string) => parseCards(s) as [number, number];

describe('range parser: more edge syntax', () => {
  it('pair dash ranges and plus with a frequency', () => {
    expect(labels(parseRange('AA-KK'))).toEqual(['AA', 'KK']);
    const r = parseRange('QQ+:50%');
    expect(labels(r)).toEqual(['AA', 'KK', 'QQ']);
    for (const l of ['AA', 'KK', 'QQ']) expect(r[idx(l)]).toBe(0.5);
  });
  it('degenerate ranges: AKs+ is just AKs, A5s-A5s is one class', () => {
    expect(labels(parseRange('AKs+'))).toEqual(['AKs']);
    expect(labels(parseRange('A5s-A5s'))).toEqual(['A5s']);
  });
  it('only separators is an empty range; mixed separators work', () => {
    expect(rangePercent(parseRange(',,; ;'))).toBe(0);
    expect(labels(parseRange(' AA ,; KK\t\nQQ '))).toEqual(['AA', 'KK', 'QQ']);
  });
  it('rejects dangling dash and a dash range that reaches a pair', () => {
    expect(() => parseRange('AA-')).toThrow();
    expect(() => parseRange('AKs-AAs')).toThrow();
    expect(() => parseRange('AKs-')).toThrow();
  });
  it('serializer round-trips the UI brush frequencies exactly', () => {
    const r = emptyRange();
    [0.25, 0.5, 0.75, 1].forEach((f, k) => (r[k * 20] = f));
    expect(parseRange(rangeToString(r))).toEqual(r);
  });
});

describe('evaluator: straight flush / straight selection in 7 cards', () => {
  it('straight flush is found even when a higher plain straight exists', () => {
    const s = ev('5h6h7h8h9hTs2c');
    expect(categoryOf(s)).toBe('Straight flush');
    expect(s).toBe(ev('5h6h7h8h9h2c3d'));
  });
  it('steel wheel loses to 6-high straight flush', () => {
    expect(ev('Ah2h3h4h5h6h')).toBe(ev('2h3h4h5h6h'));
    expect(ev('Ah2h3h4h5hKd')).toBeLessThan(ev('2h3h4h5h6hKd'));
  });
  it('straight beats trips when both are present; longest run uses the top 5', () => {
    expect(categoryOf(ev('5c6d7h8s9c9d9h'))).toBe('Straight');
    expect(ev('4c5c6d7h8s9cTd')).toBe(ev('6d7h8s9cTd2c3c'));
  });
  it('kicker tie: two players with same pair and board kickers chop', () => {
    expect(ev('AhQc' + 'AsKd9c7h2s')).toBe(ev('AdQs' + 'AsKd9c7h2s'));
    expect(ev('AhQc' + 'AsKd9c7h2s')).toBeGreaterThan(ev('AdJs' + 'AsKd9c7h2s'));
  });
});

describe('equity: full board and range weighting', () => {
  it('full board with a range player is deterministic per combo mix', () => {
    // Board 2c3d4h8s9s; P2 = QcQd. P1 = AA (always wins) + JJ (always loses), equal combo counts.
    const board = parseCards('2c3d4h8s9s');
    const r = calcEquity([{ range: parseRange('AA, JJ') }, { cards: two('QcQd') }], board, [], 20000, 7);
    expect(r.equity[0]).toBeGreaterThan(0.47);
    expect(r.equity[0]).toBeLessThan(0.53);
    expect(r.tie[0]).toBe(0);
  });
  it('range frequencies weight the combos (AA:0.5 + JJ -> 1/3)', () => {
    const board = parseCards('2c3d4h8s9s');
    const r = calcEquity([{ range: parseRange('AA:0.5, JJ') }, { cards: two('QcQd') }], board, [], 30000, 11);
    expect(r.equity[0]).toBeGreaterThan(0.31);
    expect(r.equity[0]).toBeLessThan(0.36);
  });
  it('3-way on a full board: exact winner gets 1, split pot is shared', () => {
    const board = parseCards('AsKsQsJs2d');
    const r = calcEquity([{ cards: two('Ts3c') }, { cards: two('AhAd') }, { cards: two('KhKd') }], board, [], 200, 3);
    expect(r.equity).toEqual([1, 0, 0]);
    const chop = calcEquity([{ cards: two('Th3c') }, { cards: two('Td4c') }, { cards: two('2c2h') }], parseCards('AsKdQcJh5d'), [], 200, 3);
    expect(chop.equity[0]).toBeCloseTo(0.5, 10);
    expect(chop.equity[1]).toBeCloseTo(0.5, 10);
    expect(chop.equity[2]).toBe(0);
  });
  it('board card in an exact hand throws', () => {
    expect(() => calcEquity([{ cards: two('AsAh') }, { cards: two('KsKh') }], parseCards('As7c2d'), [], 1000, 1)).toThrow();
  });
});

describe('push/fold on the shipped matrix', () => {
  const m = shippedMatrix();
  it('total shove and call widen as the stack shrinks over the slider range (2..20bb)', () => {
    const stacks = [2, 5, 7.5, 10, 15, 20];
    const res = stacks.map((s) => solvePushFold(m, s, DEFAULT_ITERATIONS));
    for (let k = 1; k < stacks.length; k++) {
      expect(rangePercent(res[k].push)).toBeLessThanOrEqual(rangePercent(res[k - 1].push) + 0.5);
      expect(rangePercent(res[k].call)).toBeLessThanOrEqual(rangePercent(res[k - 1].call) + 0.5);
    }
    // half-bb stacks (slider step 0.5) sit between neighbours
    const p7 = rangePercent(solvePushFold(m, 7, DEFAULT_ITERATIONS).push);
    const p8 = rangePercent(solvePushFold(m, 8, DEFAULT_ITERATIONS).push);
    const p75 = rangePercent(res[2].push);
    expect(p75).toBeLessThanOrEqual(p7 + 0.5);
    expect(p75).toBeGreaterThanOrEqual(p8 - 0.5);
  }, 60000);
  it('is deterministic for the same inputs', () => {
    const a = solvePushFold(m, 12, 2000), b = solvePushFold(m, 12, 2000);
    expect(Array.from(a.push)).toEqual(Array.from(b.push));
    expect(a.sbEV).toBe(b.sbEV);
  });
});

describe('trainer grading and dealing edges', () => {
  it('freq exactly 0.25 counts as correct (mixed); 0 < freq < 0.25 is minor', () => {
    const r = emptyRange();
    r[idx('A5s')] = 0.25;
    expect(grade(r, idx('A5s'), 'raise')).toMatchObject({ correct: true, verdict: 'mixed', freq: 0.25 });
    r[idx('A5s')] = 0.1;
    expect(grade(r, idx('A5s'), 'raise')).toMatchObject({ correct: false, verdict: 'minor' });
    expect(grade(r, idx('A5s'), 'fold')).toMatchObject({ correct: true, verdict: 'mixed' });
  });
  it('grid corners do not read out of bounds', () => {
    const r = emptyRange();
    r[idx('AA')] = 1;
    expect(isNearBoundary(r, idx('AA'))).toBe(true);
    expect(isNearBoundary(r, idx('22'))).toBe(false);
    expect(isNearBoundary(r, 168)).toBe(false);
  });
  it('empty and full ranges have no boundary; dealing still gives two valid distinct cards', () => {
    const full = new Array(169).fill(1);
    for (const r of [emptyRange(), full]) {
      expect(boundaryClasses(r)).toEqual([]);
      const rand = rng(5);
      for (let i = 0; i < 500; i++) {
        const [a, b] = dealCards(r, rand);
        expect(a).not.toBe(b);
        expect(a >= 0 && a < 52 && b >= 0 && b < 52).toBe(true);
      }
    }
    // folding anything with a 100% range is a severe mistake, raising anything with an empty range too
    expect(grade(full, idx('72o'), 'fold').verdict).toBe('severe');
    expect(grade(emptyRange(), idx('AA'), 'raise').verdict).toBe('severe');
  });
  it('every class can be dealt from the boundary pool', () => {
    // checkerboard range: every class is near the boundary
    const r = HAND_CLASSES.map((_, i) => ((Math.floor(i / 13) + (i % 13)) % 2 ? 1 : 0));
    expect(boundaryClasses(r)).toHaveLength(169);
  });
});
