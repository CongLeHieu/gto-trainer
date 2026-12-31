// The unnamed opponent (T-11c, src/lib/play/hidden.ts): nothing shows the type before the guess, and the bot's choices tell it.
import { describe, expect, it } from 'vitest';
import { BotId, botOf, BOTS } from '../src/lib/play/bots';
import { addHiddenHand, candidates, evidence, HiddenSession, HiddenStep, hideType, missing, newSession, notes, parseRecord, parseSession, storeSession, tells, verdict } from '../src/lib/play/hidden';
import { botOdds, PlayDecision, playHand, PlayView } from '../src/lib/play/playHand';
import { HU_SPOTS, PLAY_SPOTS } from '../src/lib/play/spots';
import { nodeDeps } from './playHelpers';

const spot = PLAY_SPOTS[0], idx = (id: BotId) => BOTS.findIndex((b) => b.id === id);
/** Bets, 3-bets and calls, so that every kind of answer comes up. */
const policy = (seed: number) => (v: PlayView): number => {
  const o = v.ask!.options, raise = o.findIndex((x) => x.kind === 'raise' || x.kind === 'bet'), calm = o.findIndex((x) => x.kind === 'call' || x.kind === 'check');
  return raise >= 0 && (calm < 0 || (seed + v.log.length) % 2) ? raise : Math.max(calm, 0);
};
const play = (id: BotId, seed: number) => playHand(spot, seed % 2 === 0, 31 * seed, nodeDeps(policy(seed), { iterations: 10 }), botOf(id));
const start = (id: BotId): HiddenSession => ({ ...newSession(spot, 'random', () => 0), bot: id });

describe('odds of the bot choices', () => {
  it.each(BOTS.map((b) => b.id))('%s: its own odds are the chance with which it played', async (id) => {
    let seen = 0;
    for (let seed = 1; seed <= 8; seed++) {
      for (const d of (await play(id, seed)).log) {
        if (d.who !== 'bot' || !d.odds) continue;
        expect(d.odds).toHaveLength(BOTS.length);
        expect(d.odds[idx(id)]).toBeGreaterThan(0);
        if (d.played) expect(d.odds[idx(id)]).toBeCloseTo(botOdds(d.played)[d.chosen], 2); // the preflop evaluation rounds its frequencies
        seen++;
      }
    }
    expect(seen).toBeGreaterThan(8);
  }, 60_000);

  it('a fold to a 3-bet speaks against the light caller, also when the bot is another type', async () => {
    // the player 3-bets, then gives up
    const threeBet = (v: PlayView) => Math.max(0, v.ask!.options.findIndex((o) => o.kind === (v.log.length === 1 ? 'raise' : 'fold')));
    let folds = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const d = (await playHand(spot, false, 77 * seed, nodeDeps(threeBet, { iterations: 10 }), botOf('gto'))).log[2];
      if (d?.options[d.chosen].kind !== 'fold' || d.freq?.[d.chosen] !== 1) continue;
      expect(d.odds![idx('gto')]).toBe(1);
      expect(d.odds![idx('light3bet')]).toBeCloseTo(0.4, 6); // it calls 60 % of the solver's folds
      folds++;
    }
    expect(folds).toBeGreaterThan(3);
  }, 60_000);
});

describe('hideType', () => {
  it('leaves nothing that a hand against the GTO bot does not have', async () => {
    const gto = hideType(await play('gto', 3));
    for (const id of ['folder', 'station', 'light3bet'] as const) {
      const v = hideType(await play(id, 3));
      expect(v.opponent).toBe(gto.opponent);
      expect([v.result!.exploitLost, v.result!.exploitGraded]).toEqual([0, 0]);
      for (const d of v.log) for (const key of ['exploit', 'played', 'odds', 'asGto']) expect(d).not.toHaveProperty(key);
    }
  }, 60_000);
});

describe('session', () => {
  it('draws only types whose weakness can show', () => {
    const ids = (s: number, seat: 'opener' | 'bb' | 'random') => candidates(PLAY_SPOTS[s], seat).map((b) => b.id);
    expect(ids(0, 'random')).toEqual(BOTS.map((b) => b.id));
    expect(ids(0, 'opener')).not.toContain('light3bet');
    expect(candidates(HU_SPOTS[3], 'bb').map((b) => b.id)).not.toContain('light3bet'); // no 3-bet pot at 17bb
    expect(new Set(Array.from({ length: 60 }, (_, i) => newSession(PLAY_SPOTS[0], 'bb', () => i / 60).bot)).size).toBe(BOTS.length);
  });

  it('collects hands: GTO grades for now, exploit losses for the answer; survives storage', async () => {
    let s = start('station'), lost = 0, exploit = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const v = await play('station', seed);
      s = addHiddenHand(s, v);
      lost += v.result!.lost;
      exploit += v.result!.exploitLost;
    }
    expect(s.totals.hands).toBe(6);
    expect(s.totals.lost).toBeCloseTo(lost, 9);
    expect(s.totals.exploitLost).toBeCloseTo(exploit, 9);
    expect(Object.values(s.totals.grades).reduce((a, x) => a + x, 0)).toBe(s.totals.graded);
    expect(s.steps.length).toBeGreaterThan(3);
    const stored = JSON.parse(JSON.stringify(storeSession(s)));
    expect(parseSession(stored)).toEqual(s);
    for (const bad of [null, { ...stored, key: 'old' }, { ...stored, bot: 'x' }, { ...stored, spot: 'x' }, { ...stored, steps: [{}] }, { ...stored, steps: [{ ...stored.steps[0], odds: [1] }] }, { ...stored, totals: null }]) {
      expect(parseSession(bad)).toBeNull();
    }
  }, 60_000);

  it('a check where a bet would be a donk bet is no chance to bluff: no type bluffs more there', () => {
    const d = (who: 'hero' | 'bot', street: 'preflop' | 'flop' | 'turn', kind: 'raise' | 'call' | 'check'): PlayDecision => ({
      who, street, options: [{ label: kind, kind, adds: 0 }, { label: 'Bet', kind: 'bet', adds: 1 }], chosen: 0, pot: 5, freq: null, loss: null, grade: null,
      ...(who === 'bot' ? { odds: BOTS.map(() => 1), asGto: [1, 0], equity: 0.2 } : {}),
    });
    const log = [d('hero', 'preflop', 'raise'), d('bot', 'preflop', 'call'), d('bot', 'flop', 'check'), d('hero', 'flop', 'check'), d('bot', 'turn', 'check')];
    const v = { log, spot, bot: { seat: 8, cards: [0, 21] }, result: { net: 0, lost: 0, graded: 0, exploitLost: 0, exploitGraded: 0 } } as unknown as PlayView;
    expect(addHiddenHand(start('bluffer'), v).steps.map((s) => s.node)).toEqual(['open', 'other', 'first']);
  });

  it('reads the guesses, and none from damaged data', () => {
    expect(parseRecord({ guesses: 5, right: 2 })).toEqual({ guesses: 5, right: 2 });
    for (const bad of [null, { guesses: 1, right: 2 }, { guesses: -1, right: -1 }, { guesses: '3', right: 1 }]) expect(parseRecord(bad)).toEqual({ guesses: 0, right: 0 });
  });
});

