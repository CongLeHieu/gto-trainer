// The SB's limp in the bot game (B-46b): limped and raised-limp pots, the over-folder's answers, the unnamed bot's notes.
import { describe, expect, it } from 'vitest';
import { rangeWeight } from '../src/lib/hands';
import { botOf, exploitPreflop, GTO_BOT } from '../src/lib/play/bots';
import { addHiddenHand, newSession } from '../src/lib/play/hidden';
import { playHand, PlayView } from '../src/lib/play/playHand';
import { botPlay } from '../src/lib/play/review';
import { bbSeat, huSpot, PLAY_SPOTS, PlaySpot, playGame } from '../src/lib/play/spots';
import { preflopSpot } from '../src/lib/postflop/preflopSpot';
import type { ActionKind } from '../src/lib/postflop/postflop';
import type { PreflopOpenerResult } from '../src/lib/preflop';
import type { PreflopSolution } from '../src/lib/preflopService';
import { nodeDeps, preflopOf } from './playHelpers';
import { shippedTieMatrix } from './helpers';

const SB25 = PLAY_SPOTS.find((s) => s.id === 'sb25')!;
/** Picks the given kinds in order, then checks or calls. */
const script = (...kinds: ActionKind[]) => {
  const left = [...kinds];
  return (v: PlayView) => {
    const o = v.ask!.options, want = left.shift(), i = o.findIndex((x) => x.kind === want);
    return i >= 0 ? i : Math.max(0, o.findIndex((x) => x.kind === 'check' || x.kind === 'call'));
  };
};
const kinds = (v: PlayView) => v.log.filter((d) => d.street === 'preflop').map((d) => d.options[d.chosen].kind);
/** The first hand whose preflop action is `line`. */
async function find(spot: PlaySpot, opens: boolean, line: string, mine: ActionKind[], bot = GTO_BOT): Promise<PlayView> {
  for (let seed = 1; seed < 300; seed++) {
    const v = await playHand(spot, opens, seed, nodeDeps(script(...mine), { iterations: 10 }), bot);
    if (kinds(v).join(' ') === line) return v;
  }
  throw new Error(`no hand goes ${line}`);
}
const flopPot = (v: PlayView) => v.log.find((d) => d.street === 'flop')!.pot;

describe.each([['at the full table', SB25, 3], ['heads-up', huSpot(32), 3.5]] as const)('limped pots %s', (_, spot, iso) => {
  it('limp, check: a flop with the blinds and the ante, both sides may bet', async () => {
    const v = await find(spot, true, 'call check', ['call']);
    expect(v.log[0].options.map((o) => o.label).slice(0, 2)).toEqual(['Fold', 'Limp']);
    expect(v.log[1].options.map((o) => o.label)[0]).toBe('Check');
    expect(flopPot(v)).toBeCloseTo(3, 6);
    const first = v.log.find((d) => d.street === 'flop')!;
    expect(first.options.map((o) => o.kind)).toContain('bet'); // nobody raised, so the first to act may bet
    expect(first.who).toBe(spot.players === 2 ? 'bot' : 'hero');
  }, 60_000);

  it('limp, raise, call: both raises in the pot, OOP acts first', async () => {
    const v = await find(spot, false, 'call raise call', ['raise']);
    expect(flopPot(v)).toBeCloseTo(2 * iso + 1, 6);
    const flop = v.log.filter((d) => d.street === 'flop' && d.options.length > 1);
    expect(flop[0].who).toBe(spot.players === 2 ? 'hero' : 'bot'); // OOP opens the flop, whoever raised
  }, 60_000);

  it('the BB cannot fold to a limp, and a limp folded to an all-in loses 1bb', async () => {
    const v = await find(spot, false, 'call allin fold', ['allin']);
    expect(v.log[1].options.map((o) => o.kind)).not.toContain('fold');
    expect(v.result).toMatchObject({ end: 'fold', winner: 'hero', net: 1 });
  }, 60_000);
});

