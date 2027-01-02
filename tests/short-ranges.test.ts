// B-135: with a few bb the one-caller solution shoves and calls nearly every hand; real ranges are about a third of that.
import { describe, expect, it } from 'vitest';
import { HAND_CLASSES } from '../src/lib/hands';
import { overcallEv } from '../src/lib/overcall';
import { solveMultiPushFold } from '../src/lib/pushfoldMulti';
import { rangeWidth, realStrategy, secondCaller } from '../src/lib/shortRanges';
import { canPlayOut, HandPlan, HandResult, HeroStop, resolveHand, sideStart } from '../src/lib/tourneyRun';
import { shippedTieMatrix } from './helpers';

const m = shippedTieMatrix(), idx = (l: string) => HAND_CLASSES.findIndex((h) => h.label === l);
const game = (stacks: number[]) => ({ stacks, ante: { type: 'bb' as const, amount: 1 }, mode: 'chipEV' as const });
const solve = (stacks: number[]) => { const raw = solveMultiPushFold(m, game(stacks), { evs: false }); return { raw, real: realStrategy(game(stacks), raw) }; };

describe('push/fold ranges with few bb', () => {
  it('3bb: no seat but the small blind shoves most hands, and no seat before the blinds calls half of them', () => {
    const { raw, real } = solve(Array(8).fill(3));
    expect(rangeWidth(raw.push[0])).toBeGreaterThan(80);
    expect(rangeWidth(real.push[0])).toBeLessThan(40);
    expect(rangeWidth(real.call[0][1])).toBeLessThan(35);
    expect(real.push[0][idx('AA')]).toBeGreaterThan(0.99);
    expect(real.push[0][idx('72o')]).toBe(0);
    expect(real.off.slice(0, 6).every(Boolean)).toBe(true);
  });
  it('a deep stack does not shove wide because a short one sits behind him', () => {
    const { raw, real } = solve([12, 3, 12, 12, 12, 12, 12, 12]);
    expect(rangeWidth(raw.push[0])).toBeGreaterThan(30);
    expect(rangeWidth(real.push[0])).toBeLessThan(20);
  });
  it('8bb: the calls lose a few points, no grade is in doubt', () => {
    const { raw, real } = solve(Array(8).fill(8)), loss = raw.call[0].slice(1).map((r, j) => rangeWidth(r) - rangeWidth(real.call[0][j + 1]));
    expect(real.off.some(Boolean)).toBe(false);
    expect(Math.max(...loss)).toBeLessThan(5);
  });
  it('10bb and more: the solution stays as it is', () => {
    for (const bb of [10, 12]) {
      const { raw, real } = solve(Array(8).fill(bb));
      expect(real.off.some(Boolean)).toBe(false);
      real.push.slice(0, 7).forEach((r, p) => expect(rangeWidth(r)).toBeCloseTo(rangeWidth(raw.push[p]), 6));
      real.call[0].slice(1).forEach((r, j) => expect(rangeWidth(r)).toBeCloseTo(rangeWidth(raw.call[0][j + 1]), 6));
    }
  });
  it('one caller is right blind against blind and near the money: nothing is cut', () => {
    const { raw, real } = solve([6, 6]);
    expect(real.call[0][1]).toEqual(raw.call[0][1]);
    expect(real.off[0]).toBe(false);
    const sat = { ...game([9, 10, 6, 3, 7, 14, 4, 9]), mode: 'icm' as const, payouts: Array(7).fill(1 / 7) }, icm = solveMultiPushFold(m, sat, { evs: false });
    expect(secondCaller(icm, 1, 8)).toBeLessThan(0.1);
    expect(realStrategy(sat, icm).push[1]).toEqual(icm.push[1]);
  });
  it('a blind with 3bb still calls a deep shove for the price, and the shover keeps his grades', () => {
    const { raw, real } = solve([10, 10, 10, 10, 10, 10, 10, 4]);
    expect(real.call[0][7]).toEqual(raw.call[0][7]);
    expect(real.off[0]).toBe(false);
  });
  it('the blinds call more against a wider shove', () => {
    const { real } = solve(Array(8).fill(4));
    expect(rangeWidth(real.call[5][6])).toBeGreaterThan(rangeWidth(real.call[0][6]) + 5);
  });
  it('his own shove with 3bb is valued against those ranges: aces shove, 94o folds', () => {
    const stacks = Array(8).fill(3), { real } = solve(stacks);
    const ev = (label: string) => {
      const h = idx(label), c = HAND_CLASSES[h].combos[0], rest = Array.from({ length: 52 }, (_, i) => i).filter((x) => !c.includes(x));
      const cards = stacks.map((_, p) => (p ? [rest[2 * p], rest[2 * p + 1]] : [c[0], c[1]]) as [number, number]);
      const plan = { no: 1, stacks, game: game(stacks), heroPos: 0, cards, cls: stacks.map((_, p) => (p ? 0 : h)), u: stacks.map(() => 0.5), board: rest.slice(-5), left: 500, labels: stacks.map((_, p) => `S${p}`) } as unknown as HandPlan;
      const turn = resolveHand(plan, real) as HeroStop;
      expect(canPlayOut(plan, turn, real)).toBe(true);
      return overcallEv(plan, real, turn, 6000)!;
    };
    expect(ev('AA').diff).toBeGreaterThan(1);
    expect(ev('94o').diff).toBeLessThan(-0.3);
  });
  it('side pot: a seat behind a shove and a call has the hands it really goes in with, not all that would call the shove alone', () => {
    const stacks = [8, 11, 11, 11, 11, 11], { real } = solve(stacks), labels = ['AA', 'KK', '72o', 'KQs', '94o', '83o'];
    const cards = labels.map((l) => [...HAND_CLASSES[idx(l)].combos[0]] as [number, number]), used = new Set(cards.flat());
    const plan = { no: 1, stacks, game: game(stacks), heroPos: 1, cards, cls: labels.map(idx), u: stacks.map(() => 0.5), board: Array.from({ length: 52 }, (_, i) => i).filter((c) => !used.has(c)).slice(0, 5), left: 500, labels: stacks.map((_, p) => `S${p}`) } as unknown as HandPlan;
    const { reach } = sideStart(plan, real, resolveHand(plan, real, 'play') as HandResult)!;
    expect(reach[3][idx('KQs')]).toBe(1);
    HAND_CLASSES.forEach((_, h) => {
      const goes = (resolveHand({ ...plan, cls: plan.cls.map((c, p) => (p === 3 ? h : c)), u: stacks.map(() => 0) }, real, ['play', 'play']) as HandResult).acts[3] === 'call'; // not with the hands that go over the top
      expect(reach[3][h] > 0).toBe(goes);
    });
    expect(reach[3].filter((x) => x > 0).length).toBeLessThan(real.call[0][3].filter((x) => x > 0).length);
  });
});
