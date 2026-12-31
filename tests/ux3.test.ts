import { describe, expect, it } from 'vitest';
import { parseLast, SECTIONS, sectionOf, entryIn, stepOf } from '../src/components/places';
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

describe('history entries (UX-3a)', () => {
  it('reads back only entries of the app', () => {
    expect(entryIn({ place: 'icm', i: 3, overlay: true })).toEqual({ place: 'icm', i: 3, overlay: true });
    expect(entryIn({ place: 'icm' })).toEqual({ place: 'icm', i: 0 }); // an entry of the version before
    expect(entryIn({ place: 'nope', i: 1 })).toBeNull();
    expect(entryIn({ place: 'icm', i: 'x', overlay: 1 })).toEqual({ place: 'icm', i: 0 });
    expect(entryIn(null)).toBeNull();
  });
  it('Back closes an open panel, and passes over the entry a closed one left; Forward does not', () => {
    const view = { place: 'icm', i: 1 } as const, panel = { place: 'icm', i: 2, overlay: true } as const, next = { place: 'plan', i: 3 } as const;
    expect(stepOf(panel, view, true)).toBe('close');
    expect(stepOf(panel, view, false)).toBe('pass');
    expect(stepOf(panel, next, false)).toBe('show');
    expect(stepOf(next, panel, false)).toBe('show');
    expect(stepOf(next, view, false)).toBe('show');
    expect(stepOf({ ...panel, i: 4 }, view, false)).toBe('show'); // a jump in the browser's history menu lands where it was sent
  });
});
