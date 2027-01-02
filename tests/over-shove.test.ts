// A villain all-in over a short shove (B-137): who does it, the hero's turn behind it, and his second turn when it comes over his call.
import { describe, expect, it } from 'vitest';
import { overcallEv } from '../src/lib/overcall';
import { parseCard } from '../src/lib/cards';
import { goesOver, overcallOk } from '../src/lib/callRules';
import { classOf, HAND_CLASSES } from '../src/lib/hands';
import { defaultRunConfig, dealPlan, finishHand, freeDecision, handText, overcallRanges, overcallSkip, resolveHand, startRun, type HandPlan, type HandResult, type HeroStop, type RunStrategy } from '../src/lib/tourneyRun';
import type { StudyReport } from '../src/lib/study';
import { sitePreset, withFieldSize } from '../src/lib/tournament';

const base = withFieldSize(sitePreset('gg'), 200), idx = (l: string) => HAND_CLASSES.findIndex((h) => h.label === l);
/** Seat 0 always shoves; `calls` of the others with any hand. */
function spot(stacks: number[], heroPos: number, hole: string[], calls = true): { plan: HandPlan; strat: RunStrategy } {
  const c = hole.map((x) => x.split(' ').map(parseCard) as [number, number]), fill = (x: number) => new Array(169).fill(x);
  return {
    plan: {
      no: 1, seat: stacks.map((_, i) => i), heroPos, labels: ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'].slice(6 - stacks.length), stacks, game: { stacks, ante: { type: 'bb', amount: 1 }, mode: 'chipEV' } as HandPlan['game'],
      cards: c, board: '2d 9c 5h 2s Jd'.split(' ').map(parseCard), cls: c.map(([a, b]) => classOf(a, b)), u: stacks.map(() => 0.5), left: 30, settings: base,
    },
    strat: { push: stacks.map((_, k) => fill(k ? 0 : 1)), call: stacks.map((_, k) => stacks.map((__, j) => fill(j > k && calls ? 1 : 0))), forced: stacks.map(() => stacks.map(() => false)) },
  };
}
const total = (x: readonly number[]) => x.reduce((a, b) => a + b, 0);

