// The oval table of the practice screens (RD-2): seats, rim and the chips in front of every seat.
import { contested } from '../src/lib/play/tableHand';
import { describe, expect, it } from 'vitest';
import { ovalPetals, seatAngle } from '../src/components/oval';
import { pushFoldPrice } from '../src/lib/drill';
import { priceText } from '../src/lib/pots';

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

describe('chips on the table (pushFoldPrice)', () => {
  const g = { stacks: [10, 15, 20, 30], ante: { type: 'bb' as const, amount: 1 } };
  it('first in: only the blinds are in front', () => {
    expect(pushFoldPrice(g, { action: 'open', hero: 1, opener: 1 }).bets).toEqual([0, 0, 0.5, 1]);
  });
  it('facing a shove: the whole stack of the shover, and the pot counts it', () => {
    const node = { action: 'call' as const, hero: 3, opener: 0 };
    expect(pushFoldPrice(g, node).bets).toEqual([10, 0, 0.5, 1]);
    expect(pushFoldPrice(g, node).pot).toBe(12.5);
  });
  it('a call that takes the last chip, the blind already in counted', () => {
    const at = (bb: number) => pushFoldPrice({ stacks: [10, 15, 20, bb], ante: { type: 'bb', amount: 1 } }, { action: 'call', hero: 3, opener: 0 }).callAllIn;
    expect([6, 10, 11, 12, 30].map(at)).toEqual([true, true, true, false, false]);
  });
  it('a shove above the hero\'s stack: the table shows every chip, the price only what he can win (QA RD-2 R-1)', () => {
    const big = { stacks: [19, 15, 20, 8], ante: { type: 'bb' as const, amount: 1 } };
    const p = pushFoldPrice(big, { action: 'call', hero: 3, opener: 0 });
    expect(p.total).toBe(21.5);
    expect(p.pot).toBeLessThan(p.total);
    expect(priceText(p)).toMatch(/^Pot 21\.5bb \(bạn thắng được tối đa [\d.]+bb\), call thêm/);
    expect(priceText({ pot: 7.5, toCall: 4 })).toMatch(/^Pot 7\.5bb, call thêm 4bb/);
  });
  it('a seat shows the chips behind: stack less ante less the chips in front (QA RD-5 R-1)', () => {
    const p = pushFoldPrice({ stacks: [10, 15, 20, 30], ante: { type: 'bb', amount: 1 } }, { action: 'call', hero: 3, opener: 0 });
    expect(p.behind).toEqual([0, 15, 19.5, 28]);
    expect(p.total + p.behind.reduce((a, x) => a + x, 0)).toBeCloseTo(75);
  });
  it('a shove nobody calls is not in the pot (QA RD-5 R-8)', () => {
    expect(contested([10, 0, 0.5, 1])).toBeCloseTo(2.5);
    expect(contested([10, 0, 0.5, 10])).toBeCloseTo(20.5);
  });
});
