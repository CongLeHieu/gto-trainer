// P3-1b /simplify: largestRemainder (num.ts) is shared by the grid quantizer (quantizeRow, ties to the first action)
// and the Study's whole percentages (pctRow, ties to the smaller frequency, float noise ignored).
import { describe, expect, it } from 'vitest';
import { largestRemainder } from '../src/lib/num';
import { quantizeRow } from '../src/lib/preflopGridBuild';

describe('largestRemainder', () => {
  it('sums to the total; the largest remainders get the extra units', () => {
    expect(largestRemainder([33.4, 33.3, 33.3], 100)).toEqual([34, 33, 33]);
    expect(largestRemainder([0.6, 0.6, 98.8], 100)).toEqual([1, 0, 99]);
    expect(largestRemainder([0, 0], 0)).toEqual([0, 0]);
  });
  it('equal remainders follow the tie rule (default: the first index)', () => {
    expect(largestRemainder([0.5, 99.5], 100)).toEqual([1, 99]);
    expect(largestRemainder([99.5, 0.5], 100, (a, b) => b - a)).toEqual([99, 1]);
  });
  it('eps / remScale absorb float noise (14.4999… floors to 14 but ties with .5)', () => {
    const raw = [0.145 * 100, 0.855 * 100];
    expect(largestRemainder(raw, 100, (a, b) => raw[a] - raw[b] || a - b, { eps: 1e-9, remScale: 1e6 })).toEqual([15, 85]);
  });
  it('quantizeRow: 200 units, ties to the first action, an all-zero row is pure first action', () => {
    expect(quantizeRow([0.25, 0.75])).toEqual([50, 150]);
    expect(quantizeRow([1 / 3, 1 / 3, 1 / 3])).toEqual([67, 67, 66]);
    expect(quantizeRow([0, 0, 0])).toEqual([200, 0, 0]);
    expect(quantizeRow([-0.1, 0.5, 0.5])).toEqual([0, 100, 100]);
  });
});
