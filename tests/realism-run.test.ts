// Realism review (qa/reports/realism-1): the tournament run follows the real rules and leaves every decision to the player.
import { describe, expect, it } from 'vitest';
import { playersLeftRange } from '../src/lib/drill';
import { settle } from '../src/lib/pots';
import { classOf, HAND_CLASSES } from '../src/lib/hands';
import {
  dealPlan, defaultRunConfig, finishHand, HandPlan, HandResult, handText, heroIn, HeroStop, heroTurn, freeDecision, levelHands, nextBigBlind, nextLevelIn, overcallOk, parseRun, playersLeft, prizeOf,
  resolveHand, RunStrategy, RunState, startRun,
} from '../src/lib/tourneyRun';
import { itmNote, sitePreset, withEventType, withFieldSize, withStage } from '../src/lib/tournament';

const base = withEventType(withFieldSize(sitePreset('gg'), 100), 'freezeout');
const card = (t: string) => '23456789TJQKA'.indexOf(t[0]) * 4 + 'cdhs'.indexOf(t[1]);
const cards = (t: string) => t.split(' ').map(card);
const idx = (label: string) => HAND_CLASSES.findIndex((h) => h.label === label);

/** A hand with given stacks (action order), cards and board; BB ante 1. Nobody shoves or calls unless told to. */
function hand(stacks: number[], heroPos: number, hole: string[], board: string): { plan: HandPlan; strat: RunStrategy; shove: (p: number) => void; call: (k: number, j: number) => void } {
  const n = stacks.length;
  const c = hole.map((x) => cards(x) as [number, number]);
  const plan: HandPlan = {
    no: 1, seat: stacks.map((_, i) => i), heroPos, labels: ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'].slice(6 - n), stacks,
    game: { stacks, ante: { type: 'bb', amount: 1 }, mode: 'chipEV' } as HandPlan['game'], cards: c, board: cards(board), cls: c.map(([a, b]) => classOf(a, b)),
    u: stacks.map(() => 0.5), left: 30, settings: base,
  };
  const none = () => new Array(169).fill(0);
  const strat: RunStrategy = {
    push: stacks.map(none), call: stacks.map((_, k) => stacks.map((__, j) => (j > k ? none() : []))), forced: stacks.map(() => stacks.map(() => false)),
  };
  return { plan, strat, shove: (p) => { strat.push[p].fill(1); }, call: (k, j) => { strat.call[k][j].fill(1); } };
}
const sum = (x: readonly number[]) => x.reduce((a, b) => a + b, 0);

