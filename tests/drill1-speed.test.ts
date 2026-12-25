// DRILL-1 Part 2 (B-22 / B-83): the helper pool's size, the hand-buffer rule, and (Part 1 AC 4) the DrillRun queue after a demotion.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultDrillConfig, DrillConfig } from '../src/lib/drill';
import { fgsPoolSize } from '../src/lib/fgsPool';
import { sitePreset } from '../src/lib/tournament';

describe('pool sizing', () => {
  it('max(0, min(3, cores − 2)): 2 on 4 cores, none on 2 cores', () => {
    expect([1, 2, 3, 4, 6, 16, undefined].map((c) => fgsPoolSize(c))).toEqual([0, 0, 1, 2, 3, 3, 0]);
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
