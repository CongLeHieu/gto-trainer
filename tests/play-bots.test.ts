// The flawed bots (T-11b, src/lib/play/bots.ts): preflop flaws and their exploit, whole hands with two grades.
import { describe, expect, it } from 'vitest';
import { classOf, rangeWeight } from '../src/lib/hands';
import { BotId, BOTS, botOf, botPlays, exploitPreflop, GTO_BOT } from '../src/lib/play/bots';
import { ExploitGrade, PlayDecision, playHand, PlayView } from '../src/lib/play/playHand';
import { addHand, deviation, noTotals, parseTotals } from '../src/lib/play/review';
import { huSpot, PLAY_BB, PLAY_SPOTS, playGame } from '../src/lib/play/spots';
import type { PfAction, PreflopNodeSolution, PreflopOpenerResult } from '../src/lib/preflop';
import { shippedTieMatrix } from './helpers';
import { nodeDeps, preflopOf } from './playHelpers';

const m = shippedTieMatrix();
const share = (s: PreflopNodeSolution | null, a: PfAction) => rangeWeight([...s!.freq[s!.actions.indexOf(a)]]);

describe('exploitPreflop', () => {
  const spot = PLAY_SPOTS[0], game = playGame(spot);
  it('gives the solution itself for a bot without preflop flaws', async () => {
    const res = await preflopOf(game, spot.opener);
    for (const id of ['gto', 'bluffer', 'floater', 'station']) expect(exploitPreflop(m, game, res, botOf(id), true)).toBe(res);
  });

  it('the light 3-bet caller calls far more, and only there; more hands are worth a 3-bet for value', async () => {
    const res = await preflopOf(game, spot.opener), x = exploitPreflop(m, game, res, botOf('light3bet'), true);
    expect(share(x.vs3bet[PLAY_BB], 'call')).toBeGreaterThan(share(res.vs3bet[PLAY_BB], 'call') + 0.1);
    expect(share(x.open, 'raise')).toBeCloseTo(share(res.open, 'raise'), 6);
    const ev = (r: PreflopOpenerResult, a: PfAction, cards: [number, number]) => { const s = r.vsRaise[PLAY_BB]!; return s.ev[s.actions.indexOf(a)][classOf(...cards)] - s.ev[0][classOf(...cards)]; };
    const aces: [number, number] = [51, 50], trash: [number, number] = [0, 21]; // AA, 72o
    expect(ev(x, 'raise', aces)).toBeGreaterThan(ev(res, 'raise', aces));
    expect(ev(x, 'raise', trash)).toBeLessThan(ev(res, 'raise', trash));
  });

  it('stealing pays more against the bot that folds too much, from both seats', async () => {
    const res = await preflopOf(game, spot.opener), bot = botOf('folder');
    const bb = exploitPreflop(m, game, res, bot, false), opener = exploitPreflop(m, game, res, bot, true);
    expect(share(bb.vsRaise[PLAY_BB], 'fold')).toBeGreaterThan(share(res.vsRaise[PLAY_BB], 'fold') + 0.05);
    expect(share(bb.open, 'raise')).toBeGreaterThan(share(res.open, 'raise') + 0.1);
    expect(share(opener.vsRaise[PLAY_BB], 'raise')).toBeGreaterThan(share(res.vsRaise[PLAY_BB], 'raise') + 0.1);
  });

  it('a best response earns at least what the solver strategy does, for every hand', async () => {
    for (const s of PLAY_SPOTS) {
      const g = playGame(s), res = await preflopOf(g, s.opener);
      for (const opens of [true, false]) {
        const x = exploitPreflop(m, g, res, botOf('folder'), opens);
        const [now, was] = opens ? [x.vsRaise[PLAY_BB]!, res.vsRaise[PLAY_BB]!] : [x.open, res.open];
        for (let h = 0; h < 169; h++) {
          const best = Math.max(...now.ev.map((e) => e[h])), mixed = was.freq.reduce((v, f, a) => v + f[h] * now.ev[a][h], 0);
          expect(best).toBeGreaterThanOrEqual(mixed - 1e-9);
          for (const n of [x.vsRaise[PLAY_BB]!, x.open, x.vsResponderJam[PLAY_BB]!]) expect(n.freq.reduce((v, f) => v + f[h], 0)).toBeCloseTo(1, 6);
        }
      }
    }
  });
});

