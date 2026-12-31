// The bot game (T-11a, src/lib/play/playHand.ts): whole hands in Node, with rough live solves.
import { describe, expect, it } from 'vitest';
import { cardToString, parseCards, rankOf, rng } from '../src/lib/cards';
import { FLOP_FORMAT, flopCards, sampleFlops } from '../src/lib/play/flopSet';
import { botChoice, drawFlop, drawIndex, liveRange, nextReach, PlayDecision, playHand, PlayView, potGrade } from '../src/lib/play/playHand';
import { addHand, botPlay, handText, noTotals, parseTotals, rareChoice } from '../src/lib/play/review';
import { DONK_BET, flopConfig, hasFlops, huSpot, liveConfig, PLAY_SPOTS } from '../src/lib/play/spots';
import { comboIndex, mapCard, PostflopSolution } from '../src/lib/postflop/postflop';
import type { CalledPot } from '../src/lib/preflop';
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
        if (w.ask) expect(w.ask.toCall).toBeLessThanOrEqual(w.stack.hero + 1e-9);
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

  it('offers no raise that leads to a pot without solved flops (small 4-bet at 40bb); the BB may 3-bet small at 20bb', async () => {
    expect([hasFlops(PLAY_SPOTS[0], 'threeBetPot'), hasFlops(PLAY_SPOTS[0], 'fourBetPot'), hasFlops(PLAY_SPOTS[3], 'threeBetPot')]).toEqual([true, false, true]);
    // heads-up: the same 3-bet as at 30bb, then a smaller one (the flop is scaled to it)
    expect([hasFlops(huSpot(28), 'threeBetPot'), hasFlops(huSpot(26), 'threeBetPot')]).toEqual([true, true]);
    let faced = 0;
    for (let seed = 0; seed < 60; seed++) {
      const { v } = await play(0, true, seed, (x) => {
        const o = x.ask!.options, raises = x.log.length;
        if (x.street !== 'preflop') return 0;
        if (raises === 0) return o.findIndex((y) => y.kind === 'raise');
        if (o.some((y) => y.kind === 'raise')) throw new Error('a 4-bet to size is offered');
        if (o.some((y) => y.kind === 'allin')) faced++;
        return 0;
      });
      expect(v.status).toBe('done');
    }
    expect(faced).toBeGreaterThan(0);
    const bb = await play(3, false, 1, (x) => { const o = x.ask!.options.map((y) => y.kind); expect(o.length === 2 || o.includes('raise')).toBe(true); return 0; });
    expect(bb.v.result!.end).toBe('fold');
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

describe('drawFlop', () => {
  it('keeps the card removal of the dealt hands: a pair flops a set about 12 % of the time (QA T-11a P-1)', async () => {
    const rand = rng(3), pair = parseCards('7c7d'), other = parseCards('Ks2h');
    let sets = 0;
    const N = 6000;
    const files = Array.from({ length: 300 }, (_, i) => i).map(((all) => (i: number) => ({ format: FLOP_FORMAT, flop: all[i].map(cardToString).join('') }))(sampleFlops(300)));
    for (let i = 0; i < N; i++) {
      const { file, suits } = await drawFlop({ flop: async () => files[Math.floor(rand() * files.length)] }, PLAY_SPOTS[0], 'srp', [...pair, ...other], rand);
      if (flopCards(file).some((c) => rankOf(mapCard(suits, c)) === rankOf(pair[0]))) sets++;
    }
    expect(sets / N).toBeGreaterThan(0.09);
    expect(sets / N).toBeLessThan(0.15);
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
  it('OOP may always open the flop, turn and river: a donk bet of 33 % on the flop, no choice made for the player', async () => {
    const ranges: [Float64Array, Float64Array] = [new Float64Array(1326), new Float64Array(1326)];
    expect(liveConfig({ board: parseCards('Ks8h5d7c'), pot: 6, stack: 30, ranges }).oopRaised).toBe(true);
    const spot = { seats: [8, 6] as [number, number], ranges: [Array(169).fill(1), Array(169).fill(1)] as [number[], number[]], pot: 6, stack: 30 };
    const bets = (pot: CalledPot, oopRaised: boolean) => { const c = flopConfig({ ...spot, oopRaised }, pot, parseCards('7h6s5c')); return [c.oopRaised, ...c.streets!.flop!.betSizes]; };
    expect(bets('srp', false)).toEqual([true, [DONK_BET], [0.33, 0.75]]);
    expect(bets('srp', true)).toEqual([true, [0.33, 0.75], [DONK_BET]]);
    expect(bets('limpPot', true)).toEqual([true, [0.33, 0.75], [0.33, 0.75]]);
    // a short stack can also jam, and the last raise can always be answered with an all-in
    const short = flopConfig({ ...spot, stack: 15, oopRaised: true }, 'threeBetPot', parseCards('7h6s5c')).streets!.flop!;
    expect([short.betSizes[0].length, short.raiseSizes[0].length, short.lastAllin]).toEqual([2, 2, true]);
    // the player calls in the BB, then bets whenever nobody has bet yet
    let leads = 0, graded = 0;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const { v } = await play(0, false, seed, (x) => { const o = x.ask!.options, bet = o.findIndex((a) => a.kind === 'bet'); return bet >= 0 ? bet : Math.max(0, o.findIndex((a) => a.kind === 'call' || a.kind === 'check')); });
      for (const d of v.log) expect(d.options.length).toBeGreaterThan(1);
      const flop = v.log.filter((d) => d.street === 'flop');
      if (!flop.length) continue;
      leads++;
      expect([flop[0].who, flop[0].options.map((o) => o.kind)]).toEqual(['hero', ['check', 'bet']]);
      expect(flop[0].options[1].adds / flop[0].pot).toBeCloseTo(DONK_BET, 1);
      if (flop[0].noGrade !== 'offRange') { graded++; expect(flop[0].loss).toHaveLength(2); }
      expect(flop[1].who).toBe('bot');
    }
    expect(Math.min(leads, graded)).toBeGreaterThan(0);
  }, 60_000);
  it('names bluffs and floats', () => {
    const d = (street: 'flop' | 'river', kind: 'bet' | 'call', equity: number) => [{ who: 'bot', street, options: [{ label: '', kind, adds: 1 }], chosen: 0, pot: 5, freq: [1], loss: null, grade: null, equity }] satisfies PlayDecision[];
    expect(botPlay(d('flop', 'bet', 0.2), 0)).toBe('bluff');
    expect(botPlay(d('flop', 'bet', 0.7), 0)).toBeNull();
    expect(botPlay(d('flop', 'call', 0.2), 0)).toMatch(/float/);
    expect(botPlay(d('river', 'call', 0.2), 0)).toBeNull();
  });
  it('a light call of a 3-bet is the opener calling the 3-bet, not the 3-bettor calling an all-in (QA T-11a P-2)', () => {
    const d = (kind: 'raise' | 'allin' | 'call', loss: number[] | null = null): PlayDecision => ({ who: 'bot', street: 'preflop', options: [{ label: '', kind: 'fold', adds: 0 }, { label: '', kind, adds: 1 }], chosen: 1, pot: 5, freq: null, loss, grade: null });
    expect(botPlay([d('raise'), d('raise'), d('call', [0.1, 0])], 2)).toMatch(/3-bet/);
    expect(botPlay([d('raise'), d('raise'), d('call', [2, 0])], 2)).toBeNull();
    expect(botPlay([d('raise'), d('raise'), d('allin'), d('call', [0.1, 0])], 3)).toBeNull();
    expect(botPlay([d('raise'), d('allin'), d('call', [0.1, 0])], 2)).toBeNull();
  });
  it('does not grade with a live solve that was cut short (QA T-11a P-4)', async () => {
    const deps = nodeDeps(policy(1), { iterations: 10 }), solve = deps.solve;
    deps.solve = async (...a) => { const s = await solve(...a); return { ...s, sol: { ...s.sol, exploitability: 5 } }; };
    for (const seed of [1, 2, 3, 5]) {
      const v = await playHand(PLAY_SPOTS[3], false, seed, deps);
      for (const d of v.log) if (d.who === 'hero' && (d.street === 'turn' || d.street === 'river') && d.options.length > 1) expect([d.grade, d.noGrade]).toEqual([null, 'unstable']);
    }
  }, 60_000);
  it('the bot answers a bet the solver never makes with its good actions only', async () => {
    // SB vs BB 25bb: the player calls, bets the flop and jams the turn, which the solver does 0.1 and 1.4 % of the time
    const choose = (seed: number) => {
      const r = rng(seed * 77);
      return (v: PlayView) => {
        const c = v.ask!.options.findIndex((o) => o.kind === 'call' || o.kind === 'check');
        return v.street === 'preflop' ? Math.max(c, 0) : r() < 0.7 ? v.ask!.options.length - 1 : c;
      };
    };
    for (const seed of [54, 134]) {
      const v = await playHand(PLAY_SPOTS[2], false, seed, nodeDeps(choose(seed)));
      const last = v.log[v.log.length - 1];
      expect([last.who, last.street]).toEqual(['bot', 'turn']);
      expect(last.loss![last.chosen]).toBeLessThan(0.03 * last.pot + 1e-9);
    }
  }, 60_000);
  it('notes a right choice that the solver hardly ever makes', () => {
    const d = (freq: number[], grade: PlayDecision['grade'], street: 'flop' | 'preflop' = 'flop'): PlayDecision => ({ who: 'hero', street, options: [{ label: '', kind: 'check', adds: 0 }, { label: '', kind: 'bet', adds: 2 }], chosen: 1, pot: 6, freq, loss: [0, 0.1], grade });
    expect([rareChoice(d([0.99, 0.01], 'correct')), rareChoice(d([0.9, 0.1], 'correct')), rareChoice(d([0.99, 0.01], 'mistake')), rareChoice(d([0.99, 0.01], 'best', 'preflop'))]).toEqual([true, false, false, false]);
  });
  it('says which hand wins', () => {
    expect(handText(parseCards('AhQcQd9s3h5c2d'))).toBe('Pair Q, kicker A');
    expect(handText(parseCards('9hQcQd9s3h5c2d'))).toBe('Two pair Q và 9, kicker 5');
    expect(handText(parseCards('JhTcQd9s8h5c2d'))).toBe('Straight tới Q');
  });
  it('adds hands up, and drops damaged totals', async () => {
    const { v } = await play(0, true, 7, () => 0);
    const t = addHand(noTotals(), v);
    expect(t.hands).toBe(1);
    expect(parseTotals(JSON.parse(JSON.stringify(t)))).toEqual(t);
    expect(parseTotals({ hands: 'x', grades: {} })).toEqual(noTotals());
  });
});
