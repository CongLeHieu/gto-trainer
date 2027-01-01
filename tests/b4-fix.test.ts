// QA B-4 fixer: regression tests for the solver EV margins (P-1), the chart pool size (F-1), stored charts (F-2) and
// the action-specific worker error text (T-2).
import { describe, it, expect } from 'vitest';
import { solveMultiPushFold } from '../src/lib/pushfoldMulti';
import { CHART_EPS, CHART_TARGET, chartGame, chartKey, NashChart } from '../src/lib/nashChart';
import { chartPoolSize } from '../src/lib/chartPool';
import { CHART_STORAGE_KEY, storedCharts, STORED_CHARTS, storeChart } from '../src/lib/chartStorage';
import type { KeyValueStore } from '../src/lib/settingsStorage';
import { workerErrorMessage } from '../src/lib/workerError';
import { chip, idx, nonShippedChart, shippedTieMatrix } from './helpers';

/** In-memory KeyValueStore whose writes can be made to throw (quota). */
const mem = () => {
  const m = new Map<string, string>();
  const s = {
    failWrites: false,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => { if (s.failWrites) throw new Error('QuotaExceededError'); m.set(k, v); },
    removeItem: (k: string) => { m.delete(k); },
  };
  return s satisfies KeyValueStore;
};

describe('B-4 fix: solver EV margins (P-1)', () => {
  it('margins only with the option; pure strategies match the sign of the margin', () => {
    const g = chip(Array(6).fill(10));
    expect(solveMultiPushFold(shippedTieMatrix(), g).margins).toBeUndefined();
    const r = solveMultiPushFold(shippedTieMatrix(), g, { target: CHART_TARGET, maxIterations: 3000, margins: true });
    const m = r.margins!;
    expect(m.push.length).toBe(5);
    expect(m.call[0].length).toBe(6);
    expect(m.call[0][0].length).toBe(0); // j ≤ k: no decision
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
  // Non-shipped setups (6-max, BB ante 0.5bb, 0.55bb… 0.85bb): shipped ones are never stored (B-19).
  const charts: NashChart[] = Array.from({ length: STORED_CHARTS + 2 }, (_, i) => nonShippedChart(0.5 + i / 20));

  it('round-trips, keeps the most recent STORED_CHARTS, replaces a re-stored key', () => {
    const s = mem();
    for (const c of charts) storeChart(c, s);
    storeChart(charts[STORED_CHARTS + 1], s);
    const got = storedCharts(s);
    expect(JSON.parse(s.getItem(CHART_STORAGE_KEY)!).map((e: { key: string }) => e.key).sort()).toEqual(charts.slice(2).map(chartKey).sort());
    for (const c of charts.slice(2)) expect(got(chartKey(c))).toEqual(c);
    for (const c of charts.slice(0, 2)) expect(got(chartKey(c))).toBeUndefined();
  });

  it('does not show charts stored before the ranges with few bb were cut (B-136)', () => {
    const s = mem();
    storeChart(charts[0], s);
    const old = mem();
    old.setItem('gto.nashCharts.v2', s.getItem(CHART_STORAGE_KEY)!);
    expect(storedCharts(old)(chartKey(charts[0]))).toBeUndefined();
  });

  it('ignores storage errors and malformed / stale entries', () => {
    const s = mem();
    s.failWrites = true;
    expect(() => storeChart(charts[0], s)).not.toThrow();
    s.failWrites = false;
    s.setItem(CHART_STORAGE_KEY, '{not json');
    expect(storedCharts(s)(chartKey(charts[1]))).toBeUndefined();
    storeChart(charts[1], s);
    const list = JSON.parse(s.getItem(CHART_STORAGE_KEY)!);
    list.push({ key: 'x', file: { ...list[0].file, target: 0.002 } }, { key: '8|bb|0.7', file: list[0].file }, null);
    s.setItem(CHART_STORAGE_KEY, JSON.stringify(list));
    const got = storedCharts(s);
    expect(got(chartKey(charts[1]))).toEqual(charts[1]);
    expect(got('x')).toBeUndefined(); // stale (other target)
    expect(got('8|bb|0.7')).toBeUndefined(); // key does not match the chart
    expect(storedCharts(undefined)(chartKey(charts[1]))).toBeUndefined(); // no localStorage in node
  });
});

describe('B-4 fix: worker error text names the button of the view (T-2)', () => {
  it('default Giải, or the given action', () => {
    expect(workerErrorMessage('Failed to fetch dynamically imported module: x')).toMatch(/bấm "Giải";/);
    expect(workerErrorMessage('Failed to fetch dynamically imported module: x', 'Tải lại chart')).toMatch(/bấm "Tải lại chart";/);
    expect(workerErrorMessage('boom', 'Tính chart')).toBe('Lỗi khi giải: boom. Bấm "Tính chart".');
    expect(workerErrorMessage('boom', 'Tính chart')).not.toMatch(/"Giải"/);
  });
});
