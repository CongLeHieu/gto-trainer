// QA DRILL-2 tester: edge cases of the cooperative cancel (workerClient grace with several cancels, spawn failure),
// the two-tier solve cache (sub-game hits, cancelled solves, evs upgrade staying in main, re-set at capacity) and the
// debounced store (lazy thunk, writes after a flush, several keys).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { debouncedStore } from '../src/lib/debouncedStore';
import { CancelledError, cancellableQueue } from '../src/lib/serial';
import { cachedSolve, solveCache } from '../src/lib/solveCache';
import { CANCEL_GRACE_MS, createWorkerClient } from '../src/lib/workerClient';

class FakeWorker {
  posted: Record<string, unknown>[] = [];
  terminated = false;
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  postMessage(msg: Record<string, unknown>) {
    this.posted.push(msg);
    // A real worker reports a queue request when it starts (cancellableQueue); here every request starts at once.
    if (this.autoStart && typeof msg.id === 'number' && msg.kind !== 'cancel') this.reply({ id: msg.id, started: true });
  }
  autoStart = true;
  terminate() { this.terminated = true; }
  reply(data: unknown) { this.onmessage?.({ data } as MessageEvent); }
}
function setup(failFirst = 0) {
  const workers: FakeWorker[] = [];
  let fails = failFirst;
  const client = createWorkerClient<{ kind: string }>(() => {
    if (fails > 0) { fails--; throw new Error('no worker'); }
    const w = new FakeWorker();
    workers.push(w);
    return w as unknown as Worker;
  });
  return { client, workers };
}
const settle = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

describe('workerClient coop cancel: several cancels and edge cases', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('two unanswered cancels + one live request: one terminate, the live one re-posted once, no second restart', async () => {
    const { client, workers } = setup();
    const a = new AbortController(), b = new AbortController();
    const pa = client.request({ kind: 'drill' }, { signal: a.signal, coop: true });
    const pb = client.request({ kind: 'drill' }, { signal: b.signal, coop: true });
    const live = client.request<string>({ kind: 'study' });
    a.abort(new Error('a'));
    vi.advanceTimersByTime(1000);
    b.abort(new Error('b'));
    await expect(pa).rejects.toThrow('a');
    await expect(pb).rejects.toThrow('b');
    vi.advanceTimersByTime(CANCEL_GRACE_MS - 1000); // a's grace expires
    expect(workers.length).toBe(2);
    expect(workers[0].terminated).toBe(true);
    expect(workers[1].posted.map((x) => x.kind)).toEqual(['study']);
    vi.advanceTimersByTime(CANCEL_GRACE_MS * 3); // b's grace was dropped with the old worker
    expect(workers.length).toBe(2);
    expect(workers[1].terminated).toBe(false);
    workers[1].reply({ id: workers[1].posted[0].id, result: 'ok' });
    await expect(live).resolves.toBe('ok');
  });

  it('after a grace restart, a late `cancelled` / result from the old worker is ignored', async () => {
    const { client, workers } = setup();
    const a = new AbortController();
    const pa = client.request({ kind: 'drill' }, { signal: a.signal, coop: true });
    const live = client.request<string>({ kind: 'study' });
    a.abort(new Error('a'));
    await expect(pa).rejects.toThrow('a');
    vi.advanceTimersByTime(CANCEL_GRACE_MS);
    const liveId = workers[0].posted[1].id;
    workers[0].reply({ id: workers[0].posted[0].id, cancelled: true });
    workers[0].reply({ id: liveId, result: 'stale' }); // old worker: dropped
    workers[1].reply({ id: liveId, result: 'fresh' });
    await expect(live).resolves.toBe('fresh');
  });

  it('coop abort while no worker could be started: rejects with the reason, no cancel posted, no throw', async () => {
    const { client, workers } = setup(1); // the eager start fails
    const a = new AbortController();
    const p = client.request({ kind: 'drill' }, { signal: a.signal, coop: true }); // starts one now
    expect(workers.length).toBe(1);
    a.abort(new Error('stop'));
    await expect(p).rejects.toThrow('stop');
    expect(workers[0].posted.some((x) => x.kind === 'cancel')).toBe(true);
    workers[0].reply({ id: workers[0].posted[0].id, cancelled: true });
    vi.advanceTimersByTime(CANCEL_GRACE_MS * 2);
    expect(workers[0].terminated).toBe(false);
  });

  it('an abort after the request resolved does nothing (no cancel posted, no terminate)', async () => {
    const { client, workers } = setup();
    const a = new AbortController();
    const p = client.request<string>({ kind: 'drill' }, { signal: a.signal, coop: true });
    workers[0].reply({ id: workers[0].posted[0].id, result: 'done' });
    await expect(p).resolves.toBe('done');
    a.abort();
    vi.advanceTimersByTime(CANCEL_GRACE_MS * 2);
    expect(workers[0].posted.filter((x) => x.kind === 'cancel')).toEqual([]);
    expect(workers[0].terminated).toBe(false);
  });

  it('an error reply during the grace ends it (no terminate)', async () => {
    const { client, workers } = setup();
    const a = new AbortController();
    const p = client.request({ kind: 'drill' }, { signal: a.signal, coop: true });
    a.abort(new Error('stop'));
    await expect(p).rejects.toThrow('stop');
    workers[0].reply({ id: workers[0].posted[0].id, error: 'boom' });
    vi.advanceTimersByTime(CANCEL_GRACE_MS * 2);
    expect(workers[0].terminated).toBe(false);
  });
});