describe('main and side pots', () => {
  const at = (stacks: number[], bet: number[], ante: number[], inHand: boolean[], scores: number[], anteType: 'bb' | 'classic' = 'bb') =>
    settle({ stacks, bet, ante, anteType, inHand, score: (p) => scores[p] });

  it('three all-ins of different size: each pot goes to the best hand that paid for it', () => {
    const r = at([5, 10, 20], [5, 10, 20], [0, 0, 0], [true, true, true], [3, 2, 1]);
    expect(r.pots.map((p) => [p.amount, p.winners])).toEqual([[15, [0]], [10, [1]]]);
    expect(r.final).toEqual([15, 10, 10]); // the last 10 of the big stack were never called
  });
  it('splits a side pot apart from the main pot', () => {
    const r = at([4, 10, 10, 1], [4, 10, 10, 1], [0, 0, 0, 0], [true, true, true, false], [9, 5, 5]);
    expect(r.final).toEqual([13, 6, 6, 0]);
  });
  it('a big blind ante is dead money; a short classic ante only matches what was posted', () => {
    expect(at([10, 10, 10], [10, 10, 1], [0, 0, 1], [true, true, false], [1, 2, 0]).final).toEqual([0, 22, 8]);
    // Seat 0 is all-in on 0.1 of a 0.25 ante: he wins 0.3, not 0.6.
    const r = at([0.1, 5, 5], [0, 1, 1], [0.1, 0.25, 0.25], [true, true, true], [9, 5, 4], 'classic');
    expect(r.final[0]).toBeCloseTo(0.3, 9);
    expect(sum(r.final)).toBeCloseTo(10.1, 9);
  });
  it('conserves chips and never pays more than the opponents put in, in random hands', () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 500; i++) {
      const n = 2 + Math.floor(rnd() * 8);
      const stacks = Array.from({ length: n }, () => 1 + rnd() * 30);
      const anteType = rnd() < 0.5 ? 'classic' as const : 'bb' as const;
      const ante = stacks.map((s, p) => (anteType === 'classic' ? Math.min(s, 0.2) : p === n - 1 ? 0.5 : 0));
      const bet = stacks.map((s, p) => (rnd() < 0.6 ? s - ante[p] : rnd() * Math.min(1, s - ante[p])));
      const inHand = stacks.map((s, p) => bet[p] >= s - ante[p] - 1e-9);
      if (!inHand.some(Boolean)) continue;
      const sc = stacks.map(() => Math.floor(rnd() * 5));
      const r = settle({ stacks, ante, anteType, bet, inHand, score: (p) => sc[p] });
      expect(sum(r.final)).toBeCloseTo(sum(stacks), 6);
      r.final.forEach((x, p) => expect(x).toBeLessThanOrEqual(stacks[p] + stacks.reduce((a, s, q) => a + (q === p ? 0 : Math.min(s, stacks[p])), 0) + 0.51));
    }
  });
});

