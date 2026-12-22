// DRILL-1 Part 2 (B-22 / B-83): the ICM payoff table split over the pool gives the identical solve, the pool's order /
// schedule, the hand-buffer rule, and (Part 1 AC 4) the DrillRun queue after a demotion.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { rng } from '../src/lib/cards';
import { defaultDrillConfig, DrillConfig, drillStageSettings } from '../src/lib/drill';
import { fieldSpot } from '../src/lib/drillField';
import { icm, icmPartEquity, icmSortedEquity } from '../src/lib/icm';
import { icmPoolSize, POOL_MIN_STATES } from '../src/lib/icmPool';
import {
  icmBudget, icmOutcomes, icmWorkStates, listScheduleMakespan, payoffs, poolOrder, solveMultiPushFold, stackKey,
} from '../src/lib/pushfoldMulti';
import { STUDY_SOLVE } from '../src/lib/study';
import { sitePreset, withFieldSize } from '../src/lib/tournament';
import { m } from './helpers';

const pko = withFieldSize(sitePreset('gg'), 200); // 8-max PKO, smaller field to keep the solve short

describe('ICM payoff table in 3 parts = inline solve', () => {
  it('bubble 8-max ICM PKO (field stacks, seed 1): strategies, EVs and icmApprox deep-equal', () => {
    const c: DrillConfig = { ...defaultDrillConfig(pko), stage: 'bubble', model: 'icm', pko: true, minBb: 5, maxBb: 20 };
    const sp = fieldSpot(pko, c, drillStageSettings(pko, c), rng(1));
    const g = sp.game;
    expect(g.mode).toBe('icm');
    expect(g.bounty).toBeDefined();
    const lists = icmOutcomes(g);
    const budget = icmBudget(g);
    // Any order / any split of the lists (the pool pulls them from one queue in poolOrder): three interleaved parts.
    const ordered = poolOrder(g, lists, budget);
    expect([...ordered].sort()).toEqual([...lists].sort());
    const parts = [0, 1, 2].map((p) => ordered.filter((_, i) => i % 3 === p));
    const table = new Map<string, number[]>();
    let approx = false;
    for (const part of parts) {
      for (const f of part) {
        const r = icmSortedEquity(f, g.payouts!, g.field, budget);
        approx ||= r.approx;
        table.set(stackKey(f), r.eq);
      }
    }
    // The table covers every evaluation of the payoffs (no key added) and the starting stacks (chip value).
    const cache = new Map(table);
    payoffs(g, { cache, approx: false, budget });
    expect(cache.size).toBe(table.size);
    expect(table.has(stackKey([...g.stacks].sort((x, y) => x - y)))).toBe(true);
    const inline = solveMultiPushFold(m, g, STUDY_SOLVE);
    const split = solveMultiPushFold(m, g, { ...STUDY_SOLVE, icm: { table, approx } });
    expect(split).toEqual(inline);
  }, 60000);
  it('icmPartEquity (a helper\'s request) = icmSortedEquity per list', () => {
    const g = { payouts: [0.5, 0.3, 0.2], field: { count: 3, stack: 10 } };
    const lists = [[0, 5, 10], [2, 4, 30]];
    const r = icmPartEquity({ payouts: g.payouts, field: g.field, budget: undefined, lists });
    expect(r.eqs).toEqual(lists.map((f) => icmSortedEquity(f, g.payouts, g.field, undefined).eq));
  });
});

describe('icm DP layers reused between evaluations (B-22)', () => {
  it('a small evaluation after a big one equals the same evaluation on fresh layers', () => {
    const payouts = Array.from({ length: 50 }, (_, i) => 2 * (50 - i) / (50 * 51));
    const small = (): number[] => icm([3, 7, 12], payouts, [{ count: 20, stack: 10 }, { count: 30, stack: 25 }]).equity;
    const first = small();
    icm([5, 9, 14, 20, 26, 31, 40, 2], payouts, [{ count: 40, stack: 15 }, { count: 60, stack: 30 }, { count: 30, stack: 60 }]);
    expect(small()).toEqual(first);
  });
});

describe('poolOrder / listScheduleMakespan', () => {
  it('poolOrder: every list once, estimated cost descending (more players alive first at a 9-max bubble)', () => {
    const big = sitePreset('gg');
    const c: DrillConfig = { ...defaultDrillConfig(big), stage: 'bubble', model: 'icm', minBb: 5, maxBb: 20 };
    const g = fieldSpot(big, c, drillStageSettings(big, c), rng(2)).game;
    const lists = icmOutcomes(g);
    const ordered = poolOrder(g, lists);
    expect(ordered.length).toBe(lists.length);
    expect(new Set(ordered.map(stackKey))).toEqual(new Set(lists.map(stackKey)));
    const alive = ordered.map((f) => f.filter((x) => x > 0).length);
    for (let i = 1; i < alive.length; i++) expect(alive[i]).toBeLessThanOrEqual(alive[i - 1]);
  });
  it('listScheduleMakespan: each job to the worker free first', () => {
    expect(listScheduleMakespan([5, 4, 3, 3, 3], 3)).toBe(7); // 5 | 4+3 | 3+3
    expect(listScheduleMakespan([1, 2, 3], 1)).toBe(6);
    expect(listScheduleMakespan([], 3)).toBe(0);
    expect(listScheduleMakespan([2, 2], 0)).toBe(4); // at least one worker
  });
});

