// B-4 simplify: regression tests for the shared worker client (compute.ts / chartPool.ts), the normalised chart keys,
// the table / ante labels, the lazily decoded stored charts, the cached shipped-chart loader and typed solver margins.
import { describe, it, expect } from 'vitest';
import { createWorkerClient } from '../src/lib/workerClient';
import { chartKey, chartSetup, SHIPPED_SETUPS } from '../src/lib/nashChart';
import { anteLabel, defaultSettings, summarize, tableLabel } from '../src/lib/tournament';
import { CHART_STORAGE_KEY, storedCharts, storeChart } from '../src/lib/chartStorage';
import { loadShippedChart } from '../src/lib/shippedCharts';
import { solveMultiPushFold } from '../src/lib/pushfoldMulti';
import { chip, nonShippedChart, shippedTieMatrix } from './helpers';

/** Minimal Worker stand-in: records posted messages; `reply` plays the worker's answer. */
class FakeWorker {
  static all: FakeWorker[] = [];
  posted: { id: number; [k: string]: unknown }[] = [];
  terminated = false;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: { message: string; preventDefault: () => void }) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  constructor() { FakeWorker.all.push(this); }
  postMessage(m: { id: number }) { this.posted.push(m); }
  terminate() { this.terminated = true; }
  reply(data: unknown) { this.onmessage!({ data }); }
}
const client = () => {
  FakeWorker.all = [];
  return createWorkerClient<{ x: number }, number>(() => new FakeWorker() as unknown as Worker);
};

describe('B-4 simplify: worker client', () => {
  it('resolves by id, reports progress, rejects worker errors', async () => {
    const c = client();
    const w = FakeWorker.all[0];
    const progress: number[][] = [];
    const a = c.request({ x: 1 }, { onProgress: (d, t) => progress.push([d, t]) });
    const b = c.request({ x: 2 });
    expect(w.posted).toEqual([{ x: 1, id: 1 }, { x: 2, id: 2 }]);
    w.reply({ id: 1, progress: [1, 3] });
    w.reply({ id: 2, error: 'boom' });
    w.reply({ id: 1, result: 10 });
    await expect(a).resolves.toBe(10);
    await expect(b).rejects.toThrow('boom');
    expect(progress).toEqual([[1, 3]]);
  });

  it('abort terminates the worker, rejects with the reason and re-sends the other pending requests to a fresh worker', async () => {
    const c = client();
    const ctl = new AbortController();
    const a = c.request({ x: 1 }, { signal: ctl.signal });
    const b = c.request({ x: 2 });
    ctl.abort(new Error('stop'));
    await expect(a).rejects.toThrow('stop');
    expect(FakeWorker.all[0].terminated).toBe(true);
    const w2 = FakeWorker.all[1];
    expect(w2.posted).toEqual([{ x: 2, id: 2 }]);
    w2.reply({ id: 2, result: 20 });
    await expect(b).resolves.toBe(20);
    await expect(c.request({ x: 3 }, { signal: AbortSignal.abort(new Error('early')) })).rejects.toThrow('early');
  });

  it('a crashed worker fails every pending request (Vietnamese), terminate rejects pending, a failed start rejects', async () => {
    const c = client();
    const a = c.request({ x: 1 });
    let prevented = false;
    FakeWorker.all[0].onerror!({ message: '', preventDefault: () => { prevented = true; } });
    await expect(a).rejects.toThrow(/^Worker lỗi: không tải\/chạy được Web Worker$/);
    expect(prevented).toBe(true);
    const b = c.request({ x: 2 });
    c.terminate(new Error('pool stopped'));
    await expect(b).rejects.toThrow('pool stopped');
    const broken = createWorkerClient<{ x: number }>(() => { throw new Error('no workers'); });
    await expect(broken.request({ x: 1 })).rejects.toThrow('no workers');
  });
});

describe('B-4 simplify: chart setups, labels', () => {
  it('"no ante" is one setup whatever its amount', () => {
    expect(chartSetup(9, { type: 'none', amount: 0.4 })).toEqual({ n: 9, ante: { type: 'none', amount: 0 } });
    expect(chartKey({ n: 9, ante: { type: 'none', amount: 0.4 } })).toBe('9|none|0');
    expect(chartSetup(6, { type: 'bb', amount: 0.5 })).toEqual({ n: 6, ante: { type: 'bb', amount: 0.5 } });
  });

  it('table and ante labels', () => {
    expect(tableLabel(8)).toBe('8-max');
    expect(tableLabel(2)).toBe('Heads-up');
    expect(tableLabel(2, 'heads-up')).toBe('heads-up');
    expect(summarize({ ...defaultSettings(), tableSize: 2 })).toMatch(/ · HU · /);
    expect(anteLabel({ type: 'none', amount: 0 })).toBe('Không ante');
    expect(anteLabel({ type: 'bb', amount: 0.5 })).toBe('BB ante 0.5bb');
    expect(anteLabel({ type: 'classic', amount: 0.125 })).toBe('Ante cổ điển 12.5% (0.125bb/người)');
  });
});

describe('B-4 simplify: stored and shipped charts', () => {
  it('stored charts: the list is read once, each chart decoded once on lookup', () => {
    const m = new Map<string, string>();
    let reads = 0;
    const s = { getItem: (k: string) => { reads++; return m.get(k) ?? null; }, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: () => {} };
    const c = nonShippedChart(); // shipped setups are never stored (B-19)
    storeChart(c, s);
    expect(m.has(CHART_STORAGE_KEY)).toBe(true);
    reads = 0;
    const got = storedCharts(s);
    const a = got(chartKey(c));
    expect(a).toEqual(c);
    expect(got(chartKey(c))).toBe(a);
    expect(reads).toBe(1);
  });

  it('shipped chart loader decodes once (same chart object on the next load)', async () => {
    const s = SHIPPED_SETUPS[3];
    expect(await loadShippedChart(s)).toBe(await loadShippedChart(s));
  });
});

describe('B-4 simplify: solver margins', () => {
  it('typed arrays (transferable), only with the option', () => {
    const g = chip(Array(4).fill(8));
    const r = solveMultiPushFold(shippedTieMatrix(), g, { margins: true });
    expect(r.margins!.push[0]).toBeInstanceOf(Float64Array);
    expect(r.margins!.call[0][1]).toBeInstanceOf(Float64Array);
    expect(r.margins!.call[1][0].length).toBe(0);
    // Same strategies with or without margins.
    expect(solveMultiPushFold(shippedTieMatrix(), g).push).toEqual(r.push);
  });
});