describe('tournament run hands', () => {
  it('P-1: a blind all-in on his post still plays for the main pot when a shove is called', () => {
    // BTN 10bb shoves 76s, SB 12bb calls AKo, the hero's BB has 1.5bb (all in the blind and ante) and holds aces.
    const h = hand([10, 12, 1.5], 2, ['7s 6s', 'Ah Kd', 'Ac As'], 'Ad 9c 5h 2s Jd');
    h.shove(0); h.call(0, 1);
    const r = resolveHand(h.plan, h.strat) as HandResult;
    expect(r.stop).toBeUndefined();
    expect(r.inHand).toEqual([0, 1, 2]);
    expect(r.final[2]).toBeCloseTo(3.5, 9); // 1 from each + the ante
    expect(sum(r.final)).toBeCloseTo(23.5, 9);
    expect(r.final[1]).toBeCloseTo(20, 9);
    expect(handText(h.plan, r, [])).toContain('pot chính');
  });
  it('a small blind all-in on his post is in the hand when everyone folds to the big blind', () => {
    const h = hand([10, 0.4, 12], 0, ['7s 2h', 'Ah Ad', 'Kc 3s'], 'Qd 9c 5h 2s Jd');
    const r = resolveHand(h.plan, h.strat, 'fold') as HandResult;
    expect(r.inHand).toEqual([1, 2]);
    expect(r.final[1]).toBeCloseTo(1.8, 9); // 0.4 + 0.4 + the ante
  });
  it('a shove below the big blind costs a full one; the BB may still raise a caller', () => {
    // BTN shoves 0.6bb: the SB must complete to 1bb, the BB is in for free.
    const h = hand([0.6, 10, 12], 1, ['7s 6s', 'Ah Kd', 'Qc Js'], 'Ad 9c 5h 2s Jd');
    h.shove(0);
    const s = resolveHand(h.plan, h.strat) as HeroStop;
    expect(s.toCall).toBeCloseTo(0.5, 9);
    const t = heroTurn(h.plan, s, undefined, true);
    expect(!t.fold && t.free).toMatch(/BB chắc chắn/);
    const r = resolveHand(h.plan, h.strat, 'play') as HandResult;
    expect(r.inHand).toEqual([0, 1, 2]);
    expect(sum(r.final)).toBeCloseTo(22.6, 9);
    h.plan.heroPos = 2;
    h.plan.cls[1] = idx('KQo'); // he would go over the shove with AKo
    h.call(0, 1);
    const b = resolveHand(h.plan, h.strat) as HeroStop;
    expect([b.stop.hero, b.toCall, b.canOver]).toEqual([2, 0, true]);
    h.strat.call[0][1].fill(0); // nobody to raise: no decision
    expect(resolveHand(h.plan, h.strat).stop).toBeUndefined();
  });
  it('first in with a blind all-in on his post: he is reported and the turn is not scored', () => {
    const h = hand([10, 0.4, 12], 0, ['7s 2h', 'Ah Ad', 'Kc 3s'], 'Qd 9c 5h 2s Jd');
    const s = resolveHand(h.plan, h.strat) as HeroStop;
    expect(s.others).toEqual([1]);
    const t = heroTurn(h.plan, s, undefined, true);
    expect(!t.fold && t.free).toMatch(/all-in/);
  });
  it('the SB whose blind covers an all-in BB plays the showdown for free; so does a BB against an all-in SB', () => {
    const h = hand([10, 8, 0.4], 1, ['7s 2h', 'Ah Ad', 'Kc 3s'], 'Qd 9c 5h 2s Jd');
    const r = resolveHand(h.plan, h.strat) as HandResult;
    expect(r.stop).toBeUndefined();
    expect(r.final).toEqual([10, 8.4, 0]);
    expect(heroIn(h.plan, r)).toBe(true);
    const b = hand([10, 0.4, 12], 2, ['7s 2h', 'Ah Ad', 'Kc 3s'], 'Qd 9c 5h 2s Jd');
    expect(heroIn(b.plan, resolveHand(b.plan, b.strat) as HandResult)).toBe(true);
    const w = hand([10, 8, 12], 2, ['7s 2h', 'Ah Ad', 'Kc 3s'], 'Qd 9c 5h 2s Jd');
    expect(heroIn(w.plan, resolveHand(w.plan, w.strat) as HandResult)).toBe(false);
  });
  it('P-3: the hero is asked behind a shove and a call, with the callers, pot and price of the real hand', () => {
    const h = hand([10, 14, 25], 2, ['7s 6s', 'Qh Td', 'Kc Kd'], '2d 9c 5h 2s Jd');
    h.shove(0); h.call(0, 1);
    const s = resolveHand(h.plan, h.strat) as HeroStop;
    expect(s.stop).toEqual({ action: 'call', hero: 2, opener: 0 });
    expect(s.others).toEqual([1]);
    expect(s.pot).toBeCloseTo(22, 9); // 10 + 10 + blind 1 + ante 1
    expect(s.toCall).toBeCloseTo(9, 9);
    const t = heroTurn(h.plan, s, undefined, true);
    expect(t.fold).toBeUndefined();
    expect(!t.fold && t.free).toMatch(/chưa có range/);
    expect((resolveHand(h.plan, h.strat, 'play') as HandResult).final[2]).toBeCloseTo(25 - 11 + 31, 9);
  });
  it('all-in over the top: the caller with chips behind answers; his call stays in the pot when he folds', () => {
    const h = hand([10, 40, 35], 2, ['7s 6s', '9h 8d', 'Kc Kd'], '2d 9c 5h 2s Jd');
    h.shove(0); h.call(0, 1);
    expect((resolveHand(h.plan, h.strat) as HeroStop).canOver).toBe(true);
    const r = resolveHand(h.plan, h.strat, 'over') as HandResult;
    expect(r.acts).toEqual(['shove', 'callFold', 'over']);
    expect(r.final).toEqual([0, 30, 55]);
    const short = hand([10, 9, 25], 2, ['7s 6s', '9h 8d', 'Kc Kd'], '2d 9c 5h 2s Jd');
    short.shove(0); short.call(0, 1);
    expect((resolveHand(short.plan, short.strat) as HeroStop).canOver).toBe(false); // nobody left to answer
  });
  it('the summary keeps the calls the solution cannot score, with their price (realism-2 R-3)', () => {
    const h = hand([10, 14, 25], 2, ['7s 6s', 'Qh Td', '6c 3c'], '2d 9c 5h 2s Jd');
    h.shove(0); h.call(0, 1);
    const s = resolveHand(h.plan, h.strat) as HeroStop;
    const free = freeDecision(h.plan, s, 'play');
    expect(free).toMatchObject({ pos: h.plan.labels[2], hand: '63s', action: 'call' });
    expect(free.need).toBeCloseTo(9 / 31, 9);
    const run = startRun(base, { ...defaultRunConfig(base), start: 'finalTable' }, 5);
    const plan = dealPlan(run);
    const none = plan.stacks.map(() => new Array(169).fill(0));
    const strat: RunStrategy = { push: none, call: plan.stacks.map(() => none), forced: plan.stacks.map(() => plan.stacks.map(() => false)) };
    const next = finishHand(run, plan, resolveHand(plan, strat, 'fold') as HandResult, { free });
    expect(next).toMatchObject({ free: 1, freeHands: [free] });
    expect(parseRun(JSON.parse(JSON.stringify(next)))?.freeHands).toEqual([free]);
    expect(parseRun(JSON.parse(JSON.stringify({ ...next, freeHands: [{ no: 1 }] })))).toBeNull();
  });
  it('the log names a caller\'s second call (realism-2 R-8), entering the money and the final table (R-4)', () => {
    const h = hand([10, 40, 35], 2, ['7s 6s', '9h 8d', 'Kc Kd'], '2d 9c 5h 2s Jd');
    h.shove(0); h.call(0, 1); h.strat.call[0][1].fill(1);
    const acts = resolveHand(h.plan, h.strat, 'over') as HandResult;
    expect(handText(h.plan, { ...acts, line: [...acts.line!.slice(0, 3), { seat: 1, act: 'call', add: 24 }], inHand: [0, 1, 2] }, [])).toMatch(/all-in lại 35bb → \S+ call thêm/);
    const run = startRun(base, { ...defaultRunConfig(base), start: 'finalTable' }, 5);
    const start = { ...run, fieldCount: 1, fieldChips: 10 }; // one player more than the table seats
    const plan = { ...dealPlan(structuredClone(start)), left: run.settings.tableSize + 1 };
    const flat = { shover: null, caller: null, acts: plan.stacks.map(() => null), inHand: [0], pots: [], final: plan.stacks.map((x, p) => (p && plan.heroPos !== p && p === (plan.heroPos === 1 ? 2 : 1) ? 0 : x)), winner: null, tie: false } as HandResult;
    expect(finishHand(start, plan, flat).log.filter((x) => x.mark).map((x) => x.text)).toContainEqual(expect.stringMatching(/^Bàn cuối: còn \d người$/));
  });
  it('villains overcall with premiums they would call one shove with, or at a cheap price', () => {
    expect(overcallOk(idx('KK'), 1, 0.9, 0.4)).toBe(true);
    expect(overcallOk(idx('KK'), 0, 0.9, 0.4)).toBe(false); // e.g. a satellite bubble
    expect(overcallOk(idx('A9s'), 1, 0.1, 0.4)).toBe(false);
    expect(overcallOk(idx('A9s'), 1, 0.1, 0.1)).toBe(true);
  });
  it('P-2: every turn is the hero\'s; clear folds go by themselves only when he switched that on', () => {
    expect(defaultRunConfig(base).autoFold).toBe(false);
    const deep = hand([25, 25, 25, 25], 0, ['Kc Qd', '7s 6s', '9h 8d', 'Tc Td'], '2d 9c 5h 2s Jd');
    const s = resolveHand(deep.plan, deep.strat) as HeroStop;
    expect(s.stop.action).toBe('open');
    const t = heroTurn(deep.plan, s, undefined, false);
    expect(t.fold).toBeUndefined();
  });
});

