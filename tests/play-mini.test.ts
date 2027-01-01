// The mini-tournament (T-11d, src/lib/play/miniTourney.ts): matches, blinds, chips, and heads-up hands at any stack.
import { describe, expect, it } from 'vitest';
import { parseCards, rng } from '../src/lib/cards';
import { BOTS } from '../src/lib/play/bots';
import { decodeFlop, fitPot, fitStack, FlopFile, flopFileName, SolvedFlop } from '../src/lib/play/flopSet';
import { flopFile, newEngine, nodeDeps, preflopOf } from './playHelpers';
import {
  addMiniHand, blindOf, chipsBehind, drawOpponents, forcedHand, handsLeft, levelOf, matchOf, MINI_BLINDS, MINI_CHIPS, miniHand, miniPlace, MiniState, nextRound,
  parseMini, roundName, roundWon, startMini,
} from '../src/lib/play/miniTourney';
import { playHand, PlayView } from '../src/lib/play/playHand';
import { flopConfig, flopsOf, hasFlops, HU_RAISE_BB, HU_SPOTS, huSpot, playGame, PlaySpot } from '../src/lib/play/spots';
import { CalledPot, calledPotChips } from '../src/lib/preflop';
import { rangeWeight } from '../src/lib/hands';
import { SAME_SUITS } from '../src/lib/postflop/postflop';

const CONFIG = { size: 4, speed: 'regular' } as const;
/** A finished hand that only moves chips. */
const result = (s: MiniState, net: number): PlayView => ({ ...forcedHand(miniHand(s)), result: { end: 'fold', winner: net > 0 ? 'hero' : 'bot', net, lost: 0, graded: 0, exploitLost: 0, exploitGraded: 0 } });
const step = (s: MiniState, net: number) => addMiniHand(s, miniHand(s), result(s, net));
const withChips = (s: MiniState, hero: number, button: 'hero' | 'bot', hands = 0): MiniState => ({
  ...s, chips: { hero, bot: 2 * MINI_CHIPS - hero }, button, matches: s.matches.map((m, i) => (i === s.round ? { ...m, hands } : m)),
});

