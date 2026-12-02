// QA B-4 (tester): edge cases of the Nash chart lib and invariants of the shipped charts.
import { describe, it, expect } from 'vitest';
import {
  buildNashChart, CHART_GRID, CHART_MAX, CHART_PLUS, chartGame, chartKey, ChartFile, chartRow, decodeChart, encodeChart,
  formatChartValue, isShipped, NashChart, SHIPPED_SETUPS,
} from '../src/lib/nashChart';
import { N_CLASSES } from '../src/lib/pushfold';
import { HAND_CLASSES } from '../src/lib/hands';
import chartData from '../src/lib/nash-charts.json';
import { idx, shippedTieMatrix } from './helpers';

const file = chartData as ChartFile;
const shipped = (key: string): NashChart => decodeChart(file.charts[key]);
const row = (f: (h: number) => number) => Array.from({ length: N_CLASSES }, (_, h) => f(h));

describe('B-4 nash chart: row / format / encoding edge cases', () => {
  it('a NaN frequency counts as "not played"; exactly the threshold counts as played', () => {
    const grid = [1, 2, 3];
    const r = chartRow(grid, [row(() => 0.5), row(() => NaN), row((h) => (h === 0 ? NaN : 0))]);
    expect(r.values[0]).toBe(1);
    expect(r.gaps).toEqual([]);
  });

  it('a class only missing at the smallest grid stack is flagged; played at the top only is CHART_PLUS and flagged', () => {
    const grid = [1, 2, 3];
    const r = chartRow(grid, [row(() => 0), row(() => 0), row((h) => (h === 5 ? 1 : 0))]);
    expect(r.values[5]).toBe(CHART_PLUS);
    expect(r.gaps).toEqual([5]);
    const r2 = chartRow(grid, [row(() => 0.1), row(() => 0.9), row(() => 0.1)]);
    expect(r2.values[0]).toBe(2);
    expect(r2.gaps.length).toBe(N_CLASSES);
  });

  it('formatChartValue: NaN / negative = "—", anything ≥ CHART_PLUS = "20+", half steps kept', () => {
    expect(formatChartValue(NaN)).toBe('—');
    expect(formatChartValue(-3)).toBe('—');
    expect(formatChartValue(CHART_PLUS + 7)).toBe(`${CHART_MAX}+`);
    expect(formatChartValue(CHART_MAX)).toBe(String(CHART_MAX));
    expect(formatChartValue(0.5)).toBe('0.5');
  });

  it('decodeChart rejects rows of the wrong length and unknown characters; encodeChart rejects negative values', () => {
    const e = file.charts['8|bb|1'];
    expect(() => decodeChart({ ...e, push: [e.push[0].slice(1)] })).toThrow(/169/);
    expect(() => decodeChart({ ...e, push: ['!' + e.push[0].slice(1)] })).toThrow(/bad chart character/);
    const c = shipped('8|bb|1');
    expect(() => encodeChart({ ...c, push: [[-1, ...c.push[0].slice(1)]] })).toThrow(/out of range/);
  });

  it('chartGame copies the ante (no aliasing) and fills every seat with the stack', () => {
    const setup = { n: 7, ante: { type: 'classic' as const, amount: 0.1 } };
    const g = chartGame(setup, 4.5);
    expect(g.stacks).toEqual(Array(7).fill(4.5));
    g.ante.amount = 99;
    expect(setup.ante.amount).toBe(0.1);
  });

  it('chartKey distinguishes ante amounts; isShipped only for the six standard setups', () => {
    expect(SHIPPED_SETUPS.map(chartKey).sort()).toEqual(Object.keys(file.charts).sort());
    expect(isShipped({ n: 9, ante: { type: 'bb', amount: 1 } })).toBe(true);
    expect(isShipped({ n: 9, ante: { type: 'bb', amount: 0.5 } })).toBe(false);
    expect(isShipped({ n: 6, ante: { type: 'bb', amount: 1 } })).toBe(false);
    expect(isShipped({ n: 8, ante: { type: 'classic', amount: 0.125 } })).toBe(true);
  });
});

