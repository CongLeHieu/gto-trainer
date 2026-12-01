import { describe, it, expect } from 'vitest';
import { parseCards } from '../src/lib/cards';
import { evaluate, categoryOf } from '../src/lib/evaluator';
import { parseRange, rangePercent, classOf, HAND_CLASSES, HAND_BY_LABEL } from '../src/lib/hands';
import { calcEquity } from '../src/lib/equity';
import { buildEquityMatrix, solvePushFold } from '../src/lib/pushfold';
import { RFI_RANGES } from '../src/lib/presets';

const ev = (s: string) => evaluate(parseCards(s));

describe('evaluator', () => {
  it('categories', () => {
    expect(categoryOf(ev('AsKsQsJsTs2d3c'))).toBe('Straight flush');
    expect(categoryOf(ev('As2s3s4s5s9d9c'))).toBe('Straight flush');
    expect(categoryOf(ev('AsAdAcAh5s9d9c'))).toBe('Quads');
    expect(categoryOf(ev('AsAdAc9h9s2d3c'))).toBe('Full house');
    expect(categoryOf(ev('AsAdAc9h9s9d3c'))).toBe('Full house');
    expect(categoryOf(ev('As8s3s4s5s9d9c'))).toBe('Flush');
    expect(categoryOf(ev('Ad2s3c4h5s9d9c'))).toBe('Straight');
    expect(categoryOf(ev('AdAs3c4h7s9dJc'))).toBe('Pair');
    expect(categoryOf(ev('AdKs3c4h7s9dJc'))).toBe('High card');
  });
  it('ordering', () => {
    expect(ev('6d2s3c4h5s9dJc')).toBeGreaterThan(ev('Ad2s3c4h5s9dJc'));
    expect(ev('AdAsKcKh2s3d4c')).toBeLessThan(ev('AdAsKcKhQs3d4c'));
    expect(ev('AdAsAc2h2s3d3c')).toBeLessThan(ev('AdAsAcKhKs3d4c'));
    expect(ev('AsKsQs2s4s')).toBeGreaterThan(ev('AsKsJs9s8s'));
    expect(ev('AsAhKd7c2c')).toBeGreaterThan(ev('AsAhQdJcTc'));
  });
});

describe('ranges', () => {
  it('parses', () => {
    expect(rangePercent(parseRange('22+'))).toBeCloseTo((13 * 6 / 1326) * 100, 5);
    const r = parseRange('A2s+, KQo:0.5');
    expect(r[HAND_BY_LABEL.get('A5s')!.index]).toBe(1);
    expect(r[HAND_BY_LABEL.get('KQo')!.index]).toBe(0.5);
    expect(r[HAND_BY_LABEL.get('KQs')!.index]).toBe(0);
  });
  it('classOf matches grid', () => {
    for (const h of HAND_CLASSES) for (const [a, b] of h.combos) expect(classOf(a, b)).toBe(h.index);
  });
  it('preset sizes look sane', () => {
    const p = (k: keyof typeof RFI_RANGES) => rangePercent(RFI_RANGES[k]);
    expect(p('UTG')).toBeLessThan(p('HJ'));
    expect(p('HJ')).toBeLessThan(p('CO'));
    expect(p('CO')).toBeLessThan(p('BTN'));
    console.log('RFI %', ['UTG','HJ','CO','BTN','SB'].map((k) => p(k as any).toFixed(1)));
  });
});

describe('equity', () => {
  it('AA vs KK ~ 82%', () => {
    const r = calcEquity([{ cards: parseCards('AsAh') as any }, { cards: parseCards('KsKh') as any }], [], [], 40000, 1);
    expect(r.equity[0]).toBeGreaterThan(0.79);
    expect(r.equity[0]).toBeLessThan(0.85);
  });
});

describe('push/fold', () => {
  it('converges to sensible 10bb ranges', () => {
    const m = buildEquityMatrix(60);
    const t = performance.now();
    const r = solvePushFold(m, 10, 300);
    console.log('solve ms', performance.now() - t);
    const pct = (a: number[]) => HAND_CLASSES.reduce((s, h) => s + a[h.index] * h.combos.length, 0) / 13.26;
    console.log('push%', pct(r.push).toFixed(1), 'call%', pct(r.call).toFixed(1), 'sbEV', r.sbEV.toFixed(3));
    expect(r.push[HAND_BY_LABEL.get('AA')!.index]).toBe(1);
    expect(r.push[HAND_BY_LABEL.get('72o')!.index]).toBeLessThan(0.5);
    expect(pct(r.push)).toBeGreaterThan(45);
    expect(pct(r.call)).toBeGreaterThan(25);
  }, 60000);
});
