// B-128: with ICM the bounties still on the heads are worth something to every chip, so the risk premium of a PKO is lower than the prizes alone say.
import { describe, expect, it } from 'vitest';
import { bubbleFactorMatrix, poolBuyIns } from '../src/lib/icm';
import { bountyPayoff, gameFromSettings, gameUtility, multiGameErrors, solveMultiPushFold } from '../src/lib/pushfoldMulti';
import { preflopIcmGame, preflopIcmPayoff } from '../src/lib/preflopIcm';
import { confrontationBfs, heroChipValue } from '../src/lib/study';
import { bountyMean, sitePreset, type TournamentSettings, withEventType, withFieldSize, withStage } from '../src/lib/tournament';
import { rangePercent } from '../src/lib/hands';
import { m } from './helpers';

const stacks = [30, 60, 14, 22, 12, 35, 10, 41];
const at = (stage: 'bubble' | 'finalTable'): TournamentSettings => ({ ...withStage(withEventType(withFieldSize(sitePreset('gg'), 1000), 'pko'), stage), stacks: stacks.slice() });
const game = (s: TournamentSettings, pko: boolean) => gameFromSettings(s, { mode: 'icm', stackSource: 'settings', uniformBb: 10, pko, fgs: 0 }).game;

describe('ICM with bounties (B-128)', () => {
  it('everything still to be won is shared out: the bounties left, in proportion to the chips', () => {
    const s = at('bubble'), g = game(s, true), pool = poolBuyIns(s.fieldSize, 0.5);
    const heads = 0.5 * bountyMean(1000, s.playersLeft, s.bounty!.progressive) * s.playersLeft;
    expect(g.bounty!.later! * s.playersLeft * s.avgStackBb * pool).toBeCloseTo(heads, 6);
    const no = gameUtility(game(s, false)), yes = gameUtility(g), i = 4, lost = g.stacks.slice();
    lost[i + 1] += lost[i]; lost[i] = 0;
    const value = (u: typeof no, st: number[]) => u.util(st)[i] * u.chipValue;
    expect(value(yes, g.stacks) - value(no, g.stacks)).toBeCloseTo(g.bounty!.later! * g.stacks[i], 9);
    expect(value(yes, lost) - value(no, lost)).toBeCloseTo(0, 9); // out: nothing more to win
    expect(multiGameErrors({ ...g, bounty: { ...g.bounty!, later: -1 } })).toHaveLength(1);
  });
  it('the risk premium near the money drops, and calls that win a bounty get wider', () => {
    const s = at('bubble'), plain = game(s, false), pko = game(s, true), node = { action: 'call' as const, opener: 4, hero: 5 };
    const [a] = confrontationBfs(plain, node), [b] = confrontationBfs(pko, node);
    expect(b.rp).toBeLessThan(0.75 * a.rp);
    expect(b.rp).toBeGreaterThan(0);
    expect(bubbleFactorMatrix(pko.stacks, pko.payouts!, pko.field)[5][4]).toBeCloseTo(a.bf, 9); // the prizes alone: as before
    expect(heroChipValue(pko, 5) - heroChipValue(plain, 5)).toBeCloseTo(pko.bounty!.later!, 9);
    const calls = (g: typeof pko) => rangePercent(solveMultiPushFold(m, g).call[6][7]);
    expect(calls(pko)).toBeGreaterThan(calls(plain) + 8);
    expect(bountyPayoff(pko, 1) / gameUtility(pko).chipValue).toBeGreaterThan(1);
  });
});

// QA realism-10 R-1: the preflop solver counts the later bounties in the chips, and the bounty of this hand (B-129).
it('a preflop game prices chips and bounties as push/fold does', () => {
  const s = { ...withStage(withEventType(withFieldSize(sitePreset('gg'), 1000), 'pko'), 'bubble'), stacks: [30, 25, 14, 22, 12, 35, 10, 41] };
  const r = preflopIcmGame(s, 25, true, { icm: true, bounty: true });
  if ('reason' in r) throw new Error(r.reason);
  const pf = preflopIcmPayoff(r.game), { bounty } = r.game;
  expect(pf.chipValue).toBeCloseTo(gameUtility(r.game).chipValue, 12);
  expect(pf.bounty!(1)).toBeCloseTo(bountyPayoff(r.game, bounty!.units[1]) / pf.chipValue, 12);
  const bust = r.game.stacks.slice(); bust[0] += bust[1]; bust[1] = 0;
  const plain = gameUtility({ ...r.game, bounty: undefined }).util(bust);
  expect(pf.util(bust)[0]).toBeGreaterThan(plain[0]); // the later bounties
  expect(pf.util(bust, 0, 1)[0]).toBeGreaterThan(pf.util(bust)[0]); // and the one of this hand
});
