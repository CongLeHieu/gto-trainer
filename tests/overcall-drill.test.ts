// The exercise "Gặp shove và call" (lib/overcallDrill.ts).
import { describe, expect, it } from 'vitest';
import { rng } from '../src/lib/cards';
import { HAND_CLASSES } from '../src/lib/hands';
import { solveMultiPushFold } from '../src/lib/pushfoldMulti';
import { dealOvercall, overcallHand, overcallRanges, overcallTable } from '../src/lib/overcallDrill';
import { studyReport } from '../src/lib/study';
import { sitePreset, withEventType, withFieldSize } from '../src/lib/tournament';
import { defaultRunConfig, finishHand, onPost, resolveHand, type HandResult, type HeroStop } from '../src/lib/tourneyRun';
import { shippedTieMatrix } from './helpers';

const s = withEventType({ ...withFieldSize(sitePreset('gg'), 1000), tableSize: 6 }, 'freezeout'), m = shippedTieMatrix();

describe('dealOvercall', () => {
  it('seats the hero behind a shove and a call, with one deck, and the hand can be played out either way', () => {
    let met = 0;
    for (let seed = 1; seed <= 5; seed++) {
      const rand = rng(seed), t = overcallTable(s, { ...defaultRunConfig(s), start: 'mid', model: 'chipEV' }, rand), sol = solveMultiPushFold(m, t.plan.game, { evs: true });
      const dealt = dealOvercall(t, sol, rand);
      if (!dealt) continue;
      met++;
      const { turn, from } = dealt, hero = dealt.plan.heroPos, posted = onPost(dealt.plan);
      expect(from.seats.filter((x) => x?.id === 0)).toHaveLength(1);
      expect(from.seats[dealt.plan.seat[hero]]!.id).toBe(0);
      expect(new Set(from.seats.flatMap((x) => (x ? [x.id] : []))).size).toBe(from.seats.filter(Boolean).length);
      expect(from.seats.map((x) => x?.chips)).toEqual(t.from.seats.map((x) => x?.chips));
      expect(turn.stop.action).toBe('call');
      expect(turn.stop.opener).toBeLessThan(hero);
      expect(turn.others.some((p) => !posted[p] && p > turn.stop.opener && p < hero)).toBe(true);
      const report = studyReport(m, dealt.plan.game, sol, turn.stop, { bf: false });
      for (let i = 0; i < 20; i++) {
        const plan = overcallHand(dealt.plan, report, i % 2 === 0, rand)!;
        expect(new Set([...plan.cards.flat(), ...plan.board]).size).toBe(2 * plan.cards.length + 5);
        expect(HAND_CLASSES[plan.cls[hero]].combos.some(([a, b]) => plan.cards[hero].includes(a) && plan.cards[hero].includes(b))).toBe(true);
        expect((resolveHand(plan, sol) as HeroStop).stop).toEqual(turn.stop); // the action before him is the same
        for (const act of ['play', 'fold'] as const) expect(finishHand(from, plan, resolveHand(plan, sol, act) as HandResult, {}).log.length).toBeGreaterThan(0);
      }
      const r = overcallRanges(sol, turn, posted);
      expect(r.shove).toBeGreaterThan(0);
      expect(r.caller === null || r.caller > turn.stop.opener).toBe(true);
    }
    expect(met).toBeGreaterThan(2);
  }, 60_000);

  it('deals strong hands from those that call the shove alone, others also from below', () => {
    const rand = rng(9), t = overcallTable(s, { ...defaultRunConfig(s), start: 'mid', model: 'chipEV' }, rand), sol = solveMultiPushFold(m, t.plan.game, { evs: true }), dealt = dealOvercall(t, sol, rand)!;
    const report = studyReport(m, dealt.plan.game, sol, dealt.turn.stop, { bf: false });
    const calls = (strong: boolean) => Array.from({ length: 100 }, () => report.diffBb[overcallHand(dealt.plan, report, strong, rand)!.cls[dealt.plan.heroPos]] > 0).filter(Boolean).length;
    expect(calls(true)).toBe(100);
    expect(calls(false)).toBeLessThan(90);
  }, 60_000);
});
