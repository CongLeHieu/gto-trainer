// DRILL-2 Parts C / D: the ICM helper pool's memory cap (R-5), the ICM base sent once per solve (F-6), the shared idle
// timer and the second worker's idle release.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fgsPoolSize } from '../src/lib/fgsPool';
import { futureValue, matrixTables, MultiGame } from '../src/lib/pushfoldMulti';
import { m } from './helpers';
import { debouncedStore } from '../src/lib/debouncedStore';
import { idleTimer } from '../src/lib/serial';

describe('R-5: fgsPoolSize(cores, mem)', () => {
  it('at most 1 helper with deviceMemory ≤ 4 GB; unchanged when unknown or larger', () => {
    expect([2, 4, 6, 16].map((c) => fgsPoolSize(c, 4))).toEqual([0, 1, 1, 1]);
    expect([4, 6].map((c) => fgsPoolSize(c, 2))).toEqual([1, 1]);
    expect([4, 6, 16].map((c) => fgsPoolSize(c, 8))).toEqual([2, 3, 3]);
    expect([4, 6, 16].map((c) => fgsPoolSize(c, undefined))).toEqual([2, 3, 3]);
  });
});

describe('idleTimer', () => {
  afterEach(() => { vi.useRealTimers(); });
  it('fires `ms` after the last end; a start cancels it; nested uses wait for the last', () => {
    vi.useFakeTimers();
    const onIdle = vi.fn();
    const t = idleTimer(1000, onIdle);
    t.start();
    t.start();
    t.end();
    vi.advanceTimersByTime(5000);
    expect(onIdle).not.toHaveBeenCalled(); // one use still running
    t.end();
    vi.advanceTimersByTime(999);
    t.start(); // cancels the pending release
    vi.advanceTimersByTime(5000);
    expect(onIdle).not.toHaveBeenCalled();
    t.end();
    vi.advanceTimersByTime(1000);
    expect(onIdle).toHaveBeenCalledTimes(1);
  });
});

describe('F-6: the FGS helper keeps the solve\'s base', () => {
  it('base once (setup), then games only; a game of another solve without its base is an error', async () => {
    const posted: { id: number; result?: Float64Array | null; error?: string }[] = [];
    const g = globalThis as unknown as Record<string, unknown>;
    g.self = globalThis;
    g.postMessage = (r: (typeof posted)[number]) => posted.push(r);
    await import('../src/lib/fgsWorker');
    const send = (data: unknown) => (g.onmessage as (e: { data: unknown }) => Promise<void>)({ data });
    const base = { payouts: [0.5, 0.3, 0.2], field: [{ count: 3, stack: 10 }] };
    const game: MultiGame = { stacks: [4, 10, 7], ante: { type: 'bb', amount: 1 }, mode: 'icm', fgs: 0 };
    await send({ id: 1, solve: 7, base }); // the solve's setup
    await send({ id: 2, solve: 7, game });
    await send({ id: 3, solve: 8, game });
    expect(posted[0]).toEqual({ id: 1, result: null });
    expect(posted[1].result).toEqual(futureValue(matrixTables(m), { ...game, ...base }));
    expect(posted[2].error).toMatch(/FGS/);
    delete g.self;
    delete g.postMessage;
    delete g.onmessage;
  });
});

describe('second worker idle release (computeSecond)', () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  it('terminated SECOND_IDLE_MS after its last request; the next request starts it again', async () => {
    vi.useFakeTimers();
    const made: { terminated: boolean; posted: { id: number }[]; onmessage: ((e: { data: unknown }) => void) | null }[] = [];
    vi.stubGlobal('Worker', class {
      terminated = false;
      posted: { id: number }[] = [];
      onmessage: ((e: { data: unknown }) => void) | null = null;
      constructor() { made.push(this); }
      postMessage(m: { id: number }) { this.posted.push(m); }
      terminate() { this.terminated = true; }
    });
    const { computeSecond, SECOND_IDLE_MS } = await import('../src/lib/compute');
    const n0 = made.length; // the main interactive worker starts with the module
    const p = computeSecond<number>({ kind: 'pushfold', stack: 10, iterations: 1 });
    expect(made.length).toBe(n0 + 1);
    const w = made[n0];
    w.onmessage!({ data: { id: w.posted[0].id, result: 1 } });
    await expect(p).resolves.toBe(1);
    await Promise.resolve();
    vi.advanceTimersByTime(SECOND_IDLE_MS - 1);
    expect(w.terminated).toBe(false);
    vi.advanceTimersByTime(1);
    expect(w.terminated).toBe(true);
    void computeSecond({ kind: 'pushfold', stack: 10, iterations: 1 }).catch(() => {});
    expect(made.length).toBe(n0 + 2);
  });
});

describe('B-32: debouncedStore', () => {
  afterEach(() => { vi.useRealTimers(); });
  const fake = () => {
    const calls: [string, string][] = [];
    return { calls, store: { getItem: () => null, removeItem: () => {}, setItem: (k: string, v: string) => { calls.push([k, v]); } } };
  };
  it('10 writes in 1 s make 1 setItem (the last value, serialised once)', () => {
    vi.useFakeTimers();
    const { calls, store } = fake();
    const w = debouncedStore(store);
    const ser = vi.fn((i: number) => String(i));
    for (let i = 0; i < 10; i++) { w.set('k', () => ser(i)); vi.advanceTimersByTime(90); }
    expect(calls).toEqual([]);
    vi.advanceTimersByTime(1000);
    expect(calls).toEqual([['k', '9']]);
    expect(ser).toHaveBeenCalledTimes(1);
  });
  it('a flush writes at once, and nothing later', () => {
    vi.useFakeTimers();
    const { calls, store } = fake();
    const w = debouncedStore(store);
    w.set('a', () => '1');
    w.flush();
    expect(calls).toEqual([['a', '1']]);
    vi.advanceTimersByTime(5000);
    expect(calls.length).toBe(1);
  });
  it('a key switch (flush, then writes under the new key) lands the old key first', () => {
    vi.useFakeTimers();
    const { calls, store } = fake();
    const w = debouncedStore(store);
    w.set('lvl:anon', () => 'old');
    w.flush(); // loadLevel / loadHistory flush before switching keys
    w.set('lvl:user', () => 'new');
    vi.advanceTimersByTime(1000);
    expect(calls).toEqual([['lvl:anon', 'old'], ['lvl:user', 'new']]);
  });
});
