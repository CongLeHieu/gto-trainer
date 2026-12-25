// The bot game (T-11a, src/lib/play/playHand.ts): whole hands in Node, with rough live solves.
import { describe, expect, it } from 'vitest';
import { parseCards, rng } from '../src/lib/cards';
import { botChoice, drawIndex, liveRange, nextReach, PlayDecision, playHand, PlayView, potGrade } from '../src/lib/play/playHand';
import { addHand, botPlay, noTotals, parseTotals } from '../src/lib/play/review';
import { liveConfig, PLAY_SPOTS } from '../src/lib/play/spots';
import { comboIndex, PostflopSolution } from '../src/lib/postflop/postflop';
import { nodeDeps } from './playHelpers';

/** Calls or checks; raises first in; bets or raises now and then. */
const policy = (seed: number) => (v: PlayView): number => {
  const o = v.ask!.options, calm = o.findIndex((x) => x.kind === 'call' || x.kind === 'check');
  if (v.street === 'preflop') return calm >= 0 && seed % 4 ? calm : Math.max(calm, o.findIndex((x) => x.kind === 'raise'));
  return (seed + v.log.length) % 3 ? calm : o.length - 1;
};
const play = async (spot: number, opens: boolean, seed: number, choose = policy(seed)) => {
  const views: PlayView[] = [];
  const v = await playHand(PLAY_SPOTS[spot], opens, seed, nodeDeps(choose, { iterations: 10, views }));
  return { v, views };
};

describe('playHand', () => {
  it.each(PLAY_SPOTS.map((s, i) => [s.id, i] as const))('%s: chips add up, cards are unique, hands end', async (_, i) => {
    let deep = 0;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const { v, views } = await play(i, seed % 2 === 0, 100 * i + seed);
      const dead = 1 + (PLAY_SPOTS[i].opener === 7 ? 0 : 0.5); // ante and the folded SB
      const total = 2 * PLAY_SPOTS[i].stackBb + dead - 1;
      for (const w of views) {
        expect(w.stack.hero + w.stack.bot + w.pot).toBeCloseTo(total, 6);
        expect(Math.min(w.stack.hero, w.stack.bot)).toBeGreaterThan(-1e-9);
      }
      const cards = [...v.hero.cards, ...v.bot.cards, ...v.board];
      expect(new Set(cards).size).toBe(cards.length);
      expect(v.status).toBe('done');
      const r = v.result!;
      if (r.end === 'showdown') expect(v.board).toHaveLength(5);
      // what the player wins is what the bot and the dead money lose
      const stack = v.stack.hero + (r.winner === 'hero' ? v.pot : r.winner === null ? v.pot / 2 : 0);
      expect(stack - PLAY_SPOTS[i].stackBb).toBeCloseTo(r.net, 6);
      for (const d of v.log) {
        if (d.freq && d.options.length > 1) expect(d.freq.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
        if (d.who === 'bot') expect(d.grade).toBeNull();
        if (d.grade) expect(Math.min(...d.loss!)).toBeCloseTo(0, 6);
      }
      if (v.board.length === 5) deep++;
    }
    expect(deep).toBeGreaterThan(0);
  }, 60_000);

  it('replays a hand from its seed', async () => {
    const a = await play(0, true, 4242), b = await play(0, true, 4242);
    expect(b.v).toEqual(a.v);
  }, 60_000);

  it('deals only hands the bot opens when the player is in the BB', async () => {
    for (let seed = 0; seed < 40; seed++) {
      const { v } = await play(0, false, seed, () => 0); // folds at once
      expect(v.log[0].who).toBe('bot');
      expect(v.log[0].options[v.log[0].chosen].kind).not.toBe('fold');
      expect(v.result!.net).toBe(-2); // blind and ante
    }
  });

  it('charges nothing but the blinds for a fold', async () => {
    const btn = await play(0, true, 7, () => 0), sb = await play(2, true, 7, () => 0);
    expect(btn.v.result!.net).toBeCloseTo(0, 9);
    expect(sb.v.result!.net).toBeCloseTo(-0.5, 9);
  });
});

