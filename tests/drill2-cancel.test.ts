// DRILL-2 Part A (B-25, B-58 R-5): cooperative cancel. The worker client keeps the worker on a coop abort (grace timer
// fallback), the worker's solve queue skips / stops cancelled requests, and the ICM table loop is cancellable on every
// device (0 helpers included) with the same values.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rng } from '../src/lib/cards';
import { defaultDrillConfig, DrillConfig, drillStageSettings } from '../src/lib/drill';
import { fieldSpot } from '../src/lib/drillField';
import { fgsTable, POOL_MIN_WORK } from '../src/lib/fgsPool';
import { futureGames, futureKey, futureValue, futureWork, matrixTables, MultiGame, solveMultiPushFold } from '../src/lib/pushfoldMulti';
import { CancelledError, cancellableQueue } from '../src/lib/serial';
import { STUDY_SOLVE } from '../src/lib/study';
import { sitePreset } from '../src/lib/tournament';
import { CANCEL_GRACE_MS, createWorkerClient } from '../src/lib/workerClient';
import { m } from './helpers';

/** A fake Worker: records posted messages; `reply` answers as the worker would. */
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

function setup() {
  const workers: FakeWorker[] = [];
  const client = createWorkerClient<{ kind: string }>(() => {
    const w = new FakeWorker();
    workers.push(w);
    return w as unknown as Worker;
  });
  return { client, workers };
}

const aborted = () => { const c = new AbortController(); return c; };
const settle = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

describe('workerClient coop cancel (fake Worker)', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('ack: rejects at once, posts cancel, never terminates', async () => {
    const { client, workers } = setup();
    const c = aborted();
    const p = client.request({ kind: 'drill' }, { signal: c.signal, coop: true });
    c.abort(new Error('stop'));
    await expect(p).rejects.toThrow('stop');
    const w = workers[0];
    expect(w.posted[1]).toEqual({ kind: 'cancel', target: w.posted[0].id });
    w.reply({ id: w.posted[0].id, cancelled: true });
    vi.advanceTimersByTime(CANCEL_GRACE_MS * 2);
    expect(w.terminated).toBe(false);
    expect(workers.length).toBe(1);
  });

  it('no ack: after CANCEL_GRACE_MS the worker is terminated and the other pending requests are re-posted', async () => {
    const { client, workers } = setup();
    const c = aborted();
    const p = client.request({ kind: 'drill' }, { signal: c.signal, coop: true });
    const other = client.request<string>({ kind: 'study' });
    c.abort(new Error('stop'));
    await expect(p).rejects.toThrow('stop');
    vi.advanceTimersByTime(CANCEL_GRACE_MS - 1);
    expect(workers[0].terminated).toBe(false);
    vi.advanceTimersByTime(1);
    expect(workers[0].terminated).toBe(true);
    expect(workers.length).toBe(2);
    const re = workers[1].posted;
    expect(re).toEqual([{ kind: 'study', id: workers[0].posted[1].id }]); // the cancelled one is not re-sent
    workers[1].reply({ id: re[0].id, result: 'ok' });
    await expect(other).resolves.toBe('ok');
  });

  it('a late result / progress of a cancelled request is dropped and ends its grace', async () => {
    const { client, workers } = setup();
    const c = aborted();
    const onProgress = vi.fn();
    const p = client.request({ kind: 'drill' }, { signal: c.signal, coop: true, onProgress });
    c.abort(new Error('stop'));
    const r = await p.then(() => 'resolved', () => 'rejected');
    const id = workers[0].posted[0].id;
    workers[0].reply({ id, progress: [1, 2] });
    workers[0].reply({ id, result: 'late' });
    await settle();
    expect(r).toBe('rejected');
    expect(onProgress).not.toHaveBeenCalled();
    vi.advanceTimersByTime(CANCEL_GRACE_MS * 2);
    expect(workers[0].terminated).toBe(false);
  });

  it('a crash during the grace fails the others once and skips the cancelled one; no terminate afterwards', async () => {
    const { client, workers } = setup();
    const c = aborted();
    const p = client.request({ kind: 'drill' }, { signal: c.signal, coop: true });
    const other = client.request({ kind: 'study' });
    c.abort(new Error('stop'));
    await expect(p).rejects.toThrow('stop');
    workers[0].onerror?.({ message: 'boom', preventDefault() {} } as ErrorEvent);
    await expect(other).rejects.toThrow('boom');
    vi.advanceTimersByTime(CANCEL_GRACE_MS * 2);
    expect(workers.length).toBe(1); // no grace restart after the crash
  });

  it('without coop an abort terminates at once (unchanged)', async () => {
    const { client, workers } = setup();
    const c = aborted();
    const p = client.request({ kind: 'preflop' }, { signal: c.signal });
    c.abort(new Error('stop'));
    await expect(p).rejects.toThrow('stop');
    expect(workers[0].terminated).toBe(true);
    expect(workers[0].posted.some((x) => x.kind === 'cancel')).toBe(false);
  });

  it('terminate() during a grace rejects the others and does not double-settle the cancelled request', async () => {
    const { client, workers } = setup();
    const c = aborted();
    const p = client.request({ kind: 'drill' }, { signal: c.signal, coop: true });
    const other = client.request({ kind: 'study' });
    c.abort(new Error('stop'));
    client.terminate(new Error('down'));
    await expect(p).rejects.toThrow('stop');
    await expect(other).rejects.toThrow('down');
    vi.advanceTimersByTime(CANCEL_GRACE_MS * 2);
    expect(workers.length).toBe(1);
  });
});