describe('blinds shorter than a big blind (verify-run R-1, R-2)', () => {
  it('a short big blind does not lower the price: a call still costs a full big blind, the rest is a side pot', () => {
    const h = hand([0.7, 10, 10, 0.4], 1, ['7s 6s', 'Ah Qd', '8c 3d', 'Kc Kd'], '2d 9c 5h 2s Jd');
    h.shove(0);
    const s = resolveHand(h.plan, h.strat) as HeroStop;
    expect(s.toCall).toBeCloseTo(1, 9);
  });
  it('the SB against a BB all-in on his post calls the difference; it is scored and logged as a call', () => {
    const h = hand([10, 10, 0.8], 1, ['7s 6s', 'Ah Qd', 'Kc Kd'], '2d 9c 5h 2s Jd');
    const s = resolveHand(h.plan, h.strat) as HeroStop;
    expect(s.toCall).toBeCloseTo(0.3, 9);
    expect(s.potAll).toBeCloseTo(1.3, 9);
    const r = resolveHand(h.plan, h.strat, 'play') as HandResult;
    expect(r.final[1]).toBeCloseTo(9.2, 9);
  });
});

describe('blind schedule (P-5)', () => {
  it('follows 1.000/2.000, 1.250/2.500, 1.500/3.000, 2.000/4.000 … and never rises by more than a third', () => {
    const seen = [1];
    for (let i = 0; i < 25; i++) seen.push(nextBigBlind(seen[i]));
    expect(seen.slice(0, 11)).toEqual([1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]);
    for (let i = 1; i < seen.length; i++) {
      expect(seen[i] / seen[i - 1]).toBeGreaterThanOrEqual(1.19);
      expect(seen[i] / seen[i - 1]).toBeLessThanOrEqual(1.334);
    }
    expect(nextBigBlind(1.5625)).toBe(2); // a stored run of the old ×1.25 model joins the schedule
  });
  it('levels get shorter, not steeper, when stacks grow; a stored run without the new fields still counts down', () => {
    expect(levelHands(20, 10, 10)).toBe(20);
    expect(levelHands(20, 20, 10)).toBe(10);
    expect(levelHands(6, 100, 10)).toBe(3);
    const st = startRun(base, defaultRunConfig(base), 3);
    expect(nextLevelIn({ ...st, levelLen: 12 })).toBe(12);
    const { levelAt: _a, levelLen: _l, free: _f, ...old } = st;
    expect(parseRun(JSON.parse(JSON.stringify(old)))).not.toBeNull();
    expect(nextLevelIn({ ...(old as RunState), no: 5, config: { ...st.config, speed: 'hyper' } })).toBe(1);
    expect(nextLevelIn({ ...(old as RunState), no: 6, config: { ...st.config, speed: 'hyper' } })).toBe(0);
  });
});

