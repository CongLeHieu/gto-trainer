import { describe, it, expect } from 'vitest';
import { readdirSync } from 'node:fs';
import {
  buildNashChart, CHART_EPS, CHART_GRID, CHART_MAX, CHART_MIN, CHART_PLUS, CHART_STEP, CHART_TARGET, chartFileName,
  chartFromSolves, chartGame, chartKey, chartRangeAt, chartRow, chartStackSolve, ChartRow, decodeChart, decodeChartFile, encodeChart, encodeChartFile,
  formatChartValue, formatRanges, isShipped, SHIPPED_SETUPS,
} from '../src/lib/nashChart';
import { solveMultiPushFold } from '../src/lib/pushfoldMulti';
import { rangePercent } from '../src/lib/hands';
import { N_CLASSES } from '../src/lib/pushfold';
import { loadShippedChart } from '../src/lib/shippedCharts';
import { idx, shippedChart, shippedChartFile, shippedTieMatrix } from './helpers';

const DIR = new URL('../src/lib/nash-charts/', import.meta.url);
const shipped = shippedChart;
const NO_ANTE = { type: 'none' as const, amount: 0 };

/** Margins of one class over a grid, other classes clearly out. */
const margins = (grid: number[], f: (s: number) => number, h = 0) => grid.map((s) => {
  const r = new Array<number>(N_CLASSES).fill(-1);
  r[h] = f(s);
  return r;
});

describe('nash chart: chart rows (EV margin classification, QA B-4 P-1 / P-2)', () => {
  const grid = [1, 1.5, 2, 2.5, 3];
  it('lowest unbroken stack with margin > −eps; 0 = not at the smallest stack; CHART_PLUS = every grid stack', () => {
    expect(chartRow(grid, margins(grid, (s) => (s <= 2 ? 1 : -1))).values[0]).toBe(2);
    expect(chartRow(grid, margins(grid, () => -CHART_EPS)).values[0]).toBe(0);
    expect(chartRow(grid, margins(grid, () => 0.5)).values[0]).toBe(CHART_PLUS);
    expect(chartRow(grid, margins(grid, () => 1)).islands).toEqual({});
    expect(chartRow(grid, margins(grid, () => 1)).mixed).toEqual([]);
  });

  it('≈ indifferent (|margin| < eps) counts as played and flags the cell when it is the boundary stack', () => {
    const r = chartRow(grid, margins(grid, (s) => (s <= 1.5 ? 1 : s === 2 ? -0.009 : -1), 4));
    expect(r.values[4]).toBe(2);
    expect(r.mixed).toEqual([4]);
    // Indifferent below the boundary but clearly in at it: not flagged.
    const r2 = chartRow(grid, margins(grid, (s) => (s === 1.5 ? 0.001 : s <= 2 ? 1 : -1), 4));
    expect(r2.values[4]).toBe(2);
    expect(r2.mixed).toEqual([]);
  });

  it('non-monotone class: the value is the lowest unbroken stack, the deeper played stacks are its ranges', () => {
    const r = chartRow(grid, margins(grid, (s) => (s === 1.5 ? -0.2 : 0.3), 7));
    expect(r.values[7]).toBe(1);
    expect(r.islands[7]).toEqual([[2, CHART_PLUS]]);
    expect(formatRanges(r.values[7], r.islands[7])).toBe(`≤1, 2–${CHART_MAX}+`);
    const r2 = chartRow(grid, margins(grid, (s) => (s === 1.5 || s === 2.5 ? 0.3 : -0.3), 9));
    expect(r2.values[9]).toBe(0);
    expect(r2.islands[9]).toEqual([[1.5, 1.5], [2.5, 2.5]]);
    expect(formatRanges(0, r2.islands[9])).toBe('1.5, 2.5');
  });

  it('display text', () => {
    expect(formatChartValue(0)).toBe('—');
    expect(formatChartValue(CHART_PLUS)).toBe(`${CHART_MAX}+`);
    expect(formatChartValue(12.5)).toBe('12.5');
    expect(formatChartValue(1)).toBe('1');
    expect(formatRanges(0)).toBe('—');
    // Regression: a range of only the last grid stack reads "20+", not "20–20+".
    expect(formatRanges(5, [[CHART_MAX, CHART_PLUS]])).toBe(`≤5, ${CHART_MAX}+`);
    expect(formatRanges(5, [[11.5, CHART_PLUS]])).toBe(`≤5, 11.5–${CHART_MAX}+`);
  });

  it('grid: 1..20bb step 0.5; charts are solved 10× tighter than the solver default', () => {
    expect(CHART_GRID[0]).toBe(CHART_MIN);
    expect(CHART_GRID[CHART_GRID.length - 1]).toBe(CHART_MAX);
    expect(CHART_GRID.length).toBe(39);
    expect(CHART_TARGET).toBeLessThanOrEqual(0.0002);
  });

  it('compact encoding round-trips', () => {
    const c = shipped('9|bb|1');
    expect(decodeChart(encodeChart(c))).toEqual(c);
    expect(decodeChartFile(encodeChartFile(c))).toEqual(c);
    expect(() => encodeChart({ ...c, push: [{ ...c.push[0], values: [99, ...c.push[0].values.slice(1)] }] })).toThrow();
  });
});