describe('B-4 nash chart: shipped chart invariants', () => {
  const keys = Object.keys(file.charts);

  it('values are grid stacks (0, 1..20 step 0.5, or CHART_PLUS); gap lists are sorted, unique, valid, non-zero classes', () => {
    const allowed = new Set([0, ...CHART_GRID, CHART_PLUS]);
    for (const k of keys) {
      const c = shipped(k);
      expect(c.labels.length).toBe(c.n);
      expect(c.push.length).toBe(c.n - 1);
      expect(c.call.length).toBe(c.n - 1);
      for (const kind of ['push', 'call'] as const) {
        const gaps = kind === 'push' ? c.pushGaps : c.callGaps;
        c[kind].forEach((r, o) => {
          expect(r.every((v) => allowed.has(v))).toBe(true);
          const g = gaps[o];
          expect([...g].sort((a, b) => a - b)).toEqual(g);
          expect(new Set(g).size).toBe(g.length);
          // A flagged class is played at some stack above a stack where it is not: never 0, never at the grid minimum.
          for (const h of g) { expect(h).toBeGreaterThanOrEqual(0); expect(h).toBeLessThan(N_CLASSES); expect(r[h]).toBeGreaterThan(CHART_GRID[0]); }
        });
      }
    }
  });

  it('suited ≥ offsuit for the same ranks and pairs ordered AA ≥ KK ≥ … ≥ 22, shove and call, every chart', () => {
    const PAIRS = ['AA', 'KK', 'QQ', 'JJ', 'TT', '99', '88', '77', '66', '55', '44', '33', '22'];
    for (const k of keys) {
      const c = shipped(k);
      for (const r of [...c.push, ...c.call]) {
        for (const h of HAND_CLASSES) if (h.label.endsWith('o')) expect(r[idx(h.label.slice(0, 2) + 's')]).toBeGreaterThanOrEqual(r[h.index]);
        for (let i = 1; i < PAIRS.length; i++) expect(r[idx(PAIRS[i])]).toBeLessThanOrEqual(r[idx(PAIRS[i - 1])]);
      }
    }
  });

  it('no ante / BB ante: 9-max opener k+1 is the same game as 8-max opener k (folded seats put nothing in the pot)', () => {
    for (const ante of ['none|0', 'bb|1']) {
      const nine = shipped(`9|${ante}`);
      const eight = shipped(`8|${ante}`);
      for (let k = 0; k < 7; k++) {
        expect(nine.push[k + 1]).toEqual(eight.push[k]);
        expect(nine.call[k + 1]).toEqual(eight.call[k]);
        expect(nine.pushGaps[k + 1]).toEqual(eight.pushGaps[k]);
      }
    }
  });

  it('classic ante: 9-max is NOT the 8-max chart shifted (each extra seat adds dead money)', () => {
    const nine = shipped('9|classic|0.125');
    const eight = shipped('8|classic|0.125');
    const total = (r: number[]) => r.reduce((a, v) => a + v, 0);
    // More dead money per seat count → the 9-max UTG+1 shoves at least as deep in total as the 8-max UTG.
    expect(total(nine.push[1])).toBeGreaterThanOrEqual(total(eight.push[0]));
    expect(nine.push[1]).not.toEqual(eight.push[0]);
  });

  it('the SB shoves wider than UTG in total, and the BB calls the SB wider than it calls UTG', () => {
    const total = (r: number[]) => r.reduce((a, v) => a + v, 0);
    for (const k of keys) {
      const c = shipped(k);
      expect(total(c.push[c.n - 2])).toBeGreaterThan(total(c.push[0]));
      expect(total(c.call[c.n - 2])).toBeGreaterThan(total(c.call[0]));
    }
  });
});

describe('B-4 nash chart: on-demand setups', () => {
  it('7-max classic 10% on a 2-point grid: 6 openers, labels, AA always, 72o never at 15bb', () => {
    const c = buildNashChart(shippedTieMatrix(), { n: 7, ante: { type: 'classic', amount: 0.1 } }, { grid: [14, 15] });
    expect(c.labels).toEqual(['UTG', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB']);
    expect(c.push.length).toBe(6);
    for (let k = 0; k < 6; k++) {
      expect(c.push[k][idx('AA')]).toBe(CHART_PLUS);
      expect(c.call[k][idx('AA')]).toBe(CHART_PLUS);
    }
    expect(c.push[0][idx('72o')]).toBe(0);
  });

  it('heads-up: labels SB/BB, one opener', () => {
    const c = buildNashChart(shippedTieMatrix(), { n: 2, ante: { type: 'none', amount: 0 } }, { grid: [10] });
    expect(c.labels).toEqual(['SB', 'BB']);
    expect(c.push.length).toBe(1);
    expect(c.call.length).toBe(1);
  });
});
