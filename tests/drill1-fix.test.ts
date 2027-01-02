// DRILL-1 fixer round: regression tests for qa/reports/DRILL-1 (R-1..R-4, F-1, P-1, T-4 lib parts). The T-1 / T-2 / T-3
// regressions are tests/drill1-tester-edge.test.ts; P-1's copy is also in tests/drill1-field.test.ts.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { rng } from '../src/lib/cards';
import { defaultDrillConfig, DrillConfig, drillStageSettings, modeLabel } from '../src/lib/drill';
import { fieldSpot } from '../src/lib/drillField';
import { LEVEL_POLICY } from '../src/lib/drillLevel';
import { levelSpotConfig } from '../src/lib/drillPolicy';
import { serialQueue } from '../src/lib/serial';
import { cachedSolve, solveCache } from '../src/lib/solveCache';
import { sitePreset, withEventType } from '../src/lib/tournament';

const gg = sitePreset('gg');
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

describe('QA DRILL-1 R-1: the worker runs solve requests one at a time (serialQueue)', () => {
  it('a task that yields to the event loop is not interleaved with the next one; order is FIFO', async () => {
    const q = serialQueue();
    const log: string[] = [];
    const job = (name: string) => async () => {
      log.push(`start ${name}`);
      for (let i = 0; i < 3; i++) { await tick(); log.push(`${name} ${i}`); } // like icmPoolTable's yieldToEvents
      log.push(`end ${name}`);
      return name;
    };
    const [a, b] = await Promise.all([q(job('a')), q(job('b'))]);
    expect([a, b]).toEqual(['a', 'b']);
    expect(log).toEqual(['start a', 'a 0', 'a 1', 'a 2', 'end a', 'start b', 'b 0', 'b 1', 'b 2', 'end b']);
  });
  it('a failed task rejects its own promise only; the next task still runs', async () => {
    const q = serialQueue();
    const p1 = q(async () => { throw new Error('boom'); });
    const p2 = q(async () => 2);
    await expect(p1).rejects.toThrow('boom');
    await expect(p2).resolves.toBe(2);
  });
});

describe('QA DRILL-1 R-2: a cached sub-game solve never evicts a fuller solve', () => {
  // DRILL-2: cachedSolveFrom is gone; a game already cached is solved in full (solveCache.ts cachedSolve).
  const entry = (fromSeat: number) => ({ res: { evs: true, fromSeat, target: 1, exploitabilityBySeat: [0] }, ms: 1 });
  it('cachedSolve: a full entry serves a sub-game request; a request over a cached game solves from 0', async () => {
    const c = solveCache<ReturnType<typeof entry>>({ main: 4, probation: 4 });
    const from: (number | undefined)[] = [];
    const solve = async (f: number | undefined) => { from.push(f); return entry(f ?? 0).res; };
    c.set('full', entry(0), 'main');
    expect((await cachedSolve(c, 'full', { evs: true, target: 1, fromSeat: 4, tier: 'probation' }, solve)).cached).toBe(true);
    await cachedSolve(c, 'new', { evs: true, target: 1, fromSeat: 4, tier: 'probation' }, solve); // nothing cached: 4
    await cachedSolve(c, 'new', { evs: true, target: 1, fromSeat: 5, tier: 'probation' }, solve); // known game: 0
    expect(from).toEqual([4, 0]);
    expect((await cachedSolve(c, 'new', { evs: true, target: 1, fromSeat: 1, tier: 'probation' }, solve)).cached).toBe(true);
  });
});

describe('QA DRILL-1 P-1: a PKO event never reads "gần chipEV" from Cấp 2', () => {
  it('GG (PKO) Cấp 2 spots are labelled ICM + PKO; Cấp 1 (no bounties) and a freezeout keep ICM (gần chipEV) at mid', () => {
    const rand = rng(5);
    for (let i = 0; i < 20; i++) {
      const c = levelSpotConfig(defaultDrillConfig(gg), 2, gg, rand);
      const sp = fieldSpot(gg, c, drillStageSettings(gg, c), rand);
      const label = modeLabel(sp.game.mode, sp.stage, !!sp.game.bounty);
      expect(label).toBe('ICM + PKO');
      expect(label).not.toContain('gần chipEV');
    }
    for (const ev of [gg, withEventType(gg, 'freezeout')]) {
      const c = levelSpotConfig(defaultDrillConfig(ev), 1, ev, rand);
      const sp = fieldSpot(ev, c, drillStageSettings(ev, c), rand);
      expect(modeLabel(sp.game.mode, sp.stage, !!sp.game.bounty)).toBe('ICM (gần chipEV)');
    }
  });
});

