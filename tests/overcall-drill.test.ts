// The exercise "Gặp shove và call" (lib/overcallDrill.ts).
import { describe, expect, it } from 'vitest';
import { rng } from '../src/lib/cards';
import { HAND_CLASSES } from '../src/lib/hands';
import { solveMultiPushFold } from '../src/lib/pushfoldMulti';
import { dealOvercall, overcallErrors, overcallHand, overcallTable, redoOf, redoPlan } from '../src/lib/overcallDrill';
import { drillRecord, drillStageOf, realShove } from '../src/lib/drill';
import { joinRows, pushfoldRow, reviewCards } from '../src/lib/leaks';
import { studyReport } from '../src/lib/study';
import { sitePreset, withEventType, withFieldSize } from '../src/lib/tournament';
import { defaultRunConfig, finishHand, onPost, overcallRanges, realRanges, resolveHand, type HandResult, type HeroStop } from '../src/lib/tourneyRun';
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

  it('deals no hand with a range that is solver noise or a shove too deep for the players behind', () => {
    const sat = withEventType(s, 'satellite');
    let met = 0;
    for (const [settings, start] of [[sat, 'bubble'], [sat, 'nearBubble'], [s, 'mid']] as const) {
      const rand = rng(5);
      for (let i = 0; i < 6; i++) {
        const t = overcallTable(settings, { ...defaultRunConfig(settings), start }, rand), sol = solveMultiPushFold(m, t.plan.game, { evs: true }), dealt = dealOvercall(t, sol, rand);
        if (!dealt) continue;
        met++;
        const { plan, turn } = dealt, { opener } = turn.stop;
        expect(realRanges(sol, turn, onPost(plan))).toBe(true);
        for (let p = opener + 1; p < plan.stacks.length; p++) expect(realShove(plan.stacks, { action: 'call', hero: p, opener })).toBe(true);
      }
    }
    expect(met).toBeGreaterThan(2);
  }, 60_000);

  it('deals a mistake again exactly as it was, only in the same tournament (B-130)', () => {
    const rand = rng(3);
    for (let i = 0, met = 0; met < 2; i++) {
      expect(i).toBeLessThan(12);
      const t = overcallTable(s, { ...defaultRunConfig(s), start: 'nearBubble' }, rand), sol = solveMultiPushFold(m, t.plan.game, { evs: true }), dealt = dealOvercall(t, sol, rand);
      if (!dealt) continue;
      met++;
      const plan = overcallHand(dealt.plan, studyReport(m, dealt.plan.game, sol, dealt.turn.stop, { bf: false }), false, rand)!, at = new Date(2026, 11, 1);
      const score = { action: 'play', grade: 'blunder', lossBb: 2, stakeBb: 5, lossShare: null } as never;
      const save = (replay: boolean, ms = 1200) => JSON.parse(JSON.stringify(drillRecord({ ...plan, stage: drillStageOf(plan.settings.stage) }, dealt.turn.stop, plan.cls[plan.heroPos], score, 'x', at, { others: dealt.turn.others, ms, redo: redoOf(t.seed, 'nearBubble', plan), replay })));
      const rec = save(false), again = redoPlan(s, rec)!;
      expect(again.plan).toEqual(plan);
      expect(again.from).toEqual(dealt.from);
      expect(resolveHand(again.plan, sol)).toEqual(resolveHand(plan, sol));
      expect(JSON.stringify(rec.spot).length).toBeLessThan(2000); // the account takes 4000
      const row = pushfoldRow(rec)!;
      expect(reviewCards([row]).cards.map((c) => c.key)).toEqual([pushfoldRow(save(true))!.card]);
      // the same wrong answer again on a page left open is another answer (realism 15, R-1)
      expect(joinRows([row], [row, pushfoldRow(save(true, 3400))!])).toHaveLength(2);
      expect(redoPlan(withFieldSize(s, 500), rec)).toBeNull();
      expect(redoPlan(withEventType(s, 'pko'), rec)).toBeNull();
      expect(redoPlan({ ...s, tableSize: 8 }, rec)).toBeNull();
      for (const bad of [undefined, {}, { ...rec.spot.redo, cards: [1, 1] }, { ...rec.spot.redo, hero: 99 }, { ...rec.spot.redo, start: 'x' }]) expect(redoPlan(s, { spot: { ...rec.spot, redo: bad } })).toBeNull();
    }
  }, 60_000);

  it('says that a table of two has no shove and call', () => {
    const errors = (x: typeof s) => overcallErrors(x, { ...defaultRunConfig(x), start: 'nearBubble' });
    expect(errors(s)).toEqual([]);
    expect(errors({ ...s, tableSize: 2 })).toHaveLength(1);
    expect(errors(withFieldSize(s, 2))).toHaveLength(1);
  });
});
