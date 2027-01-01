// Bounties in pots that are played on (B-129, docs/PREFLOP.md §12).
import { describe, expect, it } from 'vitest';
import { matrixTables } from '../src/lib/chips';
import { HAND_BY_LABEL, HAND_CLASSES } from '../src/lib/hands';
import { type PreflopGame, preflopSeatValues, preflopWalkValue, resultProfile, solvePreflopOpener } from '../src/lib/preflop';
import { preflopIcmPayoff } from '../src/lib/preflopIcm';
import type { MultiGame } from '../src/lib/pushfoldMulti';
import { BUST_KNOTS, bustFit, pairBust } from '../src/lib/realization';
import { shippedTieMatrix } from './helpers';

const m = shippedTieMatrix(), N = HAND_CLASSES.length, { w, invRowW } = matrixTables(m), idx = (l: string) => HAND_BY_LABEL.get(l)!.index;

describe('how often a hand takes the other player\'s last chips', () => {
  const at = (spr: number, h: string, x: string) => { const i = idx(h) * N + idx(x); return pairBust(m, spr)[i] / (w[i] * invRowW[idx(h)]); };
  it('is the all-in equity with nothing behind, and falls with every chip behind', () => {
    expect(at(0, 'AA', 'KQo')).toBeCloseTo(m.eq[idx('AA') * N + idx('KQo')], 6);
    for (const [h, x] of [['AA', 'KQo'], ['76s', 'AKo'], ['72o', 'QQ']] as const) for (let s = 0.25; s < 12; s += 0.25) expect(at(s, h, x)).toBeLessThan(at(s - 0.25, h, x));
  });
  it('strong hands win bounties far more often than their equity says', () => {
    expect(at(2, 'AA', 'KQo') / at(2, 'JTo', 'KQo')).toBeGreaterThan(4);
    expect(bustFit(1)).toEqual({ fit: BUST_KNOTS[1][1], power: BUST_KNOTS[1][2] });
  });
});

it('the values of a sub-game with bounties agree with its strategy, and nobody gets a bounty he cannot win', () => {
  const g: PreflopGame = { n: 3, stackBb: 30, stacks: [40, 30, 14], ante: { type: 'bb', amount: 1 }, openBb: 2 };
  const game = { stacks: g.stacks!.slice(), ante: g.ante, mode: 'chipEV', bounty: { units: [1, 1, 1], share: 0.5, progressive: 0.5, buyIn: 24 } } as unknown as MultiGame;
  const solve = (units: number[]) => {
    const payoff = preflopIcmPayoff({ ...game, bounty: { ...game.bounty!, units } }), foldValue = preflopWalkValue(g, payoff);
    const r = solvePreflopOpener(m, g, 0, { payoff, foldValue, maxIterations: 300 });
    return { r, v: preflopSeatValues(m, g, 0, resultProfile(r), { payoff, foldValue }), own: HAND_CLASSES.reduce((t, c, h) => t + (c.combos.length / 1326) * r.open.ev.reduce((x, e, a) => x + e[h] * r.open.freq[a][h], 0), 0) };
  };
  const none = solve([0, 0, 0]), all = solve([1, 1, 1]);
  expect(all.v[0]).toBeCloseTo(all.own, 2);
  expect(all.v.reduce((a, x) => a + x, 0)).toBeGreaterThan(none.v.reduce((a, x) => a + x, 0) + 0.1); // the bounties come on top of the chips
  expect(none.v.reduce((a, x) => a + x, 0)).toBeCloseTo(84, 6);
  expect(all.v[0]).toBeGreaterThan(none.v[0] + 0.1);
  // Only the big stack has a bounty: nobody covers him, so nothing changes.
  const safe = solve([1, 0, 0]);
  safe.r.open.freq.forEach((f, a) => f.forEach((x, h) => expect(Math.abs(x - none.r.open.freq[a][h])).toBeLessThan(1e-9)));
}, 60000);

// QA B-129 P-1: a short stack that won all-in against two deeper callers lost part of the pot to them.
it('bounties of 0 change nothing, also for a 12bb stack all-in beside two deep ones', () => {
  const g: PreflopGame = { n: 4, stackBb: 30, stacks: [50, 30, 12, 30], ante: { type: 'bb', amount: 1 }, openBb: 2 };
  const game = { stacks: g.stacks!.slice(), ante: g.ante, mode: 'chipEV', bounty: { units: [0, 0, 0, 0], share: 0.5, progressive: 0.5, buyIn: 24 } } as unknown as MultiGame;
  const payoff = preflopIcmPayoff(game), opts = { maxIterations: 200, target: 0, foldValue: preflopWalkValue(g) };
  for (const k of [0, 2]) {
    const a = solvePreflopOpener(m, g, k, opts), b = solvePreflopOpener(m, g, k, { ...opts, payoff });
    for (const [x, y] of [[a.open, b.open], ...(k === 0 ? [[a.vsRaise[2]!, b.vsRaise[2]!], [a.vsRaise[1]!, b.vsRaise[1]!]] : [])]) y.ev.forEach((e, i) => e.forEach((v, h) => expect(Math.abs(v - x.ev[i][h])).toBeLessThan(0.02)));
  }
}, 60000);