describe('push/fold flaws', () => {
  it('each weak bot is exploited the way a player would: call the loose shover wider, shove any two at the folder, shove tighter at the station', async () => {
    const g = playGame(huSpot(10)), res = await preflopOf(g, 0), of = (id: BotId, opens: boolean) => exploitPreflop(m, g, res, botOf(id), opens);
    const jam = (x: PreflopOpenerResult) => share(x.open, 'allin'), call = (x: PreflopOpenerResult) => share(x.vsJam[1], 'call');
    expect(jam(of('bluffer', true))).toBeGreaterThan(jam(res) + 0.1);
    expect(call(of('bluffer', true))).toBeGreaterThan(call(res) + 0.05);
    expect(call(of('folder', false))).toBeLessThan(call(res) - 0.1);
    expect(jam(of('folder', false))).toBeGreaterThan(0.95);
    expect(call(of('station', false))).toBeGreaterThan(call(res) + 0.1);
    expect(jam(of('station', false))).toBeLessThan(jam(res) - 0.05);
    for (const id of ['gto', 'floater'] as const) expect(of(id, true)).toBe(res);
  });
  it('a hand against such a bot has both grades, and stays out of the flops the key stands for', async () => {
    const spot = huSpot(9), v = await playHand(spot, true, 3, nodeDeps(() => 1), botOf('station'));
    const d = v.log.find((x) => x.who === 'hero')!;
    expect([!!d.grade, !!d.exploit?.grade]).toEqual([true, true]);
    expect(v.log.find((x) => x.who === 'bot')?.played).toBeDefined();
  });
});

/** Calls and checks, raises now and then; in the BB often 3-bets. */
const policy = (seed: number) => (v: PlayView): number => {
  const o = v.ask!.options, calm = o.findIndex((x) => x.kind === 'call' || x.kind === 'check'), raise = o.findIndex((x) => x.kind === 'raise');
  if (v.street === 'preflop') return seed % 2 && raise >= 0 ? raise : Math.max(calm, raise >= 0 && calm < 0 ? raise : calm, 0);
  return (seed + v.log.length) % 3 ? calm : o.length - 1;
};

describe('playHand against a flawed bot', () => {
  it.each(BOTS.filter((b) => b !== GTO_BOT).map((b) => [b.id, b] as const))('%s: both grades, and the hand replays', async (_, bot) => {
    let graded = 0;
    for (const spot of PLAY_SPOTS.filter((s) => botPlays(bot, s))) for (const seed of [1, 2, 3, 4, 5, 6]) {
      const run = () => playHand(spot, !bot.opensOnly && seed % 3 === 0, 50 * seed + spot.opener, nodeDeps(policy(seed), { iterations: 10 }), bot);
      const v = await run();
      if (seed === 1) expect(await run()).toEqual(v);
      let lost = 0;
      for (const d of v.log) {
        if (d.options.length < 2) continue;
        if (d.who === 'hero') {
          expect(d.exploit).toBeDefined();
          if (d.street !== 'preflop' && d.noGrade === 'unstable') expect(d.exploit!.grade).toBeNull(); // valued on the same unfinished branch
          if (d.exploit!.grade) {
            expect(Math.min(...d.exploit!.loss!)).toBeCloseTo(0, 6);
            lost += d.exploit!.loss![d.chosen];
            graded++;
          }
        } else if (d.played) expect(d.played.reduce((a, x) => a + x, 0)).toBeCloseTo(1, 6);
      }
      expect(v.result!.exploitLost).toBeCloseTo(lost, 9);
    }
    expect(graded).toBeGreaterThan(5);
  }, 60_000);

  it('the GTO bot has one grade only', async () => {
    const v = await playHand(PLAY_SPOTS[0], true, 7, nodeDeps(policy(2), { iterations: 10 }));
    expect(v.log.every((d) => d.exploit === undefined && d.played === undefined)).toBe(true);
    expect(v.result!.exploitGraded).toBe(0);
  });
});