describe('mini-tournament', () => {
  it('meets different bots with a weakness, then the GTO bot in the final', () => {
    const rand = rng(1), seen = new Set<string>();
    for (let i = 0; i < 100; i++) {
      const o = drawOpponents(3, rand);
      expect(new Set(o).size).toBe(3);
      expect([o.indexOf('gto'), o.length]).toEqual([2, 3]);
      o.forEach((x) => seen.add(x));
    }
    expect([...seen].sort()).toEqual(BOTS.filter((b) => !b.opensOnly).map((b) => b.id).sort());
    expect(drawOpponents(1, rand)).toEqual(['gto']);
  });

  it('raises the blinds by hands played, and moves the button every hand', () => {
    let s = startMini(CONFIG, 5);
    expect(miniHand(s).stackBb).toBe(40);
    const first = s.button;
    for (let i = 0; i < 10; i++) {
      expect([levelOf(s), handsLeft(s), miniHand(s).bb]).toEqual([0, 10 - i, 50]);
      s = step(s, 0);
      expect(s.button === first).toBe(i % 2 === 1);
    }
    expect([levelOf(s), handsLeft(s), miniHand(s).bb]).toEqual([1, 10, 60]);
    const all = Array.from({ length: 20 }, (_, l) => blindOf(l));
    expect(all.slice(0, MINI_BLINDS.length)).toEqual([...MINI_BLINDS]);
    all.forEach((x, l) => { if (l) expect(x).toBeGreaterThan(all[l - 1]); });
  });

  it('keeps the chips, ends a match when a stack is gone and starts the next one afresh', () => {
    let s = step(startMini(CONFIG, 5), 3);
    expect(s.chips).toEqual({ hero: 2150, bot: 1850 });
    s = step(s, 37);
    expect([s.chips.bot, matchOf(s).won, s.done, roundWon(s)]).toEqual([0, true, false, true]);
    expect(miniPlace({ ...s, matches: s.matches.map((m) => ({ ...m, won: null })) })).toEqual([3, 4]);
    s = nextRound(s);
    expect([s.chips.hero, levelOf(s), matchOf(s).hands, matchOf(s).bot]).toEqual([MINI_CHIPS, 0, 0, 'gto']);
    expect(miniPlace(step(s, -40))).toEqual([2, 2]);
    const won = step(s, 40);
    expect([won.done, roundWon(won), miniPlace(won)]).toEqual([true, false, [1, 1]]);
    expect(miniPlace(step(startMini({ size: 8, speed: 'turbo' }, 1), -40))).toEqual([5, 8]);
    expect([0, 1, 2].map((r) => roundName({ size: 8 }, r))).toEqual(['Tứ kết', 'Bán kết', 'Chung kết']);
  });

  it('plays for what the shorter stack can lose, whoever it is', () => {
    const s = startMini(CONFIG, 5);
    // 20bb against 60bb: the small blind can lose 20, the big blind 19 and the ante
    for (const [hero, button, stack, own, other] of [[1000, 'hero', 21, 0, 39], [1000, 'bot', 20, 0, 41], [3000, 'hero', 20, 41, 0], [3000, 'bot', 21, 39, 0]] as const) {
      const h = miniHand(withChips(s, hero, button));
      expect([h.stackBb, chipsBehind(h, 'hero'), chipsBehind(h, 'bot')]).toEqual([stack, own, other]);
    }
  });

  it('deals a hand the blinds decide: chips stay whole and a covered player busts', () => {
    const base = startMini(CONFIG, 5);
    for (const button of ['hero', 'bot'] as const) for (const hero of [20, 35, 45, 3960, 3980]) {
      const ends = new Set<number>();
      for (let hands = 0; hands < 10; hands++) {
        const s = withChips(base, hero, button, hands), h = miniHand(s);
        expect(h.stackBb).toBeLessThanOrEqual(2);
        const v = forcedHand(h);
        expect(new Set([...v.hero.cards, ...v.bot.cards, ...v.board]).size).toBe(9);
        const next = addMiniHand(s, h, v);
        expect(next.chips.hero + next.chips.bot).toBe(2 * MINI_CHIPS);
        ends.add(next.chips.hero);
        const short = hero < MINI_CHIPS ? 'hero' : 'bot';
        if (v.result!.winner && v.result!.winner !== short) expect(next.chips[short]).toBe(0);
      }
      expect(ends.size).toBeGreaterThan(1);
    }
  });

  it('survives storage and drops a damaged one', () => {
    const s = step(startMini(CONFIG, 5), 3);
    const copy = (over: object) => parseMini(JSON.parse(JSON.stringify({ ...s, ...over })));
    expect(copy({})).toEqual(s);
    expect(miniHand(copy({})!)).toEqual(miniHand(s));
    for (const bad of [{ v: 2 }, { chips: { hero: 1, bot: 2 } }, { round: 5 }, { matches: [] }, { chips: { hero: 4000, bot: 0 } }, { mistakes: [{}] }, { button: 'x' }, { config: { size: 3, speed: 'regular' } }]) expect(copy(bad)).toBeNull();
    expect(parseMini(null)).toBeNull();
  });
});

const preflopChips = (stack: number, pot: CalledPot) => calledPotChips(playGame(huSpot(stack)), 0, 1, pot);

