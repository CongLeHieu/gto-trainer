// Fold or call when the call ends the betting (callPrice.ts): the price on chips and on prizes, and the hand's share against ranges.
import { describe, expect, it } from 'vitest';
import { parseCards, rng } from '../src/lib/cards';
import { callPrice, shareAgainst } from '../src/lib/play/callPrice';
import { comboIndex, NUM_COMBOS } from '../src/lib/postflop/postflop';
import { gameUtility } from '../src/lib/pushfoldMulti';

const range = (...hands: string[]) => { const w = new Float64Array(NUM_COMBOS); for (const h of hands) { const [a, b] = parseCards(h); w[comboIndex(a, b)] = 1; } return w; };
const pair = (s: string) => parseCards(s) as [number, number];

describe('the price of a last call', () => {
  const spot = { hero: 0, rivals: [1], behind: [12, 0, 20], paid: [5, 15, 1], antes: 1, call: 10 };
  it('on chips it is the call over the pot with the call', () => {
    const { need, swing } = callPrice(spot, (f) => f[0]);
    expect(need).toBeCloseTo(10 / 32, 9); // pot 1 + 5 + 15 + 1, call 10
    expect(swing).toBeCloseTo(32, 9);
  });
  it('a bet bigger than his stack: what he cannot call goes back', () => {
    const finals: number[][] = [], { need } = callPrice({ hero: 0, rivals: [1], behind: [6, 2, 20], paid: [5, 18, 1], antes: 1, call: 6 }, (f) => { finals.push(f); return f[0]; });
    expect(need).toBeCloseTo(6 / 24, 9);
    for (const f of finals) expect(f.reduce((a, x) => a + x, 0)).toBeCloseTo(6 + 2 + 20 + 24 + 1, 9);
  });
  it('near the money the call needs more', () => {
    const { util } = gameUtility({ stacks: [17, 15, 21, 4], ante: { type: 'bb', amount: 1 }, mode: 'icm', payouts: [0.5, 0.3, 0.2] });
    const at = { ...spot, behind: [12, 0, 20, 4], paid: [5, 15, 1, 0] };
    expect(callPrice(at, (f) => util(f)[0]).need).toBeGreaterThan(callPrice(at, (f) => f[0]).need + 0.05);
  });
  it('against two, one of them takes the whole pot: the others never split it', () => {
    const { util } = gameUtility({ stacks: [20, 20, 20, 20], ante: { type: 'bb', amount: 0 }, mode: 'icm', payouts: [0.5, 0.3, 0.2] });
    const { need } = callPrice({ hero: 0, rivals: [1, 2], behind: [15, 0, 0, 20], paid: [5, 20, 20, 0], antes: 0, call: 15 }, (f) => util(f)[0]);
    const one = (f: number[]) => util(f)[0], fold = (one([15, 45, 0, 20]) + one([15, 0, 45, 20])) / 2, lose = (one([0, 60, 0, 20]) + one([0, 0, 60, 20])) / 2;
    expect(need).toBeCloseTo((fold - lose) / (one([60, 0, 0, 20]) - lose), 9);
  });
});

describe('the share of the pot against ranges', () => {
  const board = parseCards('Kh 8d 3c 2s 7h');
  it('on the river it counts hands, a tie half', () => {
    expect(shareAgainst(pair('Ks Qd'), board, [range('Kd Jd', 'Kc Qc', 'As Ac', '9s 9c')], rng(1))).toBeCloseTo((1 + 0.5 + 0 + 1) / 4, 9);
  });
  it('against two he has to beat both', () => {
    const one = range('As Ac', '9s 9c');
    expect(shareAgainst(pair('Ks Qd'), board, [one, one], rng(1))).toBeCloseTo(0.25, 9);
  });
  it('before the river the cards to come count', () => {
    const flush = shareAgainst(pair('Ah 5h'), parseCards('Kh 8h 3c 2s'), [range('Ks Kd')], rng(1));
    expect(flush).toBeCloseTo(10 / 44, 9); // nine hearts less the two that pair the board, and three fours for the wheel
    const flop = shareAgainst(pair('Ah Ad'), parseCards('8h 3c 2s'), [range('Ks Kd')], rng(1));
    expect(flop).toBeGreaterThan(0.8);
    expect(flop).toBeLessThan(1);
  });
});
