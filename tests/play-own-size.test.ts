// Realism round 3: bets of the player's own size, the board street by street after an all-in, short stacks (docs/BOTS.md).
import { describe, expect, it } from 'vitest';
import { parseCards } from '../src/lib/cards';
import { shortAsk, shortFold, startMini, miniHand } from '../src/lib/play/miniTourney';
import { Choice, playHand, PlayView } from '../src/lib/play/playHand';
import { handText, noGradeText } from '../src/lib/play/review';
import { closestSize, facingMore, ownSize } from '../src/lib/play/sizes';
import { liveConfig, PLAY_SPOTS } from '../src/lib/play/spots';
import { rng } from '../src/lib/cards';
import { nodeDeps } from './playHelpers';

const call = (v: PlayView): number => Math.max(0, v.ask!.options.findIndex((o) => o.kind === 'check' || o.kind === 'call'));
// once the hand is over the pot is in the winner's stack (`pot` only says how big it was)
const chips = (v: PlayView) => (v.status === 'done' ? 0 : v.pot) + v.stack.hero + v.stack.bot;

describe('own size', () => {
  it('bets from 1bb, raises by at least the last raise; next to all-in there is nothing left to type', () => {
    expect(ownSize(0, 0, 10, 30)).toMatchObject({ kind: 'bet', min: 1, max: 30, base: { level: 0, pot: 10 } });
    expect(ownSize(0, 4, 14, 30)).toMatchObject({ kind: 'raise', min: 8, base: { level: 4, pot: 18 } });
    expect(ownSize(4, 12, 26, 30)).toMatchObject({ min: 20 });
    expect(ownSize(0, 15, 30, 30)).toBeNull();
  });
  it('the flop answer is one of the two solved sizes around it; a tiny bet is mostly taken as a check', () => {
    const n = { type: 'decision', player: 0, x: [0, 0], strategy: new Float64Array(), actions: [{ kind: 'check', to: 0, child: 1 }, { kind: 'bet', to: 3.3, child: 2 }, { kind: 'bet', to: 7.5, child: 3 }] } as unknown as Parameters<typeof closestSize>[0];
    const r = rng(1), many = (share: number) => Array.from({ length: 400 }, () => closestSize(n, 10, share, r)!);
    expect(many(0.05).filter((x) => x.passive).length).toBeGreaterThan(300);
    const mid = many(0.5);
    expect(mid.every((x) => !x.passive)).toBe(true);
    expect(new Set(mid.map((x) => x.action))).toEqual(new Set([1, 2]));
    expect(many(2).every((x) => x.action === 2 && !x.passive)).toBe(true);
  });

  it('a bet far over the solved sizes is called with the best hands only, as often as pot / (pot + bet) (round 3 R-1)', () => {
    const nh = 100, half = new Float64Array(2 * nh).fill(0.5), reach = new Float64Array(nh).fill(1), equity = Array.from({ length: nh }, (_, h) => h / nh);
    const s = facingMore(half, reach, equity, 0, 1, { share: 4, solved: 0.5 });
    const calls = Array.from({ length: nh }, (_, h) => s[nh + h]);
    expect(calls.reduce((a, b) => a + b, 0)).toBeCloseTo(50 * 1.5 / 5, 6);
    expect(calls[99]).toBe(1);
    expect(calls[60]).toBe(0);
    for (let h = 0; h < nh; h++) expect(s[h] + s[nh + h]).toBeCloseTo(1, 9);
  });

  it('a second own size on the turn or river keeps the first one in the solve', () => {
    const two = { player: 0 as const, share: 0.1, raises: 0 };
    const c = liveConfig({ board: parseCards('2c7d9hKs3d'), pot: 10, stack: 60, ranges: [new Float64Array(1326), new Float64Array(1326)], own: [{ ...two, kind: 'bet' }, { ...two, kind: 'raise', share: 0.3, raises: 2 }] });
    expect(c.betSizes[0]).toContain(0.1);
    expect(c.raiseSizes[0]).toContain(0.3);
  });

  /** Bets or raises by `f` of its range wherever the table lets him, on the streets given. */
  const typing = (f: number, streets: string[]) => (v: PlayView): Choice => {
    const s = v.ask!.size;
    return s && streets.includes(v.street) ? { to: s.min + f * (s.max - s.min) } : call(v);
  };
  it('chips are conserved and the hand ends, whatever is typed; the flop is not graded, turn and river are', async () => {
    const reasons = new Set<string | undefined>(), graded = { flop: 0, later: 0 };
    const jobs = [0, 0.13, 0.4, 0.8].flatMap((f) => [['flop'], ['turn', 'river'], ['flop', 'turn', 'river']].flatMap((streets) => [1, 2, 3].map((seed) => ({ f, streets, seed }))));
    for (const { f, streets, seed } of jobs) {
      const views: PlayView[] = [];
      const v = await playHand(PLAY_SPOTS[seed % 3], seed % 2 === 0, 100 + seed, nodeDeps(typing(f, streets), { iterations: 10, views }));
      expect(v.status).toBe('done');
      const sum = chips(views[0]);
      for (const x of views) {
        expect(chips(x)).toBeCloseTo(sum, 6);
        expect(Math.min(x.stack.hero, x.stack.bot)).toBeGreaterThan(-1e-6);
        // the 0.1bb chips: no bet that is not all-in ends between two of them
        for (const w of ['hero', 'bot'] as const) if (x.street !== 'preflop' && x.stack[w] > 0.01) expect(Math.abs(10 * x.bet[w] - Math.round(10 * x.bet[w]))).toBeLessThan(1e-6);
      }
      for (const d of v.log.filter((y) => y.who === 'hero' && y.street !== 'preflop' && ['bet', 'raise'].includes(y.options[y.chosen].kind))) {
        if (d.street === 'flop') { reasons.add(d.noGrade); if (d.grade) graded.flop++; } else { graded.later++; expect(d.noGrade).not.toBe('size'); }
        expect(d.freq === null || d.freq.length === d.options.length).toBe(true);
      }
    }
    expect(reasons.has('size')).toBe(true);
    expect(graded.flop).toBeLessThan(graded.later); // typed sizes of turn and river are solved
    expect(graded.later).toBeGreaterThan(5);
  }, 120_000);
});

