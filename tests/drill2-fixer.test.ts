// QA DRILL-2 fixer: regression tests for R-1 (sticky cancel in fgsTable), R-2 (a queued request's cancel is answered at
// once, so the grace timer never kills a worker busy with another request), R-3 (an unpostable result becomes an error
// reply) and F-1 (an urgent request is served from a covering sub-game entry). T-1 / T-2: tests/drill2-tester.test.ts.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { rng } from '../src/lib/cards';
import { defaultDrillConfig, drillStageSettings } from '../src/lib/drill';
import { fieldSpot } from '../src/lib/drillField';
import { cancellableQueue, Reply, safePost } from '../src/lib/serial';
import { cachedSolve, solveCache, Tier } from '../src/lib/solveCache';
import { sitePreset } from '../src/lib/tournament';
import { CANCEL_GRACE_MS, createWorkerClient } from '../src/lib/workerClient';

describe('R-1: fgsTable stops every loop after a cancel seen once', () => {
  it('isCancelled true for one check only (then false again): no game posted after the rejection, no helper terminated', async () => {
    const { m } = await import('./helpers');
    const g = { stacks: [3, 8, 14, 6, 20, 9], ante: { type: 'bb' as const, amount: 1 }, mode: 'icm' as const, payouts: [0.4, 0.25, 0.15, 0.1, 0.06, 0.04], field: [], fgs: 1 };
    const posts: { solve: number; t: number }[] = [];
    let terminated = 0;
    class FakeHelper {
      onmessage: ((e: MessageEvent) => void) | null = null;
      onerror: ((e: ErrorEvent) => void) | null = null;
      onmessageerror: (() => void) | null = null;
      setup = -1;
      dead = false;
      postMessage(msg: { id: number; solve: number; base?: unknown; game?: unknown }) {
        if (msg.base) this.setup = msg.solve;
        if (msg.game) posts.push({ solve: msg.solve, t: performance.now() });
        const reply = msg.game && this.setup !== msg.solve
          ? { id: msg.id, error: 'FGS helper: thiếu dữ liệu của lời giải' }
          : { id: msg.id, result: msg.game ? new Float64Array(6) : null };
        setTimeout(() => { if (!this.dead) this.onmessage?.({ data: reply } as MessageEvent); }, 3);
      }
      terminate() { this.dead = true; terminated++; }
    }
    const G = globalThis as unknown as { Worker?: unknown };
    const prev = G.Worker;
    G.Worker = FakeHelper;
    try {
      vi.resetModules();
      const { fgsTable } = await import('../src/lib/fgsPool');
      let checks = 0;
      const a = fgsTable(m, g, { cores: 8, isCancelled: () => ++checks === 12 }); // seen by one loop only, never again
      await expect(a).rejects.toMatchObject({ name: 'CancelledError' });
      const tCancel = performance.now();
      await new Promise((r) => setTimeout(r, 40)); // the other loops' replies arrive meanwhile
      expect(posts.filter((p) => p.t > tCancel).length).toBe(0);
      expect(await fgsTable(m, g, { cores: 8 })).not.toBeNull();
      expect(terminated).toBe(0);
    } finally {
      G.Worker = prev;
    }
  }, 120_000);
});

describe('B-68: a cancel while the helpers still work on the games of a cancelled solve', () => {
  it('is seen before the helpers have answered the setup', async () => {
    const { m } = await import('./helpers');
    const g = { stacks: [3, 8, 14, 6, 20, 9], ante: { type: 'bb' as const, amount: 1 }, mode: 'icm' as const, payouts: [0.4, 0.25, 0.15, 0.1, 0.06, 0.04], field: [], fgs: 1 };
    class BusyHelper { onmessage = null; onerror = null; onmessageerror = null; postMessage() {} terminate() {} }
    const G = globalThis as unknown as { Worker?: unknown };
    const prev = G.Worker;
    G.Worker = BusyHelper;
    try {
      vi.resetModules();
      const { fgsTable } = await import('../src/lib/fgsPool');
      let cancelled = false;
      setTimeout(() => { cancelled = true; }, 20);
      await expect(fgsTable(m, g, { cores: 8, isCancelled: () => cancelled })).rejects.toMatchObject({ name: 'CancelledError' });
    } finally {
      G.Worker = prev;
    }
  }, 5000);
});

describe('R-2: cancel of a queued request behind a long, non-cancelled one', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('is acknowledged at once, never run, and the grace timer does not restart the busy worker', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); // MessageChannel (yieldToEvents) stays real
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const runs: number[] = [];
    let spawns = 0;
    const client = createWorkerClient<{ kind: string }, number>(() => {
      spawns++;
      const w = {
        onmessage: null as ((e: MessageEvent) => void) | null,
        onerror: null, onmessageerror: null,
        terminate() {},
        postMessage(m: { kind: string; id: number; target?: number }) {
          if (m.kind === 'cancel') q.cancel(m.target!);
          else void q.submit(m);
        },
      };
      const q = cancellableQueue<{ id: number; kind: string }>(async (m) => {
        runs.push(m.id);
        if (m.kind === 'slow') await gate;
        return m.id * 10;
      }, (r: Reply) => queueMicrotask(() => w.onmessage?.({ data: r } as MessageEvent)));
      return w as unknown as Worker;
    });
    const slow = client.request({ kind: 'slow' }, { coop: true });
    const ctl = new AbortController();
    const queued = client.request({ kind: 'fast' }, { coop: true, signal: ctl.signal });
    await new Promise((r) => setImmediate(r));
    ctl.abort(new Error('huỷ'));
    await expect(queued).rejects.toThrow('huỷ');
    await Promise.resolve();
    vi.advanceTimersByTime(CANCEL_GRACE_MS * 2);
    expect(spawns).toBe(1);
    release();
    await expect(slow).resolves.toBe(10);
    expect(runs).toEqual([1]);
    expect(spawns).toBe(1);
  });
});