describe('QA DRILL-1 T-4: the level hero ranges the locked stack inputs show', () => {
  it('Cấp 1 8–13, Cấp 2–3 5–15, Cấp 4 3–15', () => {
    expect([1, 2, 3, 4].map((l) => LEVEL_POLICY[l as 1].hero)).toEqual([[8, 13], [5, 15], [5, 15], [3, 15]]);
  });
});

// The run engine with a controllable stub worker: every request waits until the test settles it.
interface Call { req: { nodes: unknown[]; count: number; game: { stacks: number[] } }; resolve: (n: number) => void; reject: (e: Error) => void }
const calls: Call[] = [];
vi.mock('../src/lib/compute', () => ({
  pageCores: () => 4,
  compute: vi.fn((req: Call['req']) => new Promise((res, rej) => {
    calls.push({
      req,
      // `n` reports (the candidates cycled: a field table may have fewer in the hero range): clear hands (odd classes
      // play), like tests/drill1-speed.test.ts.
      resolve: (n: number) => res(Array.from({ length: n }, (_, i) => req.nodes[i % req.nodes.length]).map((node) => {
        const freq = Array.from({ length: 169 }, (_, h) => (h % 2 ? 1 : 0));
        return {
          node, mode: 'icm', bounty: false, labels: [], stacks: req.game.stacks, forced: false, freq,
          evAction: freq.map((f) => (f ? 3 : -3)), evFold: new Array(169).fill(0), diffBb: freq.map((f) => (f ? 3 : -3)), equity: [], pCalled: null,
          band: [], shown: freq, villain: null, villainRange: null, responders: [], chipValue: 1, reach: 1, ms: 1, cached: false,
        };
      })),
      reject: rej,
    });
  })),
}));

