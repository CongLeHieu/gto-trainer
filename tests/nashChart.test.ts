import { describe, it, expect } from 'vitest';
import {
  buildNashChart, CHART_GRID, CHART_MAX, CHART_MIN, CHART_PLUS, CHART_STEP, CHART_THRESHOLD, chartFromSolves, chartGame,
  chartKey, ChartFile, chartRow, decodeChart, encodeChart, formatChartValue, isShipped, NashChart, SHIPPED_SETUPS,
} from '../src/lib/nashChart';
import { solveMultiPushFold } from '../src/lib/pushfoldMulti';
import { solvePushFold, N_CLASSES } from '../src/lib/pushfold';
import chartData from '../src/lib/nash-charts.json';
import { idx, shippedMatrix, shippedTieMatrix } from './helpers';

const file = chartData as ChartFile;
const shipped = (key: string): NashChart => decodeChart(file.charts[key]);
const NO_ANTE = { type: 'none' as const, amount: 0 };

/** Frequencies of one class over a grid, other classes 0. */
const freqs = (grid: number[], f: (s: number) => number, h = 0) => grid.map((s) => {
  const r = new Array<number>(N_CLASSES).fill(0);
  r[h] = f(s);
  return r;
});

describe('nash chart: chart rows', () => {
  const grid = [1, 1.5, 2, 2.5, 3];
  it('largest grid stack with freq ≥ 0.5; 0 = never; CHART_PLUS = every grid stack', () => {
    expect(chartRow(grid, freqs(grid, (s) => (s <= 2 ? 1 : 0))).values[0]).toBe(2);
    expect(chartRow(grid, freqs(grid, () => 0.49)).values[0]).toBe(0);
    expect(chartRow(grid, freqs(grid, () => CHART_THRESHOLD)).values[0]).toBe(CHART_PLUS);
    expect(chartRow(grid, freqs(grid, () => 1)).gaps).toEqual([]);
  });

  it('non-monotone class: reports the largest stack and is flagged', () => {
    const r = chartRow(grid, freqs(grid, (s) => (s === 1.5 ? 0.2 : s <= 2.5 ? 0.9 : 0), 7));
    expect(r.values[7]).toBe(2.5);
    expect(r.gaps).toEqual([7]);
  });

  it('display text', () => {
    expect(formatChartValue(0)).toBe('—');
    expect(formatChartValue(CHART_PLUS)).toBe(`${CHART_MAX}+`);
    expect(formatChartValue(12.5)).toBe('12.5');
    expect(formatChartValue(1)).toBe('1');
  });

  it('grid: 1..20bb step 0.5', () => {
    expect(CHART_GRID[0]).toBe(CHART_MIN);
    expect(CHART_GRID[CHART_GRID.length - 1]).toBe(CHART_MAX);
    expect(CHART_GRID.length).toBe(39);
  });

  it('compact encoding round-trips (values quantised to 0.5bb)', () => {
    const c = shipped('9|bb|1');
    expect(decodeChart(encodeChart(c))).toEqual(c);
    expect(() => encodeChart({ ...c, push: [[99, ...c.push[0].slice(1)]] })).toThrow();
  });
});

