// QA cold-calls, bots R-1, R-2, P-2: normal plays the preflop model does not make are no mistakes in the bot game.
import { describe, expect, it } from 'vitest';
import { parseCards } from '../src/lib/cards';
import { scorePreflop } from '../src/lib/drillPreflop';
import { isGood } from '../src/lib/drill';
import { HAND_CLASSES } from '../src/lib/hands';
import { botOf, exploitPreflop } from '../src/lib/play/bots';
import { BB_CALL_NOTE, fairExploit, fairPreflop, JAM_NOTE, LIMP_RAISE_NOTE, topPairOrBetter } from '../src/lib/play/fairGrade';
import { HU_SPOTS, huSpot, PLAY_SPOTS, playGame } from '../src/lib/play/spots';
import { PreflopNodeKind, preflopReport } from '../src/lib/preflopStudy';
import { shippedTieMatrix } from './helpers';
import { preflopOf } from './playHelpers';

const cls = (label: string) => HAND_CLASSES.findIndex((c) => c.label === label);
const at = async (id: string, kind: PreflopNodeKind) => {
  const s = PLAY_SPOTS.find((x) => x.id === id)!;
  return preflopReport(await preflopOf(playGame(s), s.opener), { kind, hero: kind === 'rfi' ? s.opener : 8, opener: s.opener });
};

describe('fairPreflop', () => {
  it('a call in the BB with a hand the model only raises is right, a slow-played monster and a fold are not', async () => {
    const r = await at('btn40', 'vsRaise');
    for (const h of ['AJo', '88', '77']) {
      const c = cls(h), call = r.actions.indexOf('call');
      expect([h, r.actions[r.best[c]], scorePreflop(r, c, call).grade]).toEqual([h, 'raise', 'inaccuracy']);
      const f = fairPreflop(r, c, call);
      expect([f.grade, f.loss[call], f.note]).toEqual(['correct', 0, BB_CALL_NOTE]);
      const fold = fairPreflop(r, c, r.actions.indexOf('fold'));
      expect(fold.loss[fold.best]).toBe(0);
      expect(fold.grade).toBe(scorePreflop(r, c, r.actions.indexOf('fold')).grade);
      expect(fold.note).not.toBe(BB_CALL_NOTE);
    }
    for (const h of ['AA', 'AKo']) expect([h, fairPreflop(r, cls(h), r.actions.indexOf('call')).grade]).toEqual([h, 'inaccuracy']);
  });
  it('the SB may limp or raise where the model sees little between them', async () => {
    const r = await at('sb25', 'rfi'), raise = r.actions.indexOf('raise');
    for (const h of ['AKo', 'AQo', 'KQo']) {
      const f = fairPreflop(r, cls(h), raise);
      expect([h, f.grade, f.loss[raise]]).toEqual([h, 'correct', 0]);
      expect([JAM_NOTE, LIMP_RAISE_NOTE]).toContain(f.note);
    }
  });
  it('a raise over a limp has no grade, a check has one', async () => {
    const r = await at('sb25', 'vsLimp'), raise = r.actions.indexOf('raise'), check = r.actions.indexOf('call');
    for (const h of ['72o', 'K9o', '87s', 'AA']) {
      expect(fairPreflop(r, cls(h), raise).grade).toBeNull();
      expect(fairPreflop(r, cls(h), check).grade).not.toBeNull();
    }
    expect(fairPreflop(r, cls('72o'), check).loss[check]).toBe(0);
    expect(fairPreflop(r, cls('AA'), check).grade).toBe('inaccuracy');
  });
  it('a limp or raise where an all-in under 20bb is best keeps the grade of the drill', async () => {
    const s = HU_SPOTS[3], c = cls('33');
    const r = preflopReport(await preflopOf(playGame(s), s.opener), { kind: 'rfi', hero: s.opener, opener: s.opener });
    expect(r.actions[r.best[c]]).toBe('allin');
    for (const a of ['call', 'raise'] as const) expect(fairPreflop(r, c, r.actions.indexOf(a)).grade).toBe('inaccuracy');
  });
  it('against a flawed bot the play its flaw makes best is still the one to find', async () => {
    const s = HU_SPOTS[0], game = playGame(s), res = await preflopOf(game, s.opener), node = { kind: 'vsRaise' as const, hero: 1, opener: s.opener };
    const real = await exploitPreflop(shippedTieMatrix(), game, res, botOf('light3bet'), true);
    const r = preflopReport(res, node), versus = preflopReport(real, node), c = cls('ATs'), raise = r.actions.indexOf('raise');
    expect([r.actions[r.best[c]], versus.actions[versus.best[c]]]).toEqual(['raise', 'allin']);
    const f = fairExploit(r, versus, c, raise);
    expect(['mistake', 'blunder']).toContain(f.grade);
    expect(f.loss[raise]).toBeGreaterThan(0.3);
  });
});

describe('heads-up (QA realism-mini, player-final)', () => {
  const grade = async (stack: number, kind: PreflopNodeKind, h: string, a: 'fold' | 'call' | 'raise' | 'allin') => {
    const s = huSpot(stack), opens = kind === 'vsIso' || kind === 'vs3bet';
    const r = preflopReport(await preflopOf(playGame(s), 0), { kind, hero: opens ? 0 : 1, opener: 0, ...(opens ? { responder: 1 } : {}) });
    return fairPreflop(r, cls(h), r.actions.indexOf(a)).grade;
  };
  it('normal calls under 20bb and against a 3-bet are right', async () => {
    for (const h of ['KTs', 'QJs', 'T9s', '55']) expect([h, isGood((await grade(17, 'vsRaise', h, 'call'))!)]).toEqual([h, true]);
    for (const h of ['TT', '99', 'AJs', 'KQs']) expect([h, isGood((await grade(38, 'vs3bet', h, 'call'))!)]).toEqual([h, true]);
    expect(isGood((await grade(17, 'vsRaise', '42o', 'call'))!)).toBe(false);
  });
  it('a deep all-in over a limp has no grade; the fold to a raise of a limp costs an Inaccuracy at most', async () => {
    expect(await grade(38, 'vsLimp', 'T5o', 'allin')).toBeNull();
    expect(await grade(17, 'vsLimp', 'A9o', 'allin')).not.toBeNull();
    expect(['correct', 'inaccuracy']).toContain(await grade(20, 'vsIso', 'T9o', 'fold'));
  });
});

it('topPairOrBetter: the hand itself must make it', () => {
  const t = (hand: string, board: string) => topPairOrBetter(parseCards(hand), parseCards(board));
  expect([t('KhJd', 'KcTd6c'), t('AhAd', 'KcTd6c'), t('6h6d', 'KcTd6c'), t('Th6d', 'KcTd6c'), t('KhJd', 'KcKd6c'), t('Ah6d', 'KcKd6s')]).toEqual([true, true, true, true, true, false]);
  expect([t('JhTd', 'KcTd6c'), t('9h9d', 'KcTd6c'), t('AhQd', 'KcTd6c')]).toEqual([false, false, false]);
});