describe('all-in', () => {
  it('both hands are turned up and the board comes flop, turn, river', async () => {
    for (let seed = 1; seed < 40; seed++) {
      const views: PlayView[] = [], jam = (v: PlayView) => { const i = v.ask!.options.findIndex((o) => o.kind === 'allin'); return i >= 0 ? i : call(v); };
      const v = await playHand(PLAY_SPOTS[1], true, seed, nodeDeps(jam, { iterations: 10, views }));
      if (v.result!.end !== 'showdown' || !views.some((x) => x.runout && x.board.length === 0)) continue;
      const seen = views.filter((x) => x.runout).map((x) => x.board.length);
      expect([...new Set(seen)]).toEqual([0, 3, 4, 5]);
      return;
    }
    throw new Error('no all-in was called');
  }, 60_000);
  it('at 2bb the small blind still chooses; a fold costs half a blind (P-8)', () => {
    const s = startMini({ size: 2, speed: 'turbo' }, 5);
    const at = (button: 'hero' | 'bot') => miniHand({ ...s, button, chips: { hero: 90, bot: 3910 } });
    const ask = shortAsk(at('hero'))!;
    expect(ask.ask!.options.map((o) => o.kind)).toEqual(['fold', 'call']);
    expect(ask.board).toEqual([]);
    const fold = shortFold(at('hero'));
    expect(fold.result!.net).toBe(-0.5);
    expect([fold.pot, fold.stack.hero]).toEqual([ask.pot, ask.stack.hero]);
    expect(shortAsk(at('bot'))).toBeNull();
  });
});

describe('texts', () => {
  const cards = (t: string) => parseCards(t.replace(/ /g, ''));
  it('names the kicker that decides', () => {
    expect(handText(cards('Qh 9h Qd 9c As 2c 3d'))).toBe('Two pair Q và 9, kicker A');
    expect(handText(cards('Ah Jh Ad Kc 8s 4c 2d'), cards('As Tc Ad Kc 8s 4c 2d'))).toBe('Pair A, kicker K, J');
  });
  it('speaks of the flop only after the flop', () => {
    const d = { noGrade: 'offRange', street: 'preflop' } as Parameters<typeof noGradeText>[0];
    expect(noGradeText(d)).not.toMatch(/flop solver|flop cho nó/);
    expect(noGradeText({ ...d, street: 'flop' })).toMatch(/flop/);
  });
});