describe('nash chart: shipped charts (src/lib/nash-charts/*.json)', () => {
  it('every table size × no ante / BB ante 1bb / classic 12.5%, plus HU 10%; one file each, current method parameters', () => {
    const names = readdirSync(DIR).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort();
    expect(names).toEqual(SHIPPED_SETUPS.map(chartFileName).sort());
    expect(SHIPPED_SETUPS.length).toBe(16);
    for (const s of SHIPPED_SETUPS) {
      expect(isShipped(s)).toBe(true);
      const c = shipped(chartKey(s));
      expect(chartKey(c)).toBe(chartKey(s));
      expect(c.push.length).toBe(s.n - 1);
      expect(c.call.length).toBe(s.n - 1);
      for (const row of [...c.push, ...c.call.flat()]) {
        if (!row) continue;
        expect(row.values.length).toBe(N_CLASSES);
        for (const v of row.values) expect(v === 0 || CHART_GRID.includes(v) || v === CHART_PLUS).toBe(true);
      }
    }
    expect(isShipped({ n: 9, ante: { type: 'bb', amount: 0.5 } })).toBe(false);
  });

  it('a file built with another target / band is rejected (stale)', () => {
    const f = shippedChartFile(chartKey(SHIPPED_SETUPS[0]));
    expect(() => decodeChartFile({ ...f, target: 0.002 })).toThrow(/other parameters/);
    expect(() => decodeChartFile({ ...f, eps: 0.02 })).toThrow(/other parameters/);
  });

  it('the lazy loader finds every shipped setup', async () => {
    for (const s of SHIPPED_SETUPS) expect(chartKey(await loadShippedChart(s))).toBe(chartKey(s));
    await expect(loadShippedChart({ n: 9, ante: { type: 'bb', amount: 0.5 } })).rejects.toThrow();
  });

  it('AA is "20+" for every position, shove and every call, in every shipped chart', () => {
    for (const s of SHIPPED_SETUPS) {
      const c = shipped(chartKey(s));
      for (let k = 0; k < s.n - 1; k++) {
        expect(formatChartValue(c.push[k].values[idx('AA')])).toBe('20+');
        for (let j = k + 1; j < s.n; j++) expect(formatChartValue(c.call[k][j]!.values[idx('AA')])).toBe('20+');
      }
    }
  });

  it('later positions shove at least as deep on average; antes make the charts deeper', () => {
    const avg = (r: number[]) => r.reduce((a, b) => a + b, 0) / r.length;
    const bb = shipped('9|bb|1');
    expect(avg(bb.push[7].values)).toBeGreaterThan(avg(bb.push[4].values));
    expect(avg(bb.push[4].values)).toBeGreaterThan(avg(bb.push[0].values));
    const none = shipped('9|none|0');
    for (let k = 0; k < 8; k++) expect(avg(bb.push[k].values)).toBeGreaterThan(avg(none.push[k].values));
  });

  // The acceptance check against a solve 4× TIGHTER than the shipped one (QA B-4 P-1): at a sample stack S, a class the
  // chart plays at S (value ≥ S, or S inside one of its ranges) has margin > −eps there, the others ≤ −eps. Classes with
  // a chart edge within one grid step of S, and margins within 0.005bb of the band edge, are allowed either way; at most
  // 0.5% of the checked cells may still differ (the old frequency rule moved ~10% of the cells).
  const consistent = (key: string, stack: number) => {
    const c = shipped(key);
    const r = { margins: chartStackSolve(shippedTieMatrix(), c, stack, CHART_TARGET / 4) };
    const bad: string[] = [];
    let checked = 0;
    const near = (x: number) => x > 0 && Math.abs(x - stack) <= CHART_STEP + 1e-9;
    for (let k = 0; k < c.n - 1; k++) {
      const rows: [string, ChartRow, ArrayLike<number>][] = [[`push ${k}`, c.push[k], r.margins!.push[k]]];
      for (let j = k + 1; j < c.n; j++) rows.push([`call ${k}→${j}`, c.call[k][j]!, r.margins!.call[k][j]]);
      for (const [name, row, m] of rows) {
        for (let h = 0; h < N_CLASSES; h++) {
          const ranges = row.islands[h] ?? [];
          if (near(row.values[h]) || ranges.some(([a, b]) => near(a) || near(b)) || Math.abs(Math.abs(m[h]) - CHART_EPS) < 0.005) continue;
          checked++;
          const chartPlays = row.values[h] >= stack || ranges.some(([a, b]) => a <= stack && stack <= b);
          if (chartPlays !== m[h] > -CHART_EPS) bad.push(`${name} ${h}: ${row.values[h]} ${JSON.stringify(ranges)} vs margin ${m[h].toFixed(4)}`);
        }
      }
    }
    expect(bad.length, bad.slice(0, 5).join('; ')).toBeLessThanOrEqual(checked * 0.005);
    expect(checked).toBeGreaterThan((c.n - 1) * (c.n / 2 + 1) * 140);
  };
  it('9-max no ante: stable at 16bb (UTG A3s / 99 region) under a 4× tighter solve', () => consistent('9|none|0', 16), 30000);
  it('9-max BB ante: stable at 10bb under a 4× tighter solve', () => consistent('9|bb|1', 10), 30000);
  it('8-max no ante: stable at 4.5bb under a 4× tighter solve', () => consistent('8|none|0', 4.5), 30000);
  it('few bb: real widths, as many may call (B-136): 3bb UTG about 29 %, not 90 %, and 1bb reads like 2bb', () => {
    const c = shipped('8|bb|1'), w = (row: ChartRow, bb: number) => rangePercent(chartRangeAt(row, bb));
    expect(w(c.push[0], 3)).toBeGreaterThan(22);
    expect(w(c.push[0], 3)).toBeLessThan(36);
    expect(w(c.call[0][6]!, 3)).toBeLessThan(65);
    expect(chartRangeAt(c.push[0], 1)).toEqual(chartRangeAt(c.push[0], 2));
  });
  it('cut margins stay typed arrays: the chart worker transfers their buffers', () => {
    const r = chartStackSolve(shippedTieMatrix(), { n: 6, ante: { type: 'bb', amount: 0.5 } }, 3, 0.002);
    for (const x of [...r.push, ...r.call.flat()]) expect(x).toBeInstanceOf(Float64Array);
  });
  it('7-max classic ante: stable at 17bb under a 4× tighter solve', () => consistent('7|classic|0.125', 17), 30000);

  it('poker-critic boundary cells (9-max no ante UTG, 16bb): A3s is a shove, 99 is not (by margin, not by drifting frequency)', () => {
    const row = shipped('9|none|0').push[0];
    const plays = (h: string, s: number) => row.values[idx(h)] >= s || (row.islands[idx(h)] ?? []).some(([a, b]) => a <= s && s <= b);
    expect(plays('A3s', 16)).toBe(true);
    expect(plays('99', 16)).toBe(false);
  });
});