describe('what the choices say', () => {
  const step = (over: Partial<HiddenStep>, by: Partial<Record<BotId, number>> = {}): HiddenStep => ({
    hand: 1, street: 'turn', node: 'first', move: 'raise', label: 'Bet 4bb', cards: [0, 21], weak: true, gto: [0.8, 0, 0.2], odds: BOTS.map((b) => by[b.id] ?? 0.2), ...over,
  });
  it('is Bayes with equal chances at first', () => {
    const s = { ...start('bluffer'), steps: [step({}, { bluffer: 0.6, floater: 0.4 })] };
    const p = Object.fromEntries(evidence(s).map((x) => [x.bot.id, x.p]));
    expect(p.bluffer).toBeCloseTo(0.6 / 1.8, 9); // 0.6 + 0.4 + four types at 0.2
    expect(evidence(s)[0].bot.id).toBe('bluffer');
    expect(evidence(start('gto')).every((x) => Math.abs(x.p - 1 / 6) < 1e-9)).toBe(true);
    // one choice the model calls impossible does not rule a type out for good
    expect(evidence({ ...s, steps: [step({}, { bluffer: 0 })] }).find((x) => x.bot.id === 'bluffer')!.p).toBeGreaterThan(0);
  });
  it('names the choices that gave the weakness away, strongest first', () => {
    const a = step({ hand: 1 }, { bluffer: 0.4 }), b = step({ hand: 2 }, { bluffer: 0.9 }), c = step({ hand: 3 });
    expect(tells({ ...start('bluffer'), steps: [a, b, c] }).map((t) => t.step.hand)).toEqual([2, 1]);
    expect(tells({ ...start('gto'), steps: [a, b, c] })).toEqual([]);
  });
  it('notes what the bot did beside what the solver does with the same hands', () => {
    const s = { ...start('bluffer'), steps: [step({}), step({ move: 'passive', label: 'Check' }), step({ weak: false }), step({ street: 'river', node: 'bet', move: 'passive', gto: [0.5, 0.4, 0.1] })] };
    const n = notes(s);
    expect(n.map((x) => [x.done, x.of])).toEqual([[1, 1], [0, 1], [1, 2]]);
    expect(n[2].expected).toBeCloseTo(0.4, 9);
    expect(n.some((x) => x.clear)).toBe(false);
    // 6 bets where the GTO bot makes 1.2 (deviation 0.98)
    expect(notes({ ...s, steps: Array.from({ length: 6 }, () => step({})) })[0].clear).toBe(true);
  });
  it('judges a wrong guess by the likeliest type, not only against the answer (QA T-11c P-1)', () => {
    const judge = (guess: BotId, by: Partial<Record<BotId, number>>) => {
      const x = verdict({ ...start('station'), guess, steps: [step({}, by)] });
      return [x.verdict, x.top.bot.id];
    };
    expect(judge('folder', {})[0]).toBe('even');
    expect(judge('folder', { folder: 0.6 })).toEqual(['fair', 'folder']);
    expect(judge('folder', { folder: 0.02, station: 0.01, bluffer: 0.9 })).toEqual(['off', 'bluffer']);
    expect(judge('folder', { station: 0.9 })).toEqual(['off', 'station']);
    expect(judge('station', {})[0]).toBe('lucky');
    expect(judge('station', { station: 1, gto: 0.01, folder: 0.01, bluffer: 0.01, floater: 0.01, light3bet: 0.01 })[0]).toBe('right');
  });
  it('asks for what the player has not tried yet (QA T-11c P-2)', () => {
    const s = start('gto'), hands = { ...s.totals, hands: 25 };
    expect(missing(s)).toEqual(['hands', '3bet', 'bet', 'check']);
    expect(missing({ ...s, seat: 'opener', totals: hands })).toEqual(['bet', 'check']);
    const seen = [...Array.from({ length: 6 }, () => step({})), ...Array.from({ length: 6 }, () => step({ node: 'bet' })), step({ node: '3bet' }), step({ node: '3betJam' })];
    expect(missing({ ...s, totals: hands, steps: seen })).toEqual([]);
  });
});