describe('stages (P-6)', () => {
  it('an ITM drill is in the money at every field size, and the settings say when their preset is not', () => {
    for (const f of [8, 18, 45, 100, 1000]) {
      const s = withStage(withFieldSize(sitePreset('gg'), f), 'itm');
      const [lo, hi] = playersLeftRange(s, 'itm');
      expect(lo).toBeGreaterThanOrEqual(2);
      expect(hi).toBeLessThanOrEqual(s.payouts.length);
      expect(itmNote(s) === null).toBe(s.playersLeft <= s.payouts.length);
    }
  });
});

describe('two busts in one hand (TDA rule 22)', () => {
  it('the bigger stack after the antes finishes higher', () => {
    const st = startRun(base, { ...defaultRunConfig(base), start: 'finalTable' }, 5);
    const plan = dealPlan(st);
    const n = plan.stacks.length;
    // BB 5bb posts 1bb of ante (4 live); UTG has 4.5 and finishes higher.
    plan.stacks = plan.stacks.map((x, p) => (p === n - 1 ? 5 : p === 0 ? 4.5 : x));
    plan.heroPos = 0;
    const final = plan.stacks.map((x, p) => (p === 0 || p === n - 1 ? 0 : p === 1 ? x + 9.5 : x));
    const next = finishHand(st, plan, { shover: 1, caller: 0, acts: plan.stacks.map(() => null), inHand: [0, 1, n - 1], pots: [], final, winner: 1, tie: false });
    expect(next.finish!.place).toBe(plan.left - 1);
  });
});