describe('nash chart: shipped charts (nash-charts.json)', () => {
  it('9-max and 8-max × no ante / BB ante 1bb / classic 12.5%, built on the current grid', () => {
    expect(file.grid).toEqual({ min: CHART_MIN, max: CHART_MAX, step: CHART_STEP });
    expect(file.threshold).toBe(CHART_THRESHOLD);
    expect(Object.keys(file.charts).sort()).toEqual(SHIPPED_SETUPS.map(chartKey).sort());
    for (const s of SHIPPED_SETUPS) {
      expect(isShipped(s)).toBe(true);
      const c = shipped(chartKey(s));
      expect(c.n).toBe(s.n);
      expect(c.push.length).toBe(s.n - 1);
      expect(c.call.length).toBe(s.n - 1);
      for (const row of [...c.push, ...c.call]) {
        expect(row.length).toBe(N_CLASSES);
        for (const v of row) expect(v === 0 || CHART_GRID.includes(v) || v === CHART_PLUS).toBe(true);
      }
    }
    expect(isShipped({ n: 6, ante: NO_ANTE })).toBe(false);
    expect(isShipped({ n: 9, ante: { type: 'bb', amount: 0.5 } })).toBe(false);
  });

  it('AA is "20+" for every position, shove and BB call, in every shipped chart', () => {
    for (const s of SHIPPED_SETUPS) {
      const c = shipped(chartKey(s));
      for (let k = 0; k < s.n - 1; k++) {
        expect(formatChartValue(c.push[k][idx('AA')])).toBe('20+');
        expect(formatChartValue(c.call[k][idx('AA')])).toBe('20+');
      }
    }
  });

  it('later positions shove at least as deep on average; antes make the charts deeper', () => {
    const avg = (r: number[]) => r.reduce((a, b) => a + b, 0) / r.length;
    const bb = shipped('9|bb|1');
    expect(avg(bb.push[7])).toBeGreaterThan(avg(bb.push[4]));
    expect(avg(bb.push[4])).toBeGreaterThan(avg(bb.push[0]));
    const none = shipped('9|none|0');
    for (let k = 0; k < 8; k++) expect(avg(bb.push[k])).toBeGreaterThan(avg(none.push[k]));
  });

  // The acceptance check: at a sample stack S, a class with chart value ≥ S is shoved (called) by a direct solve with
  // freq ≥ 0.5, one with value < S is not. Non-monotone (flagged) classes are excluded; classes the solver mixes
  // within ±0.05 of the threshold are allowed either way (grid / convergence tolerance).
  const consistent = (key: string, stack: number) => {
    const c = shipped(key);
    const r = solveMultiPushFold(shippedTieMatrix(), chartGame(c, stack), { target: file.target });
    const bad: string[] = [];
    let checked = 0;
    for (let k = 0; k < c.n - 1; k++) {
      const rows: [number[], number[], number[]][] = [[c.push[k], r.push[k], c.pushGaps[k]], [c.call[k], r.call[k][c.n - 1], c.callGaps[k]]];
      rows.forEach(([chart, freq, gaps], which) => {
        for (let h = 0; h < N_CLASSES; h++) {
          if (gaps.includes(h) || Math.abs(freq[h] - CHART_THRESHOLD) < 0.05) continue;
          checked++;
          if ((chart[h] >= stack) !== (freq[h] >= CHART_THRESHOLD)) bad.push(`${which ? 'call' : 'push'} ${k} ${h}: ${chart[h]} vs ${freq[h]}`);
        }
      });
    }
    expect(bad).toEqual([]);
    expect(checked).toBeGreaterThan((c.n - 1) * 2 * 160);
  };
  it('9-max BB ante: consistent with a direct solve at 10bb', () => consistent('9|bb|1', 10));
  it('8-max no ante: consistent with a direct solve at 4.5bb', () => consistent('8|none|0', 4.5));
  it('9-max classic ante: consistent with a direct solve at 17bb', () => consistent('9|classic|0.125', 17));
});

describe('nash chart: generation', () => {
  it('HU chart from the multiway solver matches the HU solver (chipEV, no ante)', () => {
    const grid = Array.from({ length: 20 }, (_, i) => i + 1);
    const setup = { n: 2, ante: NO_ANTE };
    const multi = buildNashChart(shippedTieMatrix(), setup, { grid });
    const m = shippedMatrix();
    const hu = chartFromSolves(setup, grid, grid.map((s) => {
      const r = solvePushFold(m, s, 1000);
      return { push: [r.push], bbCall: [r.call] };
    }));
    expect(formatChartValue(multi.push[0][idx('AA')])).toBe('20+');
    for (const kind of ['push', 'call'] as const) {
      const d = multi[kind][0].map((v, h) => Math.abs(v - hu[kind][0][h]));
      // Same value for ≥ 88% of the classes, within one grid step (1bb) for ≥ 95%, never more than 3bb apart (the HU
      // solver's fictitious play mixes boundary hands near 0.5, and HU has a few non-monotone hands like 64s / K3s).
      expect(d.filter((x) => x === 0).length).toBeGreaterThanOrEqual(0.88 * N_CLASSES);
      expect(d.filter((x) => x <= 1).length).toBeGreaterThanOrEqual(0.95 * N_CLASSES);
      expect(Math.max(...d)).toBeLessThanOrEqual(3);
    }
  });

  it('reports progress per grid stack, deterministic, matches the shipped chart at those stacks', () => {
    const grid = [6, 6.5, 7];
    const progress: number[] = [];
    const setup = { n: 8, ante: { type: 'bb' as const, amount: 1 } };
    const a = buildNashChart(shippedTieMatrix(), setup, { grid, onProgress: (d, t) => { progress.push(d); expect(t).toBe(3); } });
    expect(progress).toEqual([1, 2, 3]);
    expect(buildNashChart(shippedTieMatrix(), setup, { grid })).toEqual(a);
    // A class shoved at 7bb (the last point of this grid) has a shipped value ≥ 7bb.
    const s = shipped(chartKey(setup));
    for (let k = 0; k < 7; k++) for (let h = 0; h < N_CLASSES; h++) {
      if (a.push[k][h] === CHART_PLUS) expect(s.push[k][h]).toBeGreaterThanOrEqual(7);
    }
  });

  it('invalid setups throw the solver error', () => {
    expect(() => buildNashChart(shippedTieMatrix(), { n: 1, ante: NO_ANTE }, { grid: [5] })).toThrow(/2 đến 9/);
  });
});
