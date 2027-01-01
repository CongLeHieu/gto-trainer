// The oval table of the practice screens (RD-2): seats, rim and the chips in front of every seat.
import { describe, expect, it } from 'vitest';
import { ovalPetals, seatAngle } from '../src/components/oval';
import { pushFoldBets, pushFoldPrice } from '../src/lib/drill';

describe('oval table', () => {
  it('the player is at the bottom, the others follow clockwise (left first), all above him and mirrored', () => {
    for (let n = 2; n <= 9; n++) {
      const a = Array.from({ length: n }, (_, k) => seatAngle(k, n));
      expect(a[0]).toBe(0);
      for (let k = 1; k < n; k++) {
        expect(a[k]).toBeGreaterThan(a[k - 1]);
        expect(a[k] + a[n - k]).toBeCloseTo(2 * Math.PI, 9);
        expect(Math.cos(a[k])).toBeLessThan(0.63);
      }
      // Clockwise seen from above: the seat after the player's is on his left.
      if (n > 2) expect(-Math.sin(a[1])).toBeLessThan(0);
    }
  });

  it('the rim is closed: as many brush strokes as petals, finite numbers', () => {
    const { line, fill } = ovalPetals(342, 316, 20);
    expect(line.match(/M/g)).toHaveLength(39);
    expect(fill.match(/Z/g)).toHaveLength(39);
    expect(line + fill).not.toMatch(/NaN|Infinity/);
  });
});

describe('pushFoldBets', () => {
  const g = { stacks: [10, 15, 20, 30], ante: { type: 'bb' as const, amount: 1 } };
  it('first in: only the blinds are in front', () => {
    expect(pushFoldBets(g, { action: 'open', hero: 1, opener: 1 })).toEqual([0, 0, 0.5, 1]);
  });
  it('facing a shove: the whole stack of the shover, and the pot counts it', () => {
    const node = { action: 'call' as const, hero: 3, opener: 0 };
    expect(pushFoldBets(g, node)).toEqual([10, 0, 0.5, 1]);
    expect(pushFoldPrice(g, node).pot).toBe(12.5);
  });
});
