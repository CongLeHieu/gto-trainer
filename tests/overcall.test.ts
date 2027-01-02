// A turn with a shove and a call before the hero (realism review R-4): lib/overcall.ts and its grades in the tournament run.
import { describe, expect, it } from 'vitest';
import { HAND_CLASSES } from '../src/lib/hands';
import { overcallEv } from '../src/lib/overcall';
import { solveMultiPushFold, type MultiGame } from '../src/lib/pushfoldMulti';
import { bountyInPlay, callFreq, canOvercall, type HandPlan, type HeroStop, overcallInHeroBb, overcallOk, overcallSkip, resolveHand, type RunState, type RunStrategy, scoreOvercall } from '../src/lib/tourneyRun';
import { studyReport, type StudyReport } from '../src/lib/study';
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
  it('who folded before the hero stays out, whatever he held (the ranges given may play his hand)', () => {
    const { plan, turn } = spot('A8o', g, s);
    expect(overcallEv({ ...plan, cls: plan.cls.map((c, p) => (p === 2 ? cls('AA') : c)), u: [0, 0, 0, 0] }, s, turn, 1000)).toEqual(overcallEv(plan, s, turn, 1000));
  });
  it('says the equity and what the call needs: the chip price without ICM, more with it', () => {
    const gi = game(true), si = solveMultiPushFold(shippedTieMatrix(), gi, {});
    const c = spot('JJ', g, s), i = spot('JJ', gi, si);
    const chip = overcallEv(c.plan, s, c.turn, 6000)!, icm = overcallEv(i.plan, si, i.turn, 6000)!;
    expect(chip.need!).toBeCloseTo(c.turn.toCall / (c.turn.pot + c.turn.toCall), 1);
    expect(chip.equity! > chip.need!).toBe(chip.diff > 0);
    expect(icm.need!).toBeGreaterThan(chip.need! + 0.05);
    expect(icm.equity! > icm.need!).toBe(icm.diff > 0);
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

it('a villain behind a blind that is all-in on its post plays a real range (realism 4, R-1)', () => {
  const g = game(false, [18, 18, 18, 0.4, 18]), s = solveMultiPushFold(shippedTieMatrix(), g, {});
  expect(s.forced[0][3]).toBe(true);
  const calls = (h: string, shover: number, price = 0.45) => callFreq(s, shover, 4, cls(h), price);
  for (const k of [0, 2]) expect([calls('AA', k), calls('92o', k), calls('72o', k)]).toEqual([1, 0, 0]);
  expect(calls('72o', 0, 0.1)).toBe(1);
  expect(callFreq(s, 0, 1, cls('AA'), 0.45)).toBe(s.call[0][1][cls('AA')]);
});

it('ICM: two busts in one hand pay the hero the place of his stack (realism 4, R-2)', () => {
  // the hero covers the callers by a little: beaten by the shover he finishes above them
  const diff = (stacks: number[]) => {
    const g = game(true, stacks), s = solveMultiPushFold(shippedTieMatrix(), g, {}), { plan, turn } = spot('KK', g, s);
    return overcallEv(plan, s, turn, 3000)!.diff;
  };
  expect(diff([14, 8, 10, 9.5])).toBeGreaterThan(diff([14, 8.6, 10, 9.5]) + 0.2);
});

it('is not graded when much can still be bet in a side pot, with the reason (realism 4, R-3)', () => {
  const g = game(false, [4, 12, 12, 13]), s = solveMultiPushFold(shippedTieMatrix(), g, {}), { plan } = spot('JJ', g, s);
  plan.cls[1] = cls('KQs'); // a flat call: with AA he goes over the top
  const turn = resolveHand(plan, s) as HeroStop;
  expect(overcallSkip(plan, turn, {} as StudyReport)).toContain('side pot');
  expect(overcallSkip(plan, turn, { rare: true } as StudyReport)).toContain('hiếm');
});

it('ICM: grades in bb of the hero\'s own stack, like every other turn of the run', () => {
  const g = game(true, [14, 10, 10, 4]), m = shippedTieMatrix(), s = solveMultiPushFold(m, g, { evs: true }), { plan, turn } = spot('JJ', g, s);
  const report = studyReport(m, g, s, turn.stop, { bf: false }), ev = { diff: 1, se: 0.1, chipValue: report.chipValue };
  const own = overcallInHeroBb(plan, ev, report);
  expect(report.heroChipValue).not.toBeCloseTo(report.chipValue, 3);
  expect(own.chipValue).toBeCloseTo(report.heroChipValue, 9);
  expect(own.diff * own.chipValue).toBeCloseTo(ev.diff * ev.chipValue, 9);
  // the $EV lost is the whole loss, also where the bb are capped at his stack
  const { score } = scoreOvercall({ level: 0, pool: 1 } as RunState, plan, turn, { ...own, diff: 9 }, 'fold');
  expect(score.lossBb).toBe(4);
  expect(score.lossShare).toBeCloseTo(9 * own.chipValue, 9);
});

it('bounties count when the hero can knock somebody out', () => {
  const plan = (stacks: number[]) => ({ heroPos: 3, stacks }) as unknown as HandPlan, turn = { stop: { action: 'call', hero: 3, opener: 0 }, others: [1] } as unknown as HeroStop;
  expect(bountyInPlay(plan([10, 20, 5, 12]), turn, 'pko')).toBe(true);
  expect(bountyInPlay(plan([15, 20, 5, 12]), turn, 'pko')).toBe(false); // the short one is not in the pot
  expect(bountyInPlay(plan([10, 20, 5, 12]), turn, 'freezeout')).toBe(false);
});