describe('out in the same hand as players at other tables (B-123)', () => {
  const s = withEventType(withFieldSize(sitePreset('gg'), 1000), 'freezeout');
  /** The hero loses all his chips in the first hand of a run. */
  const out = (start: 'bubble' | 'mid', seed: number) => {
    const st = startRun(s, { ...defaultRunConfig(s), start }, seed);
    if (start === 'bubble') st.fieldCount -= playersLeft(st) - s.payouts.length - 1; // one more to go
    const plan = dealPlan(st), final = plan.stacks.slice(), to = (plan.heroPos + 1) % final.length;
    final[to] += final[plan.heroPos];
    final[plan.heroPos] = 0;
    const end = finishHand(st, plan, { final } as unknown as Parameters<typeof finishHand>[2], { table: { decisions: [], frees: [], text: '', involved: true } }), f = end.finish!;
    expect(end.log[end.log.length - 1].text).toContain(`(hạng ${f.place})`); // realism 10, N-5: one place in the result and in the story
    return { st, f };
  };
  it('equal stacks of his own table out with him share place and prizes, the field or not (B-138)', () => {
    for (const start of ['bubble', 'finalTable'] as const) for (let seed = 1; seed <= 12; seed++) {
      const st = startRun(s, { ...defaultRunConfig(s), start }, seed), plan = dealPlan(st), h = plan.heroPos, n = plan.stacks.length, seats = Array.from({ length: n }, (_, p) => p);
      const mate = seats.find((p) => p !== h && p < n - 2 && h < n - 2), to = seats.find((p) => p !== h && p !== mate)!;
      if (mate === undefined) continue;
      plan.stacks[mate] = plan.stacks[h];
      const final = plan.stacks.slice(); final[to] += 2 * plan.stacks[h]; final[h] = final[mate] = 0;
      const end = finishHand(st, plan, { final } as unknown as Parameters<typeof finishHand>[2], { table: { decisions: [], frees: [], text: '', involved: true } }), f = end.finish!;
      expect(f.tiedHere).toBe(1);
      const mean = Array.from({ length: f.tied! + 1 }, (_, i) => prizeOf(st, f.place + i)).reduce((x, y) => x + y, 0) / (f.tied! + 1);
      expect(f.prize).toBeCloseTo(mean, 9);
      expect(end.log[end.log.length - 1].text.split(`(đồng hạng ${f.place})`)).toHaveLength(3);
    }
  });
  it('on the bubble they tie and share the prizes; earlier somebody was out first', () => {
    let tied = 0, paid = 0;
    const places = new Set<number>();
    for (let seed = 1; seed <= 60; seed++) {
      const { st, f } = out('bubble', seed), left = playersLeft(st);
      expect(left).toBe(s.payouts.length + 1);
      if (f.tied) { tied++; expect(f.place).toBe(left - f.tied); const all = Array.from({ length: f.tied + 1 }, (_, i) => prizeOf(st, left - i)); expect(f.prize).toBeCloseTo(all.reduce((a, x) => a + x, 0) / all.length, 9); paid += +(f.prize > 0); }
      else { expect(f.place).toBe(left); expect(f.prize).toBe(0); }
      const mid = out('mid', seed);
      expect(mid.f.tied).toBeUndefined();
      places.add(playersLeft(mid.st) - mid.f.place);
    }
    expect(tied).toBeGreaterThan(5);
    expect(paid).toBeGreaterThan(0);
    expect(places.size).toBeGreaterThan(2);
  });
});