describe('cancellableQueue: a cancel targets only its own request', () => {
  it('cancelling a queued request leaves the running one and the next one untouched', async () => {
    const posts: unknown[] = [];
    const runs: number[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const q = cancellableQueue<{ id: number }>(async ({ id }, check) => {
      runs.push(id);
      if (id === 1) { await gate; check(); }
      return id * 10;
    }, (r) => { if (!('started' in r)) posts.push(r); });
    const a = q.submit({ id: 1 });
    const b = q.submit({ id: 2 });
    const c = q.submit({ id: 3 });
    await new Promise((r) => setTimeout(r, 5));
    q.cancel(2);
    release();
    await Promise.all([a, b, c]);
    expect(runs).toEqual([1, 3]);
    // QA DRILL-2 R-2: the queued request's cancel is acknowledged at once, before the running request's result.
    expect(posts).toEqual([{ id: 2, cancelled: true }, { id: 1, result: 10 }, { id: 3, result: 30 }]);
  });
});

type Res = { evs: boolean; fromSeat: number; target: number; exploitabilityBySeat: number[] };
describe('cachedSolve edge cases', () => {
  const cache = () => solveCache<{ res: Res; ms: number }>({ main: 24, probation: 16 });
  const res = (fromSeat: number, evs = true): Res => ({ evs, fromSeat, target: 1, exploitabilityBySeat: [0] });

  it('a Study request on a game held only as a drill sub-game re-solves it in full (fromSeat 0)', async () => {
    const c = cache();
    const seen: (number | undefined)[] = [];
    const solve = async (f: number | undefined) => { seen.push(f); return res(f ?? 0); };
    await cachedSolve(c, 'g', { evs: true, target: 1, fromSeat: 4, tier: 'probation' }, solve);
    const r = await cachedSolve(c, 'g', { evs: true, target: 1, fromSeat: 0, tier: 'main' }, solve);
    expect(seen).toEqual([4, 0]);
    expect(r.cached).toBe(false);
    expect((await cachedSolve(c, 'g', { evs: true, target: 1, fromSeat: 6, tier: 'probation' }, solve)).cached).toBe(true);
    expect(seen.length).toBe(2);
  });

  it('a cancelled solve (CancelledError in the table phase) stores nothing; the next request solves', async () => {
    const c = cache();
    await expect(cachedSolve(c, 'g', { evs: true, target: 1, fromSeat: 2, tier: 'probation' }, async () => { throw new CancelledError(); }))
      .rejects.toBeInstanceOf(CancelledError);
    expect(c.has('g')).toBe(false);
    const seen: (number | undefined)[] = [];
    await cachedSolve(c, 'g', { evs: true, target: 1, fromSeat: 2, tier: 'probation' }, async (f) => { seen.push(f); return res(f ?? 0); });
    expect(seen).toEqual([2]); // first real solve keeps the sub-game sizing
  });

  it('a Push/Fold entry (no EVs) in main upgraded by a drill request stays in main (not demoted to probation)', async () => {
    const c = cache();
    await cachedSolve(c, 'g', { evs: false, target: 1, tier: 'main' }, async () => res(0, false));
    const seen: (number | undefined)[] = [];
    const r = await cachedSolve(c, 'g', { evs: true, target: 1, fromSeat: 3, tier: 'probation' }, async (f) => { seen.push(f); return res(f ?? 0); });
    expect(r.cached).toBe(false);
    expect(seen).toEqual([0]); // known game: solved in full
    // 200 drill games later it is still there (main).
    for (let i = 0; i < 200; i++) await cachedSolve(c, `d${i}`, { evs: true, target: 1, fromSeat: 3, tier: 'probation' }, async (f) => res(f ?? 0));
    expect((await cachedSolve(c, 'g', { evs: true, target: 1, tier: 'main' }, async () => { throw new Error('re-solved'); })).cached).toBe(true);
  });

  it('re-setting a key at capacity evicts nothing else', () => {
    const c = solveCache<number>({ main: 3, probation: 2 });
    c.set('a', 1, 'main'); c.set('b', 2, 'main'); c.set('c', 3, 'main');
    c.set('b', 22, 'main');
    expect(['a', 'b', 'c'].map((k) => c.has(k))).toEqual([true, true, true]);
    c.set('p', 1, 'probation'); c.set('q', 2, 'probation');
    c.set('p', 11, 'probation');
    expect(c.has('q')).toBe(true);
  });
});

describe('debouncedStore edge cases', () => {
  afterEach(() => { vi.useRealTimers(); });
  const fake = () => {
    const calls: [string, string][] = [];
    return { calls, store: { getItem: () => null, removeItem: () => {}, setItem: (k: string, v: string) => { calls.push([k, v]); } } };
  };
  it('several keys pending are written in one flush, each with its last value', () => {
    vi.useFakeTimers();
    const { calls, store } = fake();
    const w = debouncedStore(store);
    w.set('a', () => '1'); w.set('b', () => '1'); w.set('a', () => '2');
    vi.advanceTimersByTime(1000);
    expect(calls).toEqual([['a', '2'], ['b', '1']]);
  });
  it('a write after a flush is written ≈ 1 s later (a new timer)', () => {
    vi.useFakeTimers();
    const { calls, store } = fake();
    const w = debouncedStore(store);
    w.set('a', () => '1');
    w.flush();
    w.set('a', () => '2');
    vi.advanceTimersByTime(999);
    expect(calls).toEqual([['a', '1']]);
    vi.advanceTimersByTime(1);
    expect(calls).toEqual([['a', '1'], ['a', '2']]);
  });
  it('a flush with nothing pending writes nothing', () => {
    const { calls, store } = fake();
    const w = debouncedStore(store);
    w.flush();
    expect(calls).toEqual([]);
  });
});

// Spec Part A item 3 (d): a solve that finishes after its cancel arrived is stored in the cache, then the reply is
// `{ id, cancelled: true }`. Here the real worker module (worker.ts) runs in Node: a cancel queued as a task while the
// synchronous CFR runs (as a worker message would be) must turn the reply into `cancelled`.
describe('worker.ts: a cancel that arrives during the synchronous solve', () => {
  it('replies { id, cancelled: true } (cancel point d) and keeps the solve in the cache', async () => {
    const posted: Record<string, unknown>[] = [];
    const g = globalThis as unknown as { self: { onmessage: ((e: { data: unknown }) => void) | null }; postMessage: (m: unknown) => void };
    const prevSelf = g.self, prevPost = g.postMessage;
    let cancelQueued = false;
    g.self = { onmessage: null };
    g.postMessage = (m: unknown) => {
      const r = m as Record<string, unknown>;
      posted.push(r);
      // First progress = CFR is running synchronously: the cancel message arrives now (queued as a task).
      if (r.progress && r.id === 1 && !cancelQueued) {
        cancelQueued = true;
        setTimeout(() => g.self.onmessage!({ data: { kind: 'cancel', target: 1 } }), 0);
      }
    };
    try {
      vi.resetModules();
      await import('../src/lib/worker');
      const game = { stacks: [10, 10, 10, 10, 10, 10], ante: { type: 'bb', amount: 1 }, mode: 'chipEV' };
      const done = (id: number) => new Promise<Record<string, unknown>>((resolve) => {
        const t = setInterval(() => { const r = posted.find((x) => x.id === id && !x.progress && !x.started); if (r) { clearInterval(t); resolve(r); } }, 5);
      });
      g.self.onmessage!({ data: { id: 1, kind: 'pushfoldMulti', game } });
      const r1 = await done(1);
      expect(cancelQueued).toBe(true);
      // The same game again: served from the cache (the cancelled solve was kept).
      g.self.onmessage!({ data: { id: 2, kind: 'pushfoldMulti', game } });
      const r2 = await done(2);
      expect((r2.result as { cached: boolean }).cached).toBe(true);
      expect(r1).toEqual({ id: 1, cancelled: true });
    } finally {
      g.self = prevSelf;
      g.postMessage = prevPost;
    }
  }, 60_000);
});

// A cancelled ICM table must stop feeding the helper pool. The worker's cancel flag of a request is cleared once its
// `cancelled` reply is posted (cancellableQueue `finally`), so the helper loops of the cancelled table — still awaiting
// in-flight replies — see isCancelled() false again and keep sending the old solve's lists. Once the next solve has sent
// its own setup, those lists are answered with an error ("thiếu dữ liệu ICM"), the helper is terminated and the list is
// evaluated inline on the solving thread, during the next solve (browser: helpers closed and respawned within 10 s).
describe('icmTable: a cancelled table stops feeding the helpers', () => {
  it('no list of the cancelled solve is posted after the cancel, and no helper is terminated', async () => {
    const { rng } = await import('../src/lib/cards');
    const { defaultDrillConfig, drillStageSettings } = await import('../src/lib/drill');
    const { fieldSpot } = await import('../src/lib/drillField');
    const { sitePreset } = await import('../src/lib/tournament');
    const big = sitePreset('gg');
    const c = { ...defaultDrillConfig(big), stage: 'bubble' as const, model: 'icm' as const, minBb: 5, maxBb: 20 };
    const g = fieldSpot(big, c, drillStageSettings(big, c), rng(2)).game;

    const log: { solve: number; n: number; t: number }[] = [];
    let terminated = 0;
    class FakeHelper {
      onmessage: ((e: MessageEvent) => void) | null = null;
      onerror: ((e: ErrorEvent) => void) | null = null;
      onmessageerror: (() => void) | null = null;
      setup = -1;
      dead = false;
      postMessage(m: { id: number; solve: number; base?: unknown; lists: number[][] }) {
        if (m.base) this.setup = m.solve;
        if (m.lists.length) log.push({ solve: m.solve, n: m.lists.length, t: performance.now() });
        const reply = m.lists.length && this.setup !== m.solve
          ? { id: m.id, error: 'ICM helper: thiếu dữ liệu ICM của lời giải' }
          : { id: m.id, result: { eqs: m.lists.map(() => []), approx: false } };
        setTimeout(() => { if (!this.dead) this.onmessage?.({ data: reply } as MessageEvent); }, 2);
      }
      terminate() { this.dead = true; terminated++; }
    }
    const G = globalThis as unknown as { Worker?: unknown };
    const prev = G.Worker;
    G.Worker = FakeHelper;
    try {
      vi.resetModules();
      const { icmTable } = await import('../src/lib/icmPool');
      let cancelled = false;
      const a = icmTable(g, 8, 0, () => cancelled);
      await new Promise((r) => setTimeout(r, 30));
      cancelled = true;
      await expect(a).rejects.toMatchObject({ name: 'CancelledError' }); // module reset: another CancelledError class
      const tCancel = performance.now();
      cancelled = false; // cancellableQueue clears the request's flag once its reply is posted
      // The next solve (B) builds its table with the same helpers.
      const b = await icmTable(g, 8, 0, () => false);
      expect(b).not.toBeNull();
      await new Promise((r) => setTimeout(r, 50));
      const lateA = log.filter((x) => x.solve === 1 && x.t > tCancel).length;
      expect({ lateA, terminated }).toEqual({ lateA: 0, terminated: 0 });
    } finally {
      G.Worker = prev;
    }
  }, 120_000);
});
