// QA B-4 fixer: regression tests for the solver EV margins (P-1), the chart pool size (F-1), stored charts (F-2) and
// the action-specific worker error text (T-2).
import { describe, it, expect } from 'vitest';
import { solveMultiPushFold } from '../src/lib/pushfoldMulti';
import { CHART_EPS, CHART_TARGET, chartGame, chartKey, decodeChartFile, NashChart, SHIPPED_SETUPS, chartFileName } from '../src/lib/nashChart';
import { chartPoolSize } from '../src/lib/chartPool';
import { CHART_STORAGE_KEY, loadStoredCharts, STORED_CHARTS, storeChart } from '../src/lib/chartStorage';
import { workerErrorMessage } from '../src/lib/workerError';
import { readFileSync } from 'node:fs';
import { chip, idx, shippedTieMatrix } from './helpers';

class MemStorage {
  m = new Map<string, string>();
  failWrites = false;
  get length() { return this.m.size; }
  clear() { this.m.clear(); }
  getItem(k: string) { return this.m.get(k) ?? null; }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  removeItem(k: string) { this.m.delete(k); }
  setItem(k: string, v: string) { if (this.failWrites) throw new Error('QuotaExceededError'); this.m.set(k, v); }
}
const mem = () => new MemStorage() as unknown as Storage & MemStorage;

describe('B-4 fix: solver EV margins (P-1)', () => {
  it('margins only with the option; pure strategies match the sign of the margin', () => {
    const g = chip(Array(6).fill(10));
    expect(solveMultiPushFold(shippedTieMatrix(), g).margins).toBeUndefined();
    const r = solveMultiPushFold(shippedTieMatrix(), g, { target: CHART_TARGET, maxIterations: 3000, margins: true });
    const m = r.margins!;
    expect(m.push.length).toBe(5);
    expect(m.call[0].length).toBe(6);
    expect(m.call[0][0]).toEqual([]);
    for (let k = 0; k < 5; k++) {
      for (let h = 0; h < 169; h++) {
        if (r.push[k][h] >= 0.999) expect(m.push[k][h]).toBeGreaterThan(-CHART_EPS);
        if (r.push[k][h] <= 0.001) expect(m.push[k][h]).toBeLessThan(CHART_EPS);
      }
      for (let j = k + 1; j < 6; j++) for (let h = 0; h < 169; h++) {
        if (r.call[k][j][h] >= 0.999) expect(m.call[k][j][h]).toBeGreaterThan(-CHART_EPS);
        if (r.call[k][j][h] <= 0.001) expect(m.call[k][j][h]).toBeLessThan(CHART_EPS);
      }
    }
    // AA always shoves by a wide margin, 72o UTG folds by a wide margin at 10bb.
    expect(m.push[0][idx('AA')]).toBeGreaterThan(1);
    expect(m.push[0][idx('72o')]).toBeLessThan(-0.5);
  });

  it('a forced caller (all-in on his blind) has margin +Infinity', () => {
    const r = solveMultiPushFold(shippedTieMatrix(), chartGame({ n: 3, ante: { type: 'none', amount: 0 } }, 1), { margins: true });
    expect(r.forced[0][2]).toBe(true);
    expect(r.margins!.call[0][2].every((x) => x === Infinity)).toBe(true);
  });
});

describe('B-4 fix: chart worker pool size (F-1)', () => {
  it('2..4 workers, one core left', () => {
    expect(chartPoolSize(1)).toBe(2);
    expect(chartPoolSize(0)).toBe(2);
    expect(chartPoolSize(4)).toBe(3);
    expect(chartPoolSize(16)).toBe(4);
  });
});

describe('B-4 fix: computed charts persisted in localStorage (F-2)', () => {
  const chartOf = (s: (typeof SHIPPED_SETUPS)[number]): NashChart =>
    decodeChartFile(JSON.parse(readFileSync(new URL(`../src/lib/nash-charts/${chartFileName(s)}.json`, import.meta.url), 'utf8')));

  it('round-trips, keeps the most recent STORED_CHARTS, replaces a re-stored key', () => {
    const s = mem();
    const charts = SHIPPED_SETUPS.slice(0, STORED_CHARTS + 2).map(chartOf);
    for (const c of charts) storeChart(c, s);
    storeChart(charts[STORED_CHARTS + 1], s);
    const got = loadStoredCharts(s);
    expect(Object.keys(got).sort()).toEqual(charts.slice(2).map(chartKey).sort());
    expect(got[chartKey(charts[3])]).toEqual(charts[3]);
  });

  it('ignores storage errors and malformed / stale entries', () => {
    const s = mem();
    s.failWrites = true;
    expect(() => storeChart(chartOf(SHIPPED_SETUPS[0]), s)).not.toThrow();
    s.failWrites = false;
    s.setItem(CHART_STORAGE_KEY, '{not json');
    expect(loadStoredCharts(s)).toEqual({});
    storeChart(chartOf(SHIPPED_SETUPS[1]), s);
    const list = JSON.parse(s.getItem(CHART_STORAGE_KEY)!);
    list.push({ key: 'x', file: { ...list[0].file, target: 0.002 } }, { key: '8|bb|1', file: list[0].file }, null);
    s.setItem(CHART_STORAGE_KEY, JSON.stringify(list));
    expect(Object.keys(loadStoredCharts(s))).toEqual([chartKey(SHIPPED_SETUPS[1])]);
    expect(loadStoredCharts(undefined)).toEqual({});
  });
});

describe('B-4 fix: worker error text names the button of the view (T-2)', () => {
  it('default Solve, or the given action', () => {
    expect(workerErrorMessage('Failed to fetch dynamically imported module: x')).toMatch(/bấm Solve để thử lại/);
    expect(workerErrorMessage('Failed to fetch dynamically imported module: x', 'Tải lại chart')).toMatch(/bấm Tải lại chart để thử lại/);
    expect(workerErrorMessage('boom', 'Tính chart')).toBe('Lỗi khi giải: boom. Bấm Tính chart để thử lại.');
    expect(workerErrorMessage('boom', 'Tính chart')).not.toMatch(/Solve/);
  });
});