describe('all-in over a short shove', () => {
  it('pairs and aces go over the top, KQ and JTs call; behind a caller only the premium hands', () => {
    expect(['22', 'A5o', 'KQs', 'JTs'].map((l) => goesOver(idx(l), false))).toEqual([true, true, false, false]);
    expect(['22', 'A5o', 'QQ', 'AKo'].map((l) => goesOver(idx(l), true))).toEqual([false, false, true, true]);
  });
  it('the hero behind it pays the bigger all-in; nobody goes over when no chips are left to win behind', () => {
    const { plan, strat } = spot([3, 10, 10, 10], 2, ['7s 6s', 'Ah 8d', 'Kc Kd', '9s 4d']), t = resolveHand(plan, strat) as HeroStop;
    expect(t.others).toEqual([1]);
    expect(t.acts!.slice(0, 2)).toEqual(['shove', 'over']);
    expect(t.toCall).toBeCloseTo(9.5, 9);
    expect(freeDecision(plan, t, 'play').title).toMatch(/Gặp shove của CO \(3bb\), BTN all-in lại/);
    const even = spot([10, 10, 10, 10], 2, ['7s 6s', 'Ah 8d', 'Kc Kd', '9s 4d']);
    expect((resolveHand(even.plan, even.strat) as HeroStop).acts![1]).toBe('call');
    // his range there: only the hands that go over
    expect(overcallRanges(strat, t, plan.stacks.map(() => false)).call).toBeCloseTo(100 * (78 + 12 * 16) / 1326, 6);
  });
  it('over the hero\'s call: he is asked again, and may fold, call or has nothing to raise', () => {
    const { plan, strat } = spot([3, 10, 12, 10], 1, ['7s 6s', 'Kh Qd', 'Ac Ad', '9s 4d']), a = resolveHand(plan, strat, 'play') as HeroStop;
    expect(a.before).toEqual(['play']);
    expect(a.stop).toEqual({ action: 'call', hero: 1, opener: 0 });
    expect(a.toCall).toBeCloseTo(7, 9);
    expect(a.canOver).toBe(false);
    const fold = resolveHand(plan, strat, ['play', 'fold']) as HandResult, call = resolveHand(plan, strat, ['play', 'play']) as HandResult;
    expect([fold.acts[1], call.acts[1]]).toEqual(['callFold', 'call']);
    expect([fold.final[1], call.final[1]]).toEqual([7, 0]); // the 3bb of his call stay in the pot
    for (const r of [fold, call]) expect(total(r.final)).toBeCloseTo(35, 9);
    expect(handText(plan, fold, [])).toMatch(/shove 3bb → Bạn \(BTN\) call → SB all-in lại 12bb → .*Bạn \(BTN\) fold/);
    expect(handText(plan, call, [])).toMatch(/Bạn \(BTN\) call thêm/);
  });
  it('a call is worth less when somebody can go over it, and the second answer is valued against the hands that do', () => {
    const far = spot([3, 12, 12, 12], 1, ['7s 6s', 'Qh Jd', 'Ac Ad', '9s 4d']), t = resolveHand(far.plan, far.strat) as HeroStop;
    const loose = overcallEv(far.plan, far.strat, t, 1500)!, alone = spot([3, 12, 12, 12], 1, ['7s 6s', 'Qh Jd', 'Ac Ad', '9s 4d'], false);
    expect(loose.diff).toBeLessThan(overcallEv(alone.plan, alone.strat, resolveHand(alone.plan, alone.strat) as HeroStop, 1500)!.diff);
    const again = resolveHand(far.plan, far.strat, 'play') as HeroStop, ev = (h: string) => {
      const c = HAND_CLASSES[idx(h)].combos[0];
      return overcallEv({ ...far.plan, cards: far.plan.cards.map((x, p) => (p === 1 ? [...c] : x)) as HandPlan['cards'], cls: far.plan.cls.map((x, p) => (p === 1 ? idx(h) : x)) }, far.strat, again, 1500)!.diff;
    };
    expect(ev('KK')).toBeGreaterThan(3);
    expect(ev('T8o')).toBeLessThan(-0.5);
  });
  it('a caller who gave up before his second turn leaves his chips in the pot (realism 14, P-1)', () => {
    const { plan, strat } = spot([3, 12, 11, 12], 2, ['7s 6s', 'Kh Td', '5c 5d', 'Ac Ad']), t = resolveHand(plan, strat, 'play') as HeroStop;
    expect(t.acts).toEqual(['shove', 'callFold', 'call', 'over']);
    const ev = overcallEv(plan, strat, t, 6000)!;
    expect(Math.abs(ev.need! - t.toCall / (t.pot + t.toCall))).toBeLessThan(0.03);
  });
  it('an all-in for less than a full raise does not let the hero raise again (TDA 49-A); his chips in the pot count (R-1, R-2)', () => {
    // 3bb is a raise of 2bb: 4.2bb on top is too small, 5bb is not
    const at = (over: number) => resolveHand(...(Object.values(spot([3, 12, over, 12], 1, ['7s 6s', 'Kh Qd', 'Ac Ad', 'Qc Qs'])) as [HandPlan, RunStrategy]), 'play') as HeroStop;
    expect([at(4.2).acts![2], at(4.2).canOver, at(5).canOver]).toEqual(['over', false, true]);
    const all = spot([3, 11, 12, 12], 1, ['7s 6s', 'Kh Qd', 'Ac Ad', '9s 4d']), t = resolveHand(all.plan, all.strat, 'play') as HeroStop;
    expect(t.toCall).toBeCloseTo(8, 9);
    expect(overcallSkip(all.plan, t, {} as StudyReport)).toBeNull(); // all-in with the call: no side pot to play
  });
  it('behind an all-in by a pair or an ace 99 and AQs earn on chips, with prize money TT and AK; behind a caller premiums', () => {
    const goes = (l: string, over: 'first' | 'later', icm = false) => overcallOk(idx(l), 1, 0.5, 0.35, false, over, icm);
    expect([goes('99', 'first'), goes('AQs', 'first'), goes('A5s', 'first'), goes('99', 'first', true), goes('TT', 'first', true), goes('99', 'later')]).toEqual([true, true, false, false, true, false]);
    expect(['AJo', 'TT'].map((l) => overcallOk(idx(l), 1, 0.5, 0.35, false, 'first', false, true))).toEqual([false, true]); // and somebody has called it
    expect(['QQ', 'KK'].map((l) => overcallOk(idx(l), 1, 0.5, 0.35, false, 'first', true, true))).toEqual([false, true]);
  });
  it('both answers are kept in the run', () => {
    const run = startRun(base, { ...defaultRunConfig(base), start: 'mid' }, 5), plan = dealPlan(run), none = plan.stacks.map(() => new Array(169).fill(0));
    const res = resolveHand(plan, { push: none, call: plan.stacks.map(() => none), forced: plan.stacks.map(() => []) }, 'fold') as HandResult;
    const free = { no: 1, pos: 'BTN', stackBb: 10, hand: 'KQo', title: '', action: 'call', need: 0.3 };
    expect(finishHand(run, plan, res, { first: { free }, free: { ...free, action: 'fold' } }).freeHands!.map((x) => x.action)).toEqual(['call', 'fold']);
  });
});
