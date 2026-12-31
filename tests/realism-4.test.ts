// Realism round 4 (qa/reports/realism-4/player.md): what the exploit grade and its texts may claim, unfinished branches, hands of the day.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { exploitGrade, PlayDecision, unfinished } from '../src/lib/play/playHand';
import { waitText, weaknessFits } from '../src/lib/play/review';
import { botOf } from '../src/lib/play/bots';
import { countHand, handsToday } from '../src/lib/play/handsToday';

describe('exploitGrade (P-1)', () => {
  const first = ['check', 'bet', 'allin'] as const, facing = ['fold', 'call', 'allin'] as const;
  it('never calls a standard value bet a serious mistake for not slow-playing', () => {
    expect(exploitGrade(first, [0, 4.74, 6], 1, 19.5, false, 0)).toBe('inaccuracy');
    expect(exploitGrade(first, [0, 4.74, 6], 1, 19.5, false, 3)).toBe('blunder'); // a bad bet against the solver too
    expect(exploitGrade(first, [0, 4.74, 6], 1, 19.5, false, null)).toBe('blunder');
    expect(exploitGrade(first, [4.74, 0, 6], 0, 19.5, false, 0)).toBe('blunder'); // a missed bet stays one
  });
  it('grades nothing that rests on answers to a bet or raise where the solver hardly goes', () => {
    expect(exploitGrade(facing, [12, 2.65, 0], 1, 28.4, true, null)).toBeNull();
    expect(exploitGrade(facing, [0, 2.65, 5], 2, 28.4, true, null)).toBeNull();
    expect(exploitGrade(facing, [12, 0, 5], 0, 28.4, true, null)).toBe('blunder'); // call or fold only needs his range
    expect(exploitGrade(facing, [12, 2.65, 0], 1, 28.4, false, null)).toBe('mistake');
  });
});

it('sees a branch that is not finished: a hand plays the action but would lose much with it (P-4)', () => {
  expect(unfinished(4.59, 46, 0.13)).toBe(true);
  expect(unfinished(4.59, 46, 0.03)).toBe(false);
  expect(unfinished(1, 46, 0.5)).toBe(false);
});

it('says why waiting is better in words that fit the street and the hand (P-2)', () => {
  const d = (street: PlayDecision['street'], equity: number, kind = 'check') => ({ street, equity, options: [{ kind }, { kind: 'bet' }] }) as unknown as PlayDecision;
  expect(waitText(d('river', 0.7), 0, false)).toContain('check để bot tự bet');
  expect(waitText(d('river', 0.7), 0, true)).not.toContain('tự bet');
  for (const closes of [true, false]) expect(waitText(d('river', 0.7), 0, closes)).not.toContain('sau.');
  expect(waitText(d('turn', 0.12), 0, false)).toContain('chưa đủ mạnh');
  expect(waitText(d('flop', 0.8), 0, false)).toContain('sau.');
  expect(waitText(d('turn', 0.8, 'call'), 0, false)).toContain('call lời hơn');
});

describe('hands of the day (P-6)', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('counts whole hands and starts again the next day', () => {
    const m = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => m.set(k, v), removeItem: (k: string) => m.delete(k) });
    expect(handsToday(5)).toBe(0);
    countHand(5); countHand(5);
    expect(handsToday(5)).toBe(2);
    expect(handsToday(6)).toBe(0);
    countHand(6);
    expect(handsToday(6)).toBe(1);
    m.set('gto.playToday', '{"day":6,"n":"x"}');
    expect(handsToday(6)).toBe(0);
  });
});

it('names the weakness of the bot only where it is the reason, and believes no bluff against a caller (realism-checker R-4)', () => {
  const d = (street: string, equity: number, kind: string) => ({ street, equity, options: [{ kind }] }) as unknown as PlayDecision;
  expect(weaknessFits(botOf('station'), d('river', 0.3, 'allin'), 0)).toBe(false);
  expect(weaknessFits(botOf('station'), d('river', 0.8, 'bet'), 0)).toBe(true);
  expect(weaknessFits(botOf('folder'), d('turn', 0.2, 'bet'), 0)).toBe(true);
  expect(weaknessFits(botOf('light3bet'), d('river', 0.2, 'fold'), 0)).toBe(false);
  expect(weaknessFits(botOf('bluffer'), d('river', 0.4, 'call'), 0)).toBe(true);
  expect(exploitGrade(['check', 'bet', 'allin'], [2, 2, 0], 1, 12, false, null, true)).toBeNull();
  expect(exploitGrade(['check', 'bet', 'allin'], [0, 2, 4], 1, 12, false, null, true)).toBe('mistake'); // bluffing him stays wrong
  expect(exploitGrade(['check', 'bet', 'allin'], [0, 4, 6], 1, 12, false, 0, true)).toBe('blunder'); // also a bluff the solver is indifferent to
  expect(exploitGrade(['fold', 'call', 'allin'], [0, 1, 6], 2, 12, false, 0)).toBe('blunder'); // folding is not slow-playing
});

it('does not say that a bot that calls too much folds weak hands to a bet', () => {
  const d = (street: string, kind = 'check') => ({ street, equity: 0.6, options: [{ kind }] }) as unknown as PlayDecision;
  for (const street of ['flop', 'river']) for (const closes of [true, false]) expect(waitText(d(street), 0, closes, botOf('station'))).not.toMatch(/bỏ nhiều tay yếu|ít trả tiền|tự bet/);
  expect(waitText(d('turn'), 0, false, botOf('folder'))).toContain('bỏ nhiều tay yếu');
});