describe('pieces', () => {
  it('draws by weight and skips slivers and options not allowed', () => {
    const rand = rng(1), n = [0, 0, 0];
    for (let i = 0; i < 4000; i++) n[drawIndex([1, 2, 1], rand)]++;
    expect(n[1] / 4000).toBeCloseTo(0.5, 1);
    for (let i = 0; i < 300; i++) expect(botChoice([0.01, 0.99], rand)).toBe(1);
    for (let i = 0; i < 300; i++) expect(botChoice([0.5, 0.5], rand, (a) => a === 0)).toBe(0);
    expect(botChoice([0, 1], rand, () => false)).toBe(0);
  });
  it('plays mixed hands at the solver frequencies, bluffs included', () => {
    const rand = rng(9);
    let bets = 0;
    for (let i = 0; i < 5000; i++) bets += botChoice([0.7, 0.3], rand);
    expect(bets / 5000).toBeCloseTo(0.3, 1);
  });
  it('grades by share of the pot, never inside the noise', () => {
    expect(potGrade(0, 10, 0)).toBe('best');
    expect(potGrade(0.29, 10, 0)).toBe('correct');
    expect(potGrade(0.29, 10, 0.3)).toBe('best');
    expect(potGrade(0.31, 10, 1)).toBe('inaccuracy');
    expect(potGrade(1, 10, 0)).toBe('mistake');
    expect(potGrade(2.5, 10, 0)).toBe('blunder');
  });
  it('keeps the range after an action the solver never takes', () => {
    const r = Float64Array.of(1, 0.5);
    expect([...nextReach(r, () => 0)]).toEqual([1, 0.5]);
    expect([...nextReach(r, (h) => (h ? 0 : 0.5))]).toEqual([0.5, 0]);
  });
  it('keeps the real hand in a live range, and drops dead cards', () => {
    const [a, b, c, d] = parseCards('AsAhKsKh') as [number, number, number, number];
    const sol = { hands: [[{ cards: [a, b] }, { cards: [c, d] }], []] } as unknown as PostflopSolution;
    const own = parseCards('7c2d') as [number, number];
    const w = liveRange(sol, 0, Float64Array.of(0.2, 0.1), [d], own);
    expect(w[comboIndex(a, b)]).toBe(1);
    expect(w[comboIndex(c, d)]).toBe(0);
    expect(w[comboIndex(...own)]).toBeGreaterThan(0);
    expect(w.filter((x) => x > 0)).toHaveLength(2);
  });
  it('lets OOP bet the turn after its own bet or a street checked through, not into the aggressor', () => {
    const ranges: [Float64Array, Float64Array] = [new Float64Array(1326), new Float64Array(1326)];
    const at = (leader: 0 | 1 | null) => liveConfig({ board: parseCards('Ks8h5d7c'), pot: 6, stack: 30, leader, ranges });
    expect([at(0).oopRaised, at(null).oopRaised, at(1).oopRaised]).toEqual([true, true, false]);
  });
  it('names bluffs and floats', () => {
    const d = (street: 'flop' | 'river', kind: 'bet' | 'call', equity: number) => [{ who: 'bot', street, options: [{ label: '', kind, adds: 1 }], chosen: 0, pot: 5, freq: [1], loss: null, grade: null, equity }] satisfies PlayDecision[];
    expect(botPlay(d('flop', 'bet', 0.2), 0)).toBe('bluff');
    expect(botPlay(d('flop', 'bet', 0.7), 0)).toBeNull();
    expect(botPlay(d('flop', 'call', 0.2), 0)).toMatch(/float/);
    expect(botPlay(d('river', 'call', 0.2), 0)).toBeNull();
  });
  it('adds hands up, and drops damaged totals', async () => {
    const { v } = await play(0, true, 7, () => 0);
    const t = addHand(noTotals(), v);
    expect(t.hands).toBe(1);
    expect(parseTotals(JSON.parse(JSON.stringify(t)))).toEqual(t);
    expect(parseTotals({ hands: 'x', grades: {} })).toEqual(noTotals());
  });
});
