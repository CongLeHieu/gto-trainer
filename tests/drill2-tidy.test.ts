// DRILL-2 Parts C / D: the ICM helper pool's memory cap (R-5), the ICM base sent once per solve (F-6), the shared idle
// timer and the second worker's idle release.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { icmPartEquity } from '../src/lib/icm';
import { icmPoolSize } from '../src/lib/icmPool';
import { idleTimer } from '../src/lib/serial';

describe('R-5: icmPoolSize(cores, mem)', () => {
  it('at most 1 helper with deviceMemory ≤ 4 GB; unchanged when unknown or larger', () => {
    expect([2, 4, 6, 16].map((c) => icmPoolSize(c, 4))).toEqual([0, 1, 1, 1]);
    expect([4, 6].map((c) => icmPoolSize(c, 2))).toEqual([1, 1]);
    expect([4, 6, 16].map((c) => icmPoolSize(c, 8))).toEqual([2, 3, 3]);
    expect([4, 6, 16].map((c) => icmPoolSize(c, undefined))).toEqual([2, 3, 3]);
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

describe('F-6: the ICM helper keeps the solve\'s base', () => {
  it('base once, then lists only; a list of another solve without its base is an error', async () => {
    const posted: { id: number; result?: { eqs: number[][] }; error?: string }[] = [];
    const g = globalThis as unknown as Record<string, unknown>;
    g.self = globalThis;
    g.postMessage = (m: (typeof posted)[number]) => posted.push(m);
    await import('../src/lib/icmWorker');
    const send = (data: unknown) => (g.onmessage as (e: { data: unknown }) => void)({ data });
    const base = { payouts: [0.5, 0.3, 0.2], field: { count: 3, stack: 10 }, budget: undefined };
    const lists = [[0, 5, 10], [2, 4, 30]];
    send({ id: 1, solve: 0, lists: [] }); // start-up ping
    send({ id: 2, solve: 7, base, lists: [lists[0]] });
    send({ id: 3, solve: 7, lists: [lists[1]] });
    send({ id: 4, solve: 8, lists: [lists[1]] });
    expect(posted[0]).toEqual({ id: 1, result: { eqs: [], approx: false } });
    expect([posted[1].result!.eqs[0], posted[2].result!.eqs[0]]).toEqual(icmPartEquity({ ...base, lists }).eqs);
    expect(posted[3].error).toMatch(/ICM/);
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