describe('limps against a flawed or unnamed bot', () => {
  it('the over-folder folds its limps more, and raising them pays more', async () => {
    for (const spot of [SB25, huSpot(28)]) {
      const g = playGame(spot), bb = bbSeat(spot), res = (await preflopOf(g, spot.opener)) as PreflopSolution, x = exploitPreflop(shippedTieMatrix(), g, res, botOf('folder'), true);
      // among the hands that limped
      const folds = (r: PreflopOpenerResult, n: 'vsIso' | 'vsLimpJam') => {
        const limp = r.open.freq[r.open.actions.indexOf('call')];
        return rangeWeight([...r[n][bb]!.freq[0]].map((f, h) => f * limp[h])) / rangeWeight([...limp]);
      };
      expect(folds(x, 'vsIso')).toBeGreaterThan(folds(res, 'vsIso') + 0.02);
      expect(folds(x, 'vsLimpJam')).toBeGreaterThan(folds(res, 'vsLimpJam') + 0.02);
      const raises = (r: PreflopOpenerResult) => 1 - rangeWeight([...r.vsLimp[bb]!.freq[r.vsLimp[bb]!.actions.indexOf('call')]]);
      expect(raises(x)).toBeGreaterThan(raises(res));
      for (let h = 0; h < 169; h++) expect(x.vsLimp[bb]!.freq.reduce((s, f) => s + f[h], 0)).toBeCloseTo(1, 6);
    }
  });

  it('checking behind the over-folder is playable though the best exploit always raises', async () => {
    const v = await find(SB25, false, 'call check', [], botOf('folder'));
    expect(v.result).not.toBeNull();
    expect(v.log.some((d) => d.street === 'flop')).toBe(true);
  }, 60_000);

  it('a raise over a limp is no 3-bet: neither a light call of one, nor in the notes', async () => {
    const v = await find(SB25, false, 'call raise call', ['raise']);
    expect(botPlay(v.log, 2)).not.toBe('call 3-bet nhẹ');
    const s = addHiddenHand(newSession(SB25, 'bb', () => 0.5), v);
    expect(s.steps.filter((x) => x.street === 'preflop').map((x) => x.node)).toEqual(['other']);
  }, 60_000);

  it('the ranges of the limped pots come from the limp branch', async () => {
    const res = (await preflopOf(playGame(SB25), 7)) as PreflopSolution, limp = preflopSpot(playGame(SB25), res, 8, 'limpPot')!, iso = preflopSpot(playGame(SB25), res, 8, 'isoPot')!;
    expect([limp.pot, limp.seats, limp.oopRaised]).toEqual([3, [7, 8], true]);
    expect([iso.pot, iso.seats, iso.oopRaised]).toEqual([7, [7, 8], false]);
    expect(limp.stack).toBeCloseTo(iso.stack + 2, 6);
    expect(preflopSpot({ ...playGame(SB25), sbLimp: undefined }, (await preflopOf({ ...playGame(SB25), sbLimp: undefined }, 7)) as PreflopSolution, 8, 'limpPot')).toBeNull();
  });
});

describe('a 3-bet the solution never calls (heads-up 22bb)', () => {
  it('the flop still has a range for the player who calls it: the raised hands that lose least by calling', async () => {
    const game = playGame(huSpot(22)), res = (await preflopOf(game, 0)) as PreflopSolution, of = (s: { actions: string[]; freq: ArrayLike<number>[] }, a: string) => s.freq[s.actions.indexOf(a)];
    const raise = of(res.open, 'raise'), call = of(res.vs3bet[1]!, 'call');
    expect(rangeWeight(Array.from(raise, (x, h) => x * call[h]))).toBeLessThan(0.03 * rangeWeight(raise));
    const s = preflopSpot(game, res, 1, 'threeBetPot', true)!, sb = s.seats.indexOf(0);
    expect(s.shares[sb] / rangeWeight(raise)).toBeGreaterThan(0.14);
    expect(s.shares[sb] / rangeWeight(raise)).toBeLessThan(0.3);
    s.ranges[sb].forEach((w, h) => { if (w > 0) expect(raise[h]).toBeGreaterThan(0); });
    // where the solution does call, nothing is added
    const g40 = playGame(huSpot(40)), r40 = (await preflopOf(g40, 0)) as PreflopSolution;
    expect(preflopSpot(g40, r40, 1, 'threeBetPot', true)).toEqual(preflopSpot(g40, r40, 1, 'threeBetPot'));
  }, 60_000);
});