describe('hand buffer (DrillRun), QA DRILL-1 R-1 / R-3 / R-4 / F-1', () => {
  afterEach(async () => {
    const run = await import('../src/components/DrillRun');
    run.cancel();
    calls.length = 0;
  });
  const setup = async (level: 1 | 2 | null, nodes: DrillConfig['nodes'] = ['open', 'call']) => {
    const run = await import('../src/components/DrillRun');
    const { store, levelStore } = await import('../src/components/DrillTab');
    levelStore.set({ key: 'test', state: { v: 1, level, auto: true, window: [] }, banner: null });
    const config: DrillConfig = { ...defaultDrillConfig(gg), nodes, source: 'random' };
    return { run, store, levelStore, config };
  };
  /** Waits until `n` worker requests were made (the spot generation awaits lazy chunks first). */
  const requests = async (n: number) => {
    for (let i = 0; i < 400 && calls.length < n; i++) await tick(5);
    await tick(30); // and no more within a few ticks
    return calls.length;
  };

  // R-1's job count: expectedHands (a new job counts its mode's hands before its spot is drawn; the field chunk is
  // awaited first, so counting 1 started a second job at once); its interleaving: the serialQueue tests above.
  it('pure parts: expectedHands, bufferHands, needsPrefetch with a buffer', async () => {
    const { expectedHands, bufferHands, needsPrefetch, DEEP_BUFFER_HANDS } = await import('../src/components/DrillRun');
    const c = defaultDrillConfig(gg);
    expect(expectedHands(c, 1)).toBe(3); // a level: ICM
    expect(expectedHands({ ...c, model: 'chipEV' }, null)).toBe(1);
    expect(expectedHands({ ...c, model: 'icm' }, null)).toBe(3);
    const sat = withEventType(gg, 'satellite');
    const chip: DrillConfig = { ...c, stage: 'early', model: 'chipEV', source: 'random' };
    expect(bufferHands(gg, chip, null)).toBe(3); // chipEV: 1-hand solves
    expect(bufferHands(gg, { ...chip, model: 'icm' }, null)).toBe(DEEP_BUFFER_HANDS); // F-1 / T-1: ICM, fewer hands per field solve
    expect(bufferHands(gg, chip, 2)).toBe(DEEP_BUFFER_HANDS); // levels: ICM field tables
    expect(bufferHands(gg, { ...chip, model: 'icm', source: 'table' }, 2)).toBe(3); // Bàn của tôi: its own table, cached
    expect(bufferHands(sat, chip, null)).toBe(DEEP_BUFFER_HANDS);
    expect(needsPrefetch(2, [3], DEEP_BUFFER_HANDS)).toBe(true); // a second job stays queued in the worker
    expect(needsPrefetch(3, [3], DEEP_BUFFER_HANDS)).toBe(false);
    expect(needsPrefetch(0, [3, 3], DEEP_BUFFER_HANDS)).toBe(false); // still at most 2 jobs
  });
  it('F-1: a satellite run on 4+ cores solves its second job on a second worker', async () => {
    const { dualSolver } = await import('../src/components/DrillRun');
    const sat = withEventType(gg, 'satellite');
    expect([dualSolver(sat, 4), dualSolver(sat, 8), dualSolver(sat, 2), dualSolver(sat, undefined), dualSolver(gg, 8)]).toEqual([true, true, false, false, false]);
    // B-139: tables played out with many callers too; only own random tables from under 6bb, never a level
    const { playedOut } = await import('../src/components/DrillRun');
    expect([dualSolver(gg, 4, true), dualSolver(gg, 2, true)]).toEqual([true, false]);
    expect([playedOut({ minBb: 2, source: 'random' }, null), playedOut({ minBb: 2, source: 'random' }, 2), playedOut({ minBb: 2, source: 'table' }, null), playedOut({ minBb: 6, source: 'random' }, null)]).toEqual([true, false, false, false]);
  });

  // Tự chọn, bubble, ICM, random stacks: the 3-hand buffer (BUFFER_HANDS).
  const custom = async () => {
    const r = await setup(null);
    return { ...r, config: { ...r.config, stage: 'bubble' as const, model: 'icm' as const, stacks: 'random' as const, minBb: 8 } };
  };
  /** Settles every request in flight with `n` hands until no new request comes. */
  const drain = async (n: number) => {
    for (let done = 0; done < calls.length;) {
      calls[done++].resolve(n);
      await requests(done + 1);
    }
  };

  it('the buffer counts a job at the run\'s mean hands per solve (field tables: hero-range hands only)', async () => {
    const { run, config } = await custom();
    run.start(config, gg);
    await requests(1);
    calls[0].resolve(1); // a 1-hand solve: shown, nothing queued
    await requests(3);
    expect(calls.length).toBe(3); // two background jobs of ~1 hand each (FIFO in the worker), not one of 3
  });

  it('R-4: one failed background job is retried; a second failure in a row is kept for Tiếp', async () => {
    const { run, store, config } = await custom();
    run.start(config, gg);
    await requests(1);
    calls[0].resolve(3); // 1 shown, 2 queued; background jobs fill the buffer
    const n = await requests(2);
    expect(n).toBeGreaterThanOrEqual(2);
    calls[n - 1].reject(new Error('worker crashed'));
    expect(await requests(n + 1)).toBe(n + 1); // retried in the background
    calls[n].reject(new Error('worker crashed again'));
    expect(await requests(n + 2)).toBe(n + 1); // latched: no retry loop
    expect(store.get().err).toBeNull(); // queued hands are still shown first
  });

  it('R-3: after a level change the stale queued hands do not count, a job for the new level starts at once', async () => {
    const { run, levelStore, config } = await setup(2, ['call']);
    run.start(config, gg);
    await requests(1);
    await drain(3); // Cấp 2 call hands until the buffer is full and nothing is in flight
    const before = calls.length;
    expect(before).toBeGreaterThan(1);
    levelStore.set({ state: { v: 1, level: 1, auto: true, window: [] } }); // demotion: Cấp 1 drills opens only
    expect(await requests(before + 1)).toBeGreaterThan(before); // the call hands were dropped, Cấp 1 jobs started
  });
});