describe('review', () => {
  const d = (loss: number[], exploit: number[], pot = 10): PlayDecision => ({
    who: 'hero', street: 'turn', options: ['fold', 'call', 'raise'].map((k) => ({ label: k, kind: k as 'fold', adds: 0 })), chosen: 0, pot, freq: null, loss, grade: 'best',
    exploit: { loss: exploit, grade: 'best' } satisfies ExploitGrade,
  });
  it('names the exploit only where it beats the solver action by more than the noise', () => {
    expect(deviation(d([0, 1, 2], [2, 0, 1]))).toEqual({ solver: 0, exploit: 1, mixed: false, waits: false });
    expect(deviation(d([0, 1, 2], [0.2, 0, 1]))).toBeNull();
    expect(deviation(d([0, 1, 2], [0, 1, 2]))).toBeNull();
    expect(deviation(d([0, 0.01, 2], [2, 0, 1]))).toBeNull(); // as good for the solver
    expect(deviation({ ...d([0, 1, 2], [2, 0, 1]), exploit: { loss: null, grade: null, noGrade: 'thin' } })).toBeNull();
  });
  it('names what the solver mostly plays, not its cheapest action, and says when it mixes (QA T-11b P-2)', () => {
    const x = { ...d([0.1, 0, 0.2], [2, 1, 0]), freq: [0.57, 0.13, 0.3] };
    expect(deviation(x)).toMatchObject({ solver: 0, exploit: 2, mixed: true });
    expect(deviation({ ...x, freq: [0.2, 0.2, 0.6] })).toBeNull();
  });
  it('marks an exploit that waits for the later streets (QA T-11b P-1)', () => {
    const x = { ...d([1, 1, 0], [2, 0, 2]), freq: [0, 0, 1] };
    expect(deviation(x)).toMatchObject({ solver: 2, exploit: 1, waits: true });
  });
  it('names the best preflop option, not the first one that loses nothing', () => {
    // fold and call are "also fine" (drillPreflop.ts modelDoubt), the raise is the best action
    const x = d([0, 0, 0], [0, 1, 0]);
    expect(deviation({ ...x, chosen: 1, freq: [0, 1, 0], exploit: { ...x.exploit!, best: 2 } })).toMatchObject({ solver: 1, exploit: 2 });
  });
  it("the bot's preflop losses are the plain EV gaps, the player's come with the best option", async () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const v = await playHand(PLAY_SPOTS[0], true, seed, nodeDeps(policy(seed), { iterations: 10 }));
      for (const x of v.log.filter((y) => y.street === 'preflop' && y.loss)) {
        if (x.who === 'hero') expect(x.loss![x.best!]).toBe(0);
        else expect(x.best).toBeUndefined();
      }
    }
  }, 60_000);
  it('reads totals stored before the flawed bots came', () => {
    const old = { hands: 3, net: 1, lost: 2, graded: 4, grades: noTotals().grades };
    expect(parseTotals(old)).toEqual({ ...old, exploitLost: 0, exploitGraded: 0 });
  });
  it('counts the exploit grades against a flawed bot', () => {
    const v = { opponent: botOf('station'), log: [{ ...d([0, 1, 2], [2, 0, 1]), exploit: { loss: [2, 0, 1], grade: 'mistake' } }], result: { net: 1, lost: 0, graded: 1, exploitLost: 2, exploitGraded: 1 } } as unknown as PlayView;
    const t = addHand(noTotals(), v);
    expect([t.exploitLost, t.grades.mistake, t.grades.best]).toEqual([2, 1, 0]);
  });
});
