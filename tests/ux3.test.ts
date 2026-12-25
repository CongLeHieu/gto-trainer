import { describe, expect, it } from 'vitest';
import { parseLast, SECTIONS, sectionOf } from '../src/components/places';
import { chipChop, icmEquity } from '../src/lib/icm';

describe('places (UX-3)', () => {
  it('every view belongs to exactly one section', () => {
    const views = SECTIONS.flatMap((s) => s.views.map(([v]) => v));
    expect(new Set(views).size).toBe(views.length);
    for (const s of SECTIONS) for (const [v] of s.views) expect(sectionOf(v)).toBe(s);
  });
  it('drops stored views that are not of their section', () => {
    expect(parseLast('{"lookup":"icm","drill":"icm","play":7,"x":"plan"}')).toEqual({ lookup: 'icm' });
    for (const bad of [null, '', '{', '[]', 'null', '3']) expect(parseLast(bad)).toEqual({});
  });
});

describe('chipChop', () => {
  it('gives everyone the lowest prize left and splits the rest by chips', () => {
    // 3 left, 50/30/20: floor 20 each, 40 by chips
    const x = chipChop([50, 30, 20], [0.5, 0.3, 0.2])!;
    [0.4, 0.32, 0.28].forEach((v, i) => expect(x[i]).toBeCloseTo(v, 12));
  });
  it('sums to the prizes left and favours the leader over ICM', () => {
    const stacks = [70, 20, 10], payouts = [0.45, 0.27, 0.18, 0.1];
    const x = chipChop(stacks, payouts)!;
    expect(x.reduce((a, b) => a + b, 0)).toBeCloseTo(0.9, 12);
    expect(x[0]).toBeGreaterThan(icmEquity(stacks, payouts)[0]);
  });
  it('equal seats left (satellite): no deal by chips', () => {
    expect(chipChop([60, 20, 15, 5], [1 / 3, 1 / 3, 1 / 3])).toBeNull();
    expect(chipChop([60, 40], [0.5, 0.5])).toBeNull();
  });
  it('unpaid places: nothing is guaranteed', () => {
    const x = chipChop([3, 1], [1])!;
    expect(x[0]).toBeCloseTo(0.75, 12);
  });
});