describe('pool sizing', () => {
  it('max(0, min(3, cores − 2)): 2 on 4 cores, none on 2 cores', () => {
    expect([1, 2, 3, 4, 6, 16, undefined].map((c) => icmPoolSize(c))).toEqual([0, 0, 1, 2, 3, 3, 0]);
  });
  it('a 1,000-runner 8-max ICM bubble is above POOL_MIN_STATES; a final table is below', () => {
    const big = sitePreset('gg');
    const c: DrillConfig = { ...defaultDrillConfig(big), stage: 'bubble', model: 'icm', minBb: 5, maxBb: 20 };
    const sp = fieldSpot(big, c, drillStageSettings(big, c), rng(2));
    expect(icmWorkStates(sp.game)).toBeGreaterThanOrEqual(POOL_MIN_STATES);
    const ft: DrillConfig = { ...c, stage: 'finalTable' };
    const sf = fieldSpot(big, ft, drillStageSettings(big, ft), rng(2));
    expect(icmWorkStates(sf.game)).toBeLessThan(POOL_MIN_STATES);
  });
});

// The run engine with a stub worker: reports with clear hands for every requested candidate.
vi.mock('../src/lib/compute', () => ({
  pageCores: () => 4,
  compute: vi.fn(async (req: { kind: string; nodes: { action: 'open' | 'call'; hero: number; opener: number }[]; count: number; game: { stacks: number[] } }) => {
    const N = 169;
    return req.nodes.slice(0, req.count).map((node) => {
      const freq = Array.from({ length: N }, (_, h) => (h % 2 ? 1 : 0));
      return {
        node, mode: 'chipEV', bounty: false, labels: [], stacks: req.game.stacks, forced: false, freq,
        evAction: freq.map((f) => (f ? 3 : -3)), evFold: new Array(N).fill(0), diffBb: freq.map((f) => (f ? 3 : -3)), equity: [], pCalled: null,
        band: [], shown: freq, villain: null, villainRange: null, responders: [], chipValue: 1, reach: 1, ms: 1, cached: false,
      };
    });
  }),
}));

describe('hand buffer (DrillRun)', () => {
  afterEach(() => vi.clearAllMocks());
  it('needsPrefetch: queued + expected in flight < 3, at most 2 jobs', async () => {
    const { needsPrefetch, BUFFER_HANDS } = await import('../src/components/DrillRun');
    expect(BUFFER_HANDS).toBe(3);
    expect(needsPrefetch(0, [])).toBe(true);
    expect(needsPrefetch(2, [])).toBe(true);
    expect(needsPrefetch(3, [])).toBe(false);
    expect(needsPrefetch(2, [1])).toBe(false);
    expect(needsPrefetch(1, [1])).toBe(true); // a job of unknown mode counts 1
    expect(needsPrefetch(0, [3])).toBe(false);
    expect(needsPrefetch(0, [1, 1])).toBe(false); // FIFO of at most 2 jobs
    expect(needsPrefetch(1, [])).toBe(true); // B-83: a 1-hand satellite spot starts the next solve at once
  });
  it('AC 4: after a demotion from Cấp 2 to Cấp 1 with queued call spots, the next hand is a Cấp 1 open spot', async () => {
    const run = await import('../src/components/DrillRun');
    const { store, levelStore } = await import('../src/components/DrillTab');
    const settings = sitePreset('gg');
    levelStore.set({ key: 'test', state: { v: 1, level: 2, auto: true, window: [] }, banner: null });
    const config: DrillConfig = { ...defaultDrillConfig(settings), nodes: ['call'], source: 'random' };
    const shown = () => new Promise<void>((resolve) => {
      const t = setInterval(() => { if (store.get().cur && !store.get().loading) { clearInterval(t); resolve(); } }, 5);
    });
    run.start(config, settings);
    await shown();
    expect(store.get().cur!.r.node.action).toBe('call');
    expect(store.get().cur!.spot.stage).toBe('bubble');
    // ICM spots give 3 hands per solve: 2 call hands are still queued. Demote to Cấp 1.
    levelStore.set({ state: { v: 1, level: 1, auto: true, window: [] } });
    const before = store.get().cur;
    run.next();
    await new Promise<void>((resolve) => {
      const t = setInterval(() => { const s = store.get(); if (s.cur && s.cur !== before && !s.loading) { clearInterval(t); resolve(); } }, 5);
    });
    const cur = store.get().cur!;
    expect(cur.r.node.action).toBe('open');
    expect(cur.spot.stage).toBe('mid');
    expect([cur.r.stacks.length - 3, cur.r.stacks.length - 2]).toContain(cur.r.node.hero);
    run.cancel();
  }, 30000);
});