describe('worker solve queue (cancellableQueue)', () => {
  it('AC 3: a cancelled request waiting in the queue posts { id, cancelled: true } without running', async () => {
    const posts: unknown[] = [];
    let calls = 0;
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const q = cancellableQueue<{ id: number }>(async (msg) => { calls++; if (msg.id === 1) await gate; return msg.id * 10; }, (r) => { if (!('started' in r)) posts.push(r); });
    const a = q.submit({ id: 1 });
    const b = q.submit({ id: 2 });
    q.cancel(2);
    release();
    await Promise.all([a, b]);
    expect(calls).toBe(1);
    // QA DRILL-2 R-2: acknowledged at once (before the request ahead of it ends), then skipped.
    expect(posts).toEqual([{ id: 2, cancelled: true }, { id: 1, result: 10 }]);
  });
  it('a running request stops at its next check; errors stay errors; unknown / finished ids are ignored', async () => {
    const posts: unknown[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const q = cancellableQueue<{ id: number }>(async (msg, check) => {
      if (msg.id === 3) throw new Error('bad');
      await gate;
      check();
      return 'done';
    }, (r) => { if (!('started' in r)) posts.push(r); });
    q.cancel(1); // never seen: ignored (not remembered)
    const a = q.submit({ id: 1 });
    await new Promise((r) => setTimeout(r, 5));
    q.cancel(1);
    release();
    await a;
    await q.submit({ id: 3 });
    q.cancel(1); // already answered
    await q.submit({ id: 1 }); // same id again: runs
    expect(posts).toEqual([{ id: 1, cancelled: true }, { id: 3, error: 'bad' }, { id: 1, result: 'done' }]);
  });
});

describe('fgsTable: cancellable own loop, also with 0 helpers', () => {
  const g: MultiGame = { stacks: [3, 8, 14, 6, 9], ante: { type: 'bb', amount: 1 }, mode: 'icm', payouts: [0.4, 0.25, 0.15, 0.12, 0.08], field: [], fgs: 1 };

  it('is above POOL_MIN_WORK (else helpers would not be used)', () => {
    expect(futureGames(g).reduce((a, x) => a + futureWork(x), 0)).toBeGreaterThanOrEqual(POOL_MIN_WORK);
  });
  it('isCancelled flipping after 2 games throws CancelledError (no table returned)', async () => {
    let checks = 0;
    await expect(fgsTable(m, g, { cores: 2, isCancelled: () => ++checks > 2 })).rejects.toBeInstanceOf(CancelledError);
    expect(checks).toBe(3);
  });
  it('0 helpers (2 cores): the table gives the same solve as the inline evaluation; progress ends at 1', async () => {
    const seen: number[] = [];
    const table = await fgsTable(m, g, { cores: 2, onProgress: (x) => seen.push(x) });
    expect(table!.size).toBe(futureGames(g).length);
    expect(seen.at(-1)).toBeCloseTo(1, 12);
    expect(solveMultiPushFold(m, g, { future: table! })).toEqual(solveMultiPushFold(m, g));
  }, 120000);
  it('2 hands: a cancel is also seen between the hands after one next hand; same values as inline', async () => {
    const g2: MultiGame = { ...g, stacks: [3, 8, 6], fgs: 2 };
    const seen: number[] = [];
    let checks = 0;
    const run = fgsTable(m, g2, { cores: 2, isCancelled: () => ++checks > 3, onProgress: (x) => seen.push(x) });
    await expect(run).rejects.toBeInstanceOf(CancelledError);
    expect(seen).toEqual([]); // stopped inside the first next hand
    const table = (await fgsTable(m, g2, { cores: 2 }))!;
    const mt = matrixTables(m);
    for (const x of futureGames(g2)) {
      const v = futureValue(mt, x);
      table.get(futureKey(x))!.forEach((y, i) => expect(y).toBeCloseTo(v[i], 10));
    }
  }, 60_000);
  it('chipEV or plain ICM: null (nothing to prepare)', async () => {
    expect(await fgsTable(m, { ...g, mode: 'chipEV' })).toBeNull();
    expect(await fgsTable(m, { ...g, fgs: 0 })).toBeNull();
  });
});
