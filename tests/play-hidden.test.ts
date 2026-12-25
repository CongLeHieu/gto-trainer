// The unnamed opponent (T-11c, src/lib/play/hidden.ts): nothing shows the type before the guess, and the bot's choices tell it.
import { describe, expect, it } from 'vitest';
import { BotId, botOf, BOTS } from '../src/lib/play/bots';
import { addHiddenHand, candidates, evidence, HiddenSession, HiddenStep, hideType, newSession, notes, parseRecord, parseSession, storeSession, tells } from '../src/lib/play/hidden';
import { botOdds, playHand, PlayView } from '../src/lib/play/playHand';
import { PLAY_SPOTS } from '../src/lib/play/spots';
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
});

describe('hideType', () => {
  it('leaves nothing that a hand against the GTO bot does not have', async () => {
    const gto = hideType(await play('gto', 3));
    for (const id of ['folder', 'station', 'light3bet'] as const) {
      const v = hideType(await play(id, 3));
      expect(v.opponent).toBe(gto.opponent);
      expect([v.result!.exploitLost, v.result!.exploitGraded]).toEqual([0, 0]);
      for (const d of v.log) for (const key of ['exploit', 'played', 'odds']) expect(d).not.toHaveProperty(key);
    }
  }, 60_000);
});

describe('session', () => {
  it('draws only types whose weakness can show', () => {
    const ids = (s: number, seat: 'opener' | 'bb' | 'random') => candidates(PLAY_SPOTS[s], seat).map((b) => b.id);
    expect(ids(0, 'random')).toEqual(BOTS.map((b) => b.id));
    expect(ids(0, 'opener')).not.toContain('light3bet');
    expect(ids(2, 'bb')).not.toContain('light3bet');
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

  it('reads the guesses, and none from damaged data', () => {
    expect(parseRecord({ guesses: 5, right: 2 })).toEqual({ guesses: 5, right: 2 });
    for (const bad of [null, { guesses: 1, right: 2 }, { guesses: -1, right: -1 }, { guesses: '3', right: 1 }]) expect(parseRecord(bad)).toEqual({ guesses: 0, right: 0 });
  });
});

describe('what the choices say', () => {
  const step = (over: Partial<HiddenStep>, by: Partial<Record<BotId, number>> = {}): HiddenStep => ({
    hand: 1, street: 'turn', node: 'first', move: 'raise', label: 'Bet 4bb', cards: [0, 21], weak: true, solver: [0.8, 0, 0.2], odds: BOTS.map((b) => by[b.id] ?? 0.2), ...over,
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
    const s = { ...start('bluffer'), steps: [step({}), step({ move: 'passive', label: 'Check' }), step({ weak: false }), step({ street: 'river', node: 'bet', move: 'passive', solver: [0.5, 0.4, 0.1] }), step({ solver: null })] };
    const n = notes(s);
    expect(n.map((x) => [x.done, x.of])).toEqual([[1, 1], [0, 1], [1, 2]]);
    expect(n[2].expected).toBeCloseTo(0.4, 9);
  });
});