describe('R-3: a reply that cannot be posted becomes an error reply', () => {
  const failing = (posts: Reply[]) => (r: Reply) => {
    if (r.result !== undefined) throw new Error('DataCloneError');
    if (!r.started) posts.push(r);
  };
  it('safePost', () => {
    const posts: Reply[] = [];
    safePost(failing(posts), { id: 4, result: () => 1 });
    expect(posts).toEqual([{ id: 4, error: 'DataCloneError' }]);
  });
  it('cancellableQueue', async () => {
    const posts: Reply[] = [];
    await cancellableQueue<{ id: number }>(async () => 1, failing(posts)).submit({ id: 7 });
    expect(posts).toEqual([{ id: 7, error: 'DataCloneError' }]);
  });
});

describe('F-1: a covering sub-game entry serves an urgent request', () => {
  type Res = { evs: boolean; fromSeat: number; target: number; exploitabilityBySeat: number[] };
  const setup = () => {
    const c = solveCache<{ res: Res; ms: number }>({ main: 24, probation: 16 });
    const calls: (number | undefined)[] = [];
    const run = (fromSeat: number, urgent?: boolean, tier: Tier = 'probation') =>
      cachedSolve(c, 'g', { evs: true, target: 1, fromSeat, tier, urgent }, async (f) => {
        calls.push(f);
        return { evs: true, fromSeat: f ?? 0, target: 1, exploitabilityBySeat: [0] };
      });
    return { calls, run };
  };

  it('urgent, same or later opener: no solve; earlier opener: solved from that opener only, then in full when not urgent', async () => {
    const { calls, run } = setup();
    await run(3);
    expect((await run(3, true)).cached).toBe(true);
    expect((await run(5, true)).cached).toBe(true);
    expect(calls).toEqual([3]);
    expect((await run(1, true)).cached).toBe(false);
    expect(calls).toEqual([3, 1]); // code review: the user waits for a sub-game from seat 1, not for the full game
    expect((await run(2)).cached).toBe(false);
    expect(calls).toEqual([3, 1, 0]);
    expect((await run(0)).cached).toBe(true);
  });

  it('non-urgent (pre-solve, rotation) on a seen sub-game: solved in full, then every request hits', async () => {
    const { calls, run } = setup();
    await run(3);
    await run(4);
    expect(calls).toEqual([3, 0]);
    for (const f of [0, 2, 6]) expect((await run(f)).cached).toBe(true);
    expect(calls.length).toBe(2);
  });

  it('a Study request (fromSeat 0, not urgent) is never served by a sub-game', async () => {
    const { calls, run } = setup();
    await run(2);
    expect((await run(0, false, 'main')).cached).toBe(false);
    expect(calls).toEqual([2, 0]);
  });
});

describe('F-1: Drill lại replays reuse a covering cached sub-game', () => {
  it('the replay request sets reuse, and the worker passes it to cachedSolve as urgent', () => {
    const run = readFileSync('src/components/DrillRun.tsx', 'utf8');
    expect(run).toMatch(/nodes: group\.map\(\(it\) => it\.spot\.candidates\[0\]\), count: group\.length, reuse: true/);
    const worker = readFileSync('src/lib/worker.ts', 'utf8');
    expect(worker).toContain('urgent: !study && (msg.urgent || msg.reuse)');
  });
});

describe('code review: the cancel grace timer runs only for a started request', () => {
  it('a cancelled request still queued (never started) does not terminate the worker, however long the other runs', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const workers: { posted: Record<string, unknown>[]; terminated: boolean; onmessage: ((e: MessageEvent) => void) | null }[] = [];
    const client = createWorkerClient<{ kind: string }, number>(() => {
      const w = { posted: [] as Record<string, unknown>[], terminated: false, onmessage: null as ((e: MessageEvent) => void) | null,
        onerror: null, onmessageerror: null, postMessage(m: Record<string, unknown>) { w.posted.push(m); }, terminate() { w.terminated = true; } };
      workers.push(w);
      return w as unknown as Worker;
    });
    const reply = (data: unknown) => workers[0].onmessage?.({ data } as MessageEvent);
    const slow = client.request({ kind: 'slow' }, { coop: true });
    reply({ id: 1, started: true }); // request 1 runs (synchronous CFR: the worker reads nothing meanwhile)
    const ctl = new AbortController();
    const queued = client.request({ kind: 'fast' }, { coop: true, signal: ctl.signal });
    queued.catch(() => undefined);
    ctl.abort(new Error('huỷ'));
    vi.advanceTimersByTime(CANCEL_GRACE_MS * 3);
    expect(workers.length).toBe(1);
    expect(workers[0].terminated).toBe(false);
    // Once request 2 starts without answering its cancel, the grace runs and the worker is replaced.
    reply({ id: 1, result: 10 });
    reply({ id: 2, started: true });
    vi.advanceTimersByTime(CANCEL_GRACE_MS + 1);
    expect(workers[0].terminated).toBe(true);
    return expect(slow).resolves.toBe(10);
  });

  it('the queue posts { id, started: true } when a request starts running', async () => {
    const posts: Reply[] = [];
    await cancellableQueue<{ id: number }>(async () => 5, (r) => posts.push(r)).submit({ id: 9 });
    expect(posts).toEqual([{ id: 9, started: true }, { id: 9, result: 5 }]);
  });
});
