// A turn with a shove and a call before the hero (realism review R-4): lib/overcall.ts and its grades in the tournament run.
import { describe, expect, it } from 'vitest';
import { HAND_CLASSES } from '../src/lib/hands';
import { overcallEv } from '../src/lib/overcall';
import { solveMultiPushFold, type MultiGame } from '../src/lib/pushfoldMulti';
import { canOvercall, type HandPlan, type HeroStop, overcallOk, resolveHand, type RunState, type RunStrategy, scoreOvercall } from '../src/lib/tourneyRun';
import type { StudyReport } from '../src/lib/study';
import { shippedTieMatrix } from './helpers';

const cls = (l: string) => HAND_CLASSES.findIndex((h) => h.label === l);
const game = (icm: boolean, stacks = [10, 10, 10, 10]): MultiGame => ({ stacks, ante: { type: 'bb', amount: 1 }, mode: icm ? 'icm' : 'chipEV', ...(icm ? { payouts: [0.5, 0.3, 0.2] } : {}) });
/** CO shoves, BTN calls, SB folds, hero in the BB. */
function spot(hand: string, g: MultiGame, s: RunStrategy) {
  const c = cls(hand);
  const plan = { no: 7, seat: [0, 1, 2, 3], heroPos: 3, labels: ['CO', 'BTN', 'SB', 'BB'], stacks: g.stacks, game: g, cards: [[0, 1], [2, 3], [4, 9], HAND_CLASSES[c].combos[0]], board: [], cls: [cls('AA'), cls('AA'), cls('72o'), c], u: [0, 0, 0.999999, 0], left: 4 } as unknown as HandPlan;
  return { plan, turn: resolveHand(plan, s) as HeroStop };
}

describe('overcallEv', () => {
  const g = game(false), s = solveMultiPushFold(shippedTieMatrix(), g, {});
  it('values a call against both ranges: big pairs win much, offsuit rags lose', () => {
    const ev = (h: string) => { const { plan, turn } = spot(h, g, s); expect(turn.others).toEqual([1]); return overcallEv(plan, s, turn, 4000)!; };
    const aa = ev('AA'), jj = ev('JJ'), rag = ev('72o'), ace = ev('A2o');
    expect(aa.diff).toBeGreaterThan(9);
    expect(aa.diff).toBeGreaterThan(jj.diff);
    expect(jj.diff).toBeGreaterThan(2);
    expect(rag.diff).toBeLessThan(-0.5);
    expect(ace.diff).toBeLessThan(0.3);
    expect(aa.se).toBeLessThan(0.3);
    expect(ev('JJ')).toEqual(jj); // same hand, same answer
  });
  it('ICM asks for far more', () => {
    const gi = game(true), si = solveMultiPushFold(shippedTieMatrix(), gi, {});
    const chip = spot('AJs', g, s), icm = spot('AJs', gi, si);
    expect(overcallEv(icm.plan, si, icm.turn, 3000)!.diff).toBeLessThan(overcallEv(chip.plan, s, chip.turn, 3000)!.diff - 1);
  });
  it('is graded only inside the model, with a call before the hero', () => {
    const { plan, turn } = spot('JJ', g, s), report = {} as StudyReport;
    expect(canOvercall(plan, turn, report)).toBe(true);
    expect(canOvercall(plan, { ...turn, others: [] }, report)).toBe(false);
    expect(canOvercall(plan, turn, { rare: true } as StudyReport)).toBe(false);
    expect(canOvercall({ ...plan, stacks: [30, 30, 30, 30] }, turn, report)).toBe(false);
  });
});

it('grades by the distance, and calls a close one a tie', () => {
  const g = game(false), s = solveMultiPushFold(shippedTieMatrix(), g, {}), { plan, turn } = spot('JJ', g, s);
  const grade = (diff: number, act: 'play' | 'fold' | 'over') => scoreOvercall({ level: 0, pool: 1 } as RunState, plan, turn, { diff, se: 0.1, chipValue: 1 }, act);
  expect(grade(5, 'play').score).toMatchObject({ grade: 'best', lossBb: 0 });
  expect(grade(5, 'over').decision).toMatchObject({ grade: 'best', action: 'all-in lại' });
  expect(grade(5, 'fold')).toMatchObject({ score: { grade: 'blunder', lossBb: 5, best: 'play' }, decision: { best: 'call', action: 'fold' } });
  expect(grade(-0.25, 'play').score.grade).toBe('correct');
  expect(grade(-0.5, 'play').score.grade).toBe('inaccuracy');
});

it('villains behind a shove and a call: wider on chips alone, premium hands under ICM', () => {
  const ok = (h: string, wide: boolean) => overcallOk(cls(h), 1, 0.5, 0.3, wide);
  for (const h of ['55', 'TT', 'AJo', 'KQs', 'QTs', 'A9s']) expect([ok(h, true), ok(h, false)]).toEqual([true, false]);
  for (const h of ['44', 'A9o', 'A5s', 'K9s']) expect(ok(h, true)).toBe(false);
  expect(ok('QQ', false)).toBe(true);
  expect(overcallOk(cls('TT'), 0.4, 0.1, 0.3, true)).toBe(false);
});
