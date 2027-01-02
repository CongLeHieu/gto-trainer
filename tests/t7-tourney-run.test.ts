import { describe, expect, it } from 'vitest';
import { HAND_CLASSES } from '../src/lib/hands';
import {
  balancedSeats, bustPlaces, dealPlan, defaultRunConfig, finishHand, HandPlan, heroSeat, parseRun, playersLeft, resolveHand, RunConfig, runConfigErrors,
  runMode, RunState, RunStrategy, startRun,
} from '../src/lib/tourneyRun';
import { sitePreset, withEventType, withFieldSize } from '../src/lib/tournament';
import { solveMultiPushFold } from '../src/lib/pushfoldMulti';
import { studyReport } from '../src/lib/study';
import { heroTurn, LOG_MAX, runSkip, scoreRunDecision } from '../src/lib/tourneyRun';
import { shippedTieMatrix } from './helpers';

const base = withEventType(withFieldSize(sitePreset('gg'), 100), 'freezeout');
const cfg = (patch: Partial<RunConfig> = {}): RunConfig => ({ ...defaultRunConfig(base), ...patch });

/** A simple strategy: shove the top `open` share of classes (by index order of strength proxy), call the top `call` share. */
function fakeStrategy(n: number, open = 0.3, call = 0.12): RunStrategy {
  // Strength proxy: pairs and high cards first (row + col small on the 13×13 grid).
  const rank = HAND_CLASSES.map((h) => h.index).sort((a, b) => ((a / 13 | 0) + (a % 13)) - ((b / 13 | 0) + (b % 13)));
  const top = (share: number) => { const r = new Array(169).fill(0); rank.slice(0, Math.round(share * 169)).forEach((i) => { r[i] = 1; }); return r; };
  return {
    push: Array.from({ length: n }, () => top(open)),
    call: Array.from({ length: n }, (_, k) => Array.from({ length: n }, (_, j) => (j > k ? top(call) : []))),
    forced: Array.from({ length: n }, () => new Array(n).fill(false)),
  };
}

const chipsOf = (st: RunState) => st.seats.reduce((a, x) => a + (x?.chips ?? 0), 0) + st.fieldChips;

/** Plays a run to the end with the fake strategy; the hero shoves / calls by the same rule. */
function playOut(st: RunState, maxHands = 5000): { st: RunState; checks: number } {
  let checks = 0;
  while (!st.finish && st.no < maxHands) {
    const plan = dealPlan(st);
    const strat = fakeStrategy(plan.stacks.length);
    const first = resolveHand(plan, strat);
    let res = first;
    if (first.stop) {
      const node = first.stop;
      const f = node.action === 'open' ? strat.push[node.hero][plan.cls[plan.heroPos]] : strat.call[node.opener][node.hero][plan.cls[plan.heroPos]];
      res = resolveHand(plan, strat, f > 0.5 ? ['play', 'play'] : 'fold');
    }
    if (res.stop) throw new Error('stopped twice');
    const before = chipsOf(st);
    const sumIn = plan.stacks.reduce((a, x) => a + x, 0), sumOut = res.final.reduce((a, x) => a + x, 0);
    expect(sumOut).toBeCloseTo(sumIn, 6);
    st = finishHand(st, plan, res);
    if (!st.finish) {
      expect(chipsOf(st)).toBeCloseTo(before, 4);
      expect(playersLeft(st)).toBeGreaterThan(1);
      checks++;
    }
  }
  return { st, checks };
}

