// B-68: ICM + FGS (pushfoldMulti fgs): the next hand's game, its value, and what it changes.
import { describe, expect, it } from 'vitest';
import { HAND_CLASSES, rangePercent } from '../src/lib/hands';
import { icmEquity } from '../src/lib/icm';
import {
  fgsMaxHands, futureGames, futureValue, gameFromSettings, gameKey, gameUtility, matrixTables, multiGameErrors, MultiGame, solveMultiPushFold,
} from '../src/lib/pushfoldMulti';
import { studyGames, StudyChoice } from '../src/lib/study';
import { sitePreset, withStage } from '../src/lib/tournament';
import { BB_ANTE, m, sum } from './helpers';

const mt = matrixTables(m);
const FT = [0.4, 0.25, 0.15, 0.1, 0.06, 0.04];
const game = (stacks: number[], patch: Partial<MultiGame> = {}): MultiGame => ({ stacks, ante: BB_ANTE, mode: 'icm', payouts: FT, field: [], fgs: 1, ...patch });
const has = (gs: MultiGame[], stacks: number[]) => gs.some((g) => g.stacks.length === stacks.length && g.stacks.every((x, i) => Math.abs(x - stacks[i]) < 1e-9));

describe('the next hand', () => {
  // [BTN 10, SB 8, BB 5], BB ante 1: BTN posts the next big blind.
  const next = futureGames(game([10, 8, 5]));
  it('the button moves on: the first to act is the next big blind', () => {
    expect(has(next, [7.5, 5.5, 10])).toBe(true); // BB walk: SB (now BTN) lost 0.5, BB (now SB) won it, BTN is BB
    expect(next.every((g) => g.fgs === 0)).toBe(true);
  });
  it('a busted player leaves; the big blind is the next player still in', () => {
    // BTN and BB all-in for 4bb (BB 5 − ante 1): the winner also takes the ante and the SB's 0.5.
    expect(has(next, [7.5, 15.5])).toBe(true); // BB busted: SB (now SB/BTN), BTN is BB
    // BTN busts in a 3-handed game where he is shortest: SB is BB, the old BB is SB/BTN.
    expect(has(futureGames(game([3, 8, 9])), [12.5 - 0, 7.5])).toBe(true);
  });
  it('PKO: the winner of a bust-out carries the progressive half of the loser\'s bounty', () => {
    const g = game([10, 8, 5], { bounty: { units: [1, 2, 3], share: 0.5, progressive: 0.5, buyIn: 0.01 } });
    const hu = futureGames(g).find((x) => has([x], [7.5, 15.5]))!;
    expect(hu.bounty!.units).toEqual([2, 2.5]); // SB 2, BTN 1 + 3 × 0.5
  });
  it('nothing to play on when one player is left at the table; no FGS in chipEV', () => {
    expect(futureGames(game([5, 5.5])).every((g) => g.stacks.length === 2)).toBe(true);
    expect(futureGames(game([10, 8, 5], { mode: 'chipEV' }))).toEqual([]);
  });
});

describe('the number of hands', () => {
  it('fgsMaxHands: 3 hands up to 3 players, 2 up to 5, else 1; other values are rejected', () => {
    expect([2, 3, 4, 5, 6, 9].map(fgsMaxHands)).toEqual([3, 3, 2, 2, 1, 1]);
    for (const fgs of [-1, 0.5, 1.5, NaN, 3]) expect(multiGameErrors(game([4, 9, 14, 7], { fgs })).join()).toMatch(/FGS/);
    for (const fgs of [undefined, 0, 1, 2]) expect(multiGameErrors(game([4, 9, 14, 7], { fgs }))).toEqual([]);
  });
  it('gameUtility (preflop ICM) is plain ICM, also for an FGS game', () => {
    const f = [0, 13, 14, 7];
    expect(gameUtility(game([4, 9, 14, 7], { fgs: 1 })).util(f)).toEqual(gameUtility(game([4, 9, 14, 7], { fgs: 0 })).util(f));
  });
  it('a 3bb stack one seat after UTG tightens with 1 hand and loosens with 2 (its blind is seen): the UI warns', () => {
    const p = [1, 2].map((fgs) => solveMultiPushFold(m, game([10, 3, 10, 10], { fgs })).push[1].reduce((a, b) => a + b, 0));
    expect(p[1]).toBeGreaterThan(p[0]);
  }, 60_000);
});

describe('the value of a hand', () => {
  it('only moves $EV between the players: Σ = the prizes left', () => {
    for (const fgs of [0, 1]) expect(sum(Array.from(futureValue(mt, game([4, 9, 14, 7], { fgs }))))).toBeCloseTo(sum(FT.slice(0, 4)), 12);
  });
  it('winner takes all = the chipEV of the hand / all chips (heads-up)', () => {
    const v = futureValue(mt, game([8, 12], { payouts: [1], fgs: 0 }));
    const r = solveMultiPushFold(m, game([8, 12], { mode: 'chipEV' }), { evs: true, target: 0.0005 });
    const sb = sum(HAND_CLASSES.map((h, i) => (h.combos.length / 1326) * (r.push[0][i] * r.evs!.push[0][i] + (1 - r.push[0][i]) * r.evs!.pushFold[0])));
    expect(v[0]).toBeCloseTo(sb / 20, 3);
  });
  it('having to post the blinds next costs $EV against plain ICM', () => {
    const stacks = [10, 10, 10, 10];
    const v = futureValue(mt, game(stacks, { fgs: 0 }));
    const icm = icmEquity(stacks, FT);
    expect(v[3]).toBeLessThan(icm[3]); // the BB (blind + ante)
    expect(v[0]).toBeGreaterThan(icm[0]);
  });
});

describe('ICM + FGS against plain ICM', () => {
  const stacks = [3, 8, 14, 6, 9];
  const plain = solveMultiPushFold(m, game(stacks, { fgs: 0 }));
  const fgs = solveMultiPushFold(m, game(stacks));
  it('a short stack about to post the blinds shoves much wider', () => {
    expect(fgs.converged).toBe(true);
    expect(rangePercent(fgs.push[0])).toBeGreaterThan(rangePercent(plain.push[0]) + 20);
  });
  it('fgs 0 is plain ICM', () => {
    const { fgs: _f, ...g } = game(stacks);
    expect(solveMultiPushFold(m, g)).toEqual(plain);
  });
});

describe('settings and Study', () => {
  const s = withStage(sitePreset('gg'), 'finalTable');
  const choice: StudyChoice = { mode: 'icm', stackSource: 'uniform', uniformBb: 10, pko: false, action: 'open', heroFromBb: 2, openerFromBb: 2 };
  it('the hands are capped by the table size, only in ICM, and part of the game key', () => {
    const g = gameFromSettings(s, { ...choice, fgs: 3 }).game;
    expect(g.fgs).toBe(fgsMaxHands(g.stacks.length));
    expect(gameFromSettings(s, { ...choice, mode: 'chipEV', fgs: 3 }).game.fgs).toBeUndefined();
    expect(gameKey(g)).not.toBe(gameKey(gameFromSettings(s, choice).game));
  });
  it('comparison ICM ↔ FGS', () => {
    const sp = studyGames(s, { ...choice, mode: 'chipEV' }, 'fgs');
    expect(sp.labels).toEqual(['ICM', 'ICM + FGS 1 ván']);
    expect(sp.games.map((g) => g.game.fgs ?? 0)).toEqual([0, 1]);
  });
});