describe('nash chart: generation', () => {
  it('HU chart: published HU Nash landmarks (K2o ≈ 11–12bb, 72o ≈ 1.5bb)', () => {
    const c = shipped('2|none|0');
    expect(formatChartValue(c.push[0].values[idx('AA')])).toBe('20+');
    expect(Math.abs(c.push[0].values[idx('K2o')] - 11.8)).toBeLessThanOrEqual(1.5);
    expect(Math.abs(c.push[0].values[idx('72o')] - 1.6)).toBeLessThanOrEqual(0.6);
  });

  it('reports progress per grid stack, deterministic, matches the shipped chart at those stacks', () => {
    const grid = [6, 6.5, 7];
    const progress: number[] = [];
    const setup = { n: 6, ante: { type: 'bb' as const, amount: 1 } };
    const a = buildNashChart(shippedTieMatrix(), setup, { grid, onProgress: (d, t) => { progress.push(d); expect(t).toBe(3); } });
    expect(progress).toEqual([1, 2, 3]);
    expect(buildNashChart(shippedTieMatrix(), setup, { grid })).toEqual(a);
    // Same solves: a class played at 6–7bb here is played at 6–7bb in the shipped chart.
    const s = shipped(chartKey(setup));
    const plays = (r: ChartRow, h: number, x: number) => r.values[h] >= x || (r.islands[h] ?? []).some(([p, q]) => p <= x && x <= q);
    for (let k = 0; k < 5; k++) for (let h = 0; h < N_CLASSES; h++) {
      for (const x of [6, 6.5]) expect(plays(s.push[k], h, x)).toBe(plays(a.push[k], h, x));
    }
  });

  it('call charts for every caller after the opener (null before); same as chartFromSolves on the solver margins', () => {
    const setup = { n: 4, ante: NO_ANTE };
    const c = buildNashChart(shippedTieMatrix(), setup, { grid: [8] });
    expect(c.call.map((row) => row.map((r) => r !== null))).toEqual([
      [false, true, true, true], [false, false, true, true], [false, false, false, true],
    ]);
    const r = solveMultiPushFold(shippedTieMatrix(), chartGame(setup, 8), { target: CHART_TARGET, maxIterations: 3000, margins: true });
    expect(chartFromSolves(setup, [8], [r.margins!])).toEqual(c);
  });

  it('invalid setups throw the solver error', () => {
    expect(() => buildNashChart(shippedTieMatrix(), { n: 1, ante: NO_ANTE }, { grid: [5] })).toThrow(/2 đến 9/);
  });
});