describe('T-7 tournament run engine', () => {
  it('balances tables evenly', () => {
    expect(balancedSeats(100, 9)).toBe(9);
    expect(balancedSeats(12, 9)).toBe(6);
    expect(balancedSeats(10, 9)).toBe(5);
    expect(balancedSeats(9, 9)).toBe(9);
    expect(balancedSeats(17, 8)).toBe(6);
    expect(balancedSeats(2, 8)).toBe(2);
  });

  it('starts at the stage preset with the chosen average stack and conserves chips', () => {
    const st = startRun(base, cfg({ start: 'bubble', avgBb: 15 }), 7);
    const left = playersLeft(st);
    expect(left).toBe(16); // 100 runners, 15 paid (top15) → bubble = 16 left
    expect(chipsOf(st)).toBeCloseTo(st.total, 6);
    expect(st.total / left).toBeCloseTo(15, 0);
    expect(heroSeat(st)).toBeGreaterThanOrEqual(0);
    expect(st.seats[heroSeat(st)]!.chips).toBe(15);
  });

  it('a final-table start seats everyone and the chips add up to left × avg', () => {
    const st = startRun(base, cfg({ start: 'finalTable', avgBb: 20 }), 3);
    expect(st.fieldCount).toBe(0);
    expect(st.seats.filter(Boolean).length).toBe(base.tableSize);
    expect(chipsOf(st)).toBeCloseTo(base.tableSize * 20, 6);
  });

  it('plays whole runs to a finish, conserving chips; places within the field', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const { st } = playOut(startRun(base, cfg({ start: 'nearBubble', speed: 'hyper' }), seed));
      expect(st.finish).not.toBeNull();
      expect(st.finish!.place).toBeGreaterThanOrEqual(1);
      expect(st.finish!.place).toBeLessThanOrEqual(17);
      if (st.finish!.place <= 15) expect(st.finish!.prize).toBeGreaterThan(0);
      else expect(st.finish!.prize).toBe(0);
      expect(st.finish!.won).toBe(st.finish!.place === 1);
    }
  });

  it('blinds rise every level and the trail records the hero stack', () => {
    let st = startRun(base, cfg({ start: 'mid', speed: 'hyper' }), 11);
    for (let i = 0; i < 12 && !st.finish; i++) {
      const plan = dealPlan(st);
      const strat = fakeStrategy(plan.stacks.length, 0, 0); // nobody shoves: blinds and antes only
      let res = resolveHand(plan, strat);
      if (res.stop) res = resolveHand(plan, strat, 'fold');
      st = finishHand(st, plan, res as Exclude<typeof res, { stop: unknown }>);
    }
    expect(st.level).toBe(2);
    expect(st.bb).toBeCloseTo(1.5, 9); // 1.000/2.000 → 1.250/2.500 → 1.500/3.000
    expect(st.trail.length).toBe(3);
  });

  it('the hero stops at the right node and the result does not depend on calling resolve twice', () => {
    const st = startRun(base, cfg({ start: 'finalTable' }), 21);
    const plan = dealPlan(st);
    const n = plan.stacks.length;
    // Everyone folds except the hero's decision.
    const strat = fakeStrategy(n, 0, 0);
    const r = resolveHand(plan, strat);
    if (plan.heroPos === n - 1) {
      expect(r.stop).toBeUndefined();
      expect(r.stop === undefined && r.acts[n - 1]).toBe('walk');
    } else {
      expect(r.stop).toEqual({ action: 'open', hero: plan.heroPos, opener: plan.heroPos });
      const a = resolveHand(plan, strat, 'play'), b = resolveHand(plan, strat, 'play');
      expect(a).toEqual(b);
    }
  });

  it('a villain shove stops the hero at a call node; a forced caller has no decision', () => {
    const st = startRun(base, cfg({ start: 'finalTable' }), 5);
    const plan: HandPlan = dealPlan(st);
    const n = plan.stacks.length;
    plan.heroPos = n - 1;
    const strat = fakeStrategy(n, 0, 0);
    strat.push[0] = new Array(169).fill(1);
    expect(resolveHand(plan, strat).stop).toEqual({ action: 'call', hero: n - 1, opener: 0 });
    strat.forced[0][n - 1] = true;
    const r = resolveHand(plan, strat);
    expect(r.stop).toBeUndefined();
    expect(r.stop === undefined && r.caller).toBe(n - 1);
  });

  it('bust places: the smaller starting stack finishes lower', () => {
    expect(bustPlaces([5, 3, 10], [0, 0, 18], 20)).toEqual([{ pos: 1, place: 20 }, { pos: 0, place: 19 }]);
  });
  it('bust places: equal stacks share the best of their places (TDA rule 22, B-138)', () => {
    expect(bustPlaces([5, 5, 10], [0, 0, 20], 20)).toEqual([{ pos: 0, place: 19, ties: 1 }, { pos: 1, place: 19, ties: 1 }]);
    expect(bustPlaces([5, 3, 5, 10], [0, 0, 0, 23], 9)).toEqual([{ pos: 1, place: 9 }, { pos: 0, place: 7, ties: 1 }, { pos: 2, place: 7, ties: 1 }]);
  });

  it('auto model switches to ICM near the money', () => {
    const st = startRun(base, cfg({ start: 'mid' }), 1);
    expect(runMode(st)).toBe('chipEV'); // 50 left, 15 paid
    const st2 = startRun(base, cfg({ start: 'nearBubble' }), 1);
    expect(runMode(st2)).toBe('icm');
    expect(runMode({ ...st2, config: { ...st2.config, model: 'chipEV' } })).toBe('chipEV');
  });

  it('validates the config and rejects a satellite start where everyone has a seat', () => {
    expect(runConfigErrors(cfg({ avgBb: 13 }))).toHaveLength(1);
    const sat = withEventType(withFieldSize(sitePreset('gg'), 100), 'satellite');
    expect(runConfigErrors(cfg({ start: 'finalTable' }), sat).length).toBeGreaterThan(0);
  });

  it('survives a JSON round trip; parseRun rejects garbage', () => {
    const st = startRun(base, cfg(), 9);
    expect(parseRun(JSON.parse(JSON.stringify(st)))).toEqual(st);
    expect(parseRun({ v: 2 })).toBeNull();
    expect(parseRun(null)).toBeNull();
    expect(parseRun({ ...st, seats: [{ id: 0, chips: -1 }, null] })).toBeNull();
  });

  it('the hand game matches the real solver input (stacks in action order, hero position)', () => {
    const st = startRun(base, cfg({ start: 'finalTable', model: 'chipEV' }), 13);
    const plan = dealPlan(st);
    expect(plan.game.stacks).toEqual(plan.stacks.map((x) => Math.min(100, x)));
    expect(plan.game.mode).toBe('chipEV');
    const res = solveMultiPushFold(shippedTieMatrix(), plan.game, { maxIterations: 50 });
    expect(res.push.length).toBe(plan.stacks.length - 1);
    const r = resolveHand(plan, res);
    expect(r).toBeDefined();
  });

  it('a real hand: the hero node report, its turn and its score (chipEV final table)', () => {
    const m = shippedTieMatrix();
    let st = startRun(base, cfg({ start: 'finalTable', model: 'chipEV', autoFold: false }), 31);
    let scored = 0;
    for (let i = 0; i < 40 && !st.finish && scored < 3; i++) {
      const plan = dealPlan(st);
      const res0 = solveMultiPushFold(m, plan.game, { evs: true, maxIterations: 200 });
      const first = resolveHand(plan, res0);
      if (!first.stop) { st = finishHand(st, plan, first); continue; }
      const report = studyReport(m, plan.game, res0, first.stop);
      const turn = heroTurn(plan, first, report, false);
      expect(turn.fold).toBeUndefined();
      const done = resolveHand(plan, res0, 'fold');
      if (done.stop) throw new Error('stopped twice');
      if (!turn.fold && turn.free === null) {
        const { score, decision } = scoreRunDecision(st, plan, report, 'fold');
        expect(score.lossBb).toBeGreaterThanOrEqual(0);
        expect(decision.action).toBe('fold');
        expect(decision.lossBuyIns).toBeNull();
        st = finishHand(st, plan, done, { decision });
        expect(st.decisions.at(-1)).toEqual(decision);
        scored++;
      } else st = finishHand(st, plan, done, { free: true });
    }
    expect(scored).toBeGreaterThan(0);
  });

  it('QA P-3: a short hero facing a deep shove is scored; a deep effective stack is not (realism U-8: 12bb early, 15bb late)', () => {
    expect(runSkip([30, 12, 15, 8], { action: 'call', hero: 3, opener: 0 })).toBeNull();
    expect(runSkip([30, 12, 15, 14], { action: 'call', hero: 3, opener: 2 })).toBeNull(); // SB, 14bb effective
    expect(runSkip([30, 12, 15, 25], { action: 'call', hero: 3, opener: 1 })).toBeNull(); // 12bb shover
    expect(runSkip([30, 12, 15, 25], { action: 'call', hero: 3, opener: 0 })).toMatch(/hiệu dụng/);
    expect(runSkip([30, 12, 15, 8], { action: 'open', hero: 0, opener: 0 })).not.toBeNull(); // UTG deep open
  });

  it('QA P-4: the big blind moves one occupied seat per hand, also after a bust', () => {
    let st = startRun(base, cfg({ start: 'finalTable' }), 77);
    let checked = 0;
    for (let i = 0; i < 200 && !st.finish && checked < 30; i++) {
      const plan = dealPlan(st);
      const strat = fakeStrategy(plan.stacks.length, 0.25, 0.25);
      let res = resolveHand(plan, strat);
      if (res.stop) res = resolveHand(plan, strat, 'fold');
      if (res.stop) throw new Error('stopped twice');
      const next = finishHand(st, plan, res);
      if (next.finish) break;
      const bbSeat = plan.seat[plan.seat.length - 1];
      const nextPlan = dealPlan(structuredClone(next));
      const size = next.seats.length;
      let want = -1;
      for (let d = 1; d <= size; d++) if (next.seats[(bbSeat + d) % size]) { want = (bbSeat + d) % size; break; }
      expect(nextPlan.seat[nextPlan.seat.length - 1]).toBe(want);
      st = next;
      checked++;
    }
    expect(checked).toBeGreaterThan(5);
  });

  it('QA T-1: busts elsewhere never remove the whole field; the log is capped', () => {
    for (const seed of [3, 31, 43, 60, 64]) {
      const s2 = { ...withFieldSize(base, 20), tableSize: 2 as const };
      let st = startRun(s2, cfg({ start: 'ftBubble', speed: 'hyper' }), seed);
      for (let i = 0; i < 400 && !st.finish; i++) {
        const plan = dealPlan(st);
        const strat = fakeStrategy(plan.stacks.length, 0.4, 0.2);
        let res = resolveHand(plan, strat);
        if (res.stop) res = resolveHand(plan, strat, 'fold');
        if (res.stop) throw new Error('stopped twice');
        const before = st.seats.reduce((a, x) => a + (x?.chips ?? 0), 0) + st.fieldChips;
        st = finishHand(st, plan, res);
        if (!st.finish) expect(st.seats.reduce((a, x) => a + (x?.chips ?? 0), 0) + st.fieldChips).toBeCloseTo(before, 6);
        expect(st.log.length).toBeLessThanOrEqual(LOG_MAX);
      }
    }
  });
});