describe('heads-up hands', () => {
  it('take the flops of the nearest depth, and are push/fold when short', () => {
    expect([40, 35, 34, 26, 25, 20, 19, 12.5].map((x) => huSpot(x).id)).toEqual(['hu40', 'hu40', 'hu30', 'hu30', 'hu22', 'hu22', 'hu17', 'hu17']);
    expect(huSpot(HU_RAISE_BB - 0.1).pots).toEqual([]);
    expect(playGame(huSpot(8)).allowRaise).toBe(false);
  });

  /** Mostly calls; raises and bets now and then. */
  const policy = (seed: number) => {
    const r = rng(seed);
    return (v: PlayView) => {
      const o = v.ask!.options, calm = o.findIndex((x) => x.kind === 'call' || x.kind === 'check');
      return r() < 0.3 || calm < 0 ? (v.street === 'preflop' ? Math.max(1, o.findIndex((x) => x.kind === 'raise')) : o.length - 1) : calm;
    };
  };
  it.each([[38.2], [29.3], [22.6], [13.1], [8.4], [2.6]])('at %sbb: chips add up and nobody loses more than the stack', async (stack) => {
    const streets = new Set<string>();
    for (let seed = 1; seed <= 8; seed++) {
      const views: PlayView[] = [], opens = seed % 2 === 0;
      const v = await playHand(huSpot(stack), opens, seed, nodeDeps(policy(seed), { iterations: 10, views }), BOTS[seed % BOTS.length]);
      for (const w of views) expect(w.stack.hero + w.stack.bot + (w.status === 'done' ? 0 : w.pot)).toBeCloseTo(2 * (stack - 1) + 1, 6);
      const net = v.result!.net;
      expect(net).toBeGreaterThanOrEqual(-stack - 1e-9);
      expect(net).toBeLessThanOrEqual(stack + 1e-9);
      const allIn = v.stack.hero < 1e-9 && v.result!.end === 'showdown' && v.result!.winner;
      if (allIn) expect(Math.abs(net)).toBeCloseTo(v.result!.winner === 'hero' ? (opens ? stack : stack - 1) : opens ? stack - 1 : stack, 6);
      expect(new Set([...v.hero.cards, ...v.bot.cards, ...v.board]).size).toBe(4 + v.board.length);
      v.log.forEach((d) => { streets.add(d.street); if (d.who === 'hero' && d.grade) expect(Math.min(...d.loss!)).toBeCloseTo(0, 6); });
    }
    expect(streets.has('flop')).toBe(stack >= HU_RAISE_BB);
  }, 60_000);

  it('lets the bot fold its small blind, about as often as the solver does', async () => {
    let folds = 0;
    const N = 400, spot = huSpot(33), res = await preflopOf(playGame(spot), 0);
    for (let seed = 0; seed < N; seed++) {
      // only the bot's first action counts: the hand stops when the player is asked
      const stop = new Error('asked'), v = await playHand(spot, false, seed, nodeDeps(() => { throw stop; })).catch((e) => { if (e !== stop) throw e; return null; });
      if (v) { folds++; expect([v.log[0].who, v.result!.net]).toEqual(['bot', 0.5]); }
    }
    expect(Math.abs(folds / N - rangeWeight([...res.open.freq[0]]))).toBeLessThan(0.07); // 3 standard deviations
  }, 60_000);

  /** A solved flop in the chips of every stack that plays it: no bet or raise is more than the stack, the all-ins are the stack. */
  const fits = (spot: PlaySpot, pot: CalledPot, solved: SolvedFlop) => {
    const played = Array.from({ length: 56 }, (_, i) => HU_RAISE_BB + i / 2).map(huSpot).filter((x) => x.id === spot.id && hasFlops(x, pot));
    expect(played.length, `${spot.id} ${pot}`).toBeGreaterThan(0);
    for (const at of played) {
      const c = preflopChips(at.stackBb, pot)!, f = fitPot(solved, c.pot);
      expect(f.pot).toBeCloseTo(c.pot, 9);
      for (const n of fitStack(f.sol, f.stack, c.behind).nodes) if (n?.type === 'decision') for (const a of n.actions) {
        const name = `${spot.id} ${at.stackBb}bb ${pot} ${a.kind}`;
        if (a.kind === 'bet' || a.kind === 'raise') expect(a.to, name).toBeLessThan(c.behind);
        else expect(a.to, name).toBeLessThanOrEqual(c.behind + 1e-9);
        if (a.kind === 'allin') expect(a.to, name).toBeCloseTo(c.behind, 6);
      }
    }
  };
  it('the flop trees fit every stack they are used for, before any file is built: no raise costs more than the stack', () => {
    const range = Array.from({ length: 169 }, (_, h) => (h === 0 || h === 14 ? 1 : 0)); // AA and KK: the tree does not depend on the hands
    for (const spot of HU_SPOTS) for (const pot of spot.pots) {
      const { pot: chips, behind } = calledPotChips(playGame(spot), 0, 1, pot)!;
      const solve = newEngine().create(flopConfig({ seats: [1, 0], ranges: [range, range], pot: chips, stack: behind, oopRaised: pot !== 'srp' }, pot, parseCards('7h6s2c')));
      fits(spot, pot, { flop: [], pot: chips, stack: behind, sol: solve.result(), loss: new Map(), exploit: new Map() });
    }
  }, 60_000);

  it('solved flops fit every stack they are used for: no bet of the tree is more than the stack, bar the all-ins', () => {
    for (const spot of HU_SPOTS) for (const pot of spot.pots) for (let i = 0; i < flopsOf(pot); i++) fits(spot, pot, decodeFlop(flopFile(flopFileName(spot, pot, i)) as FlopFile, SAME_SUITS));
  });
});
