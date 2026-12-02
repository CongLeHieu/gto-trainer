// QA B-4 (tester): edge cases of the Nash chart lib and invariants of the shipped charts. Updated by the B-4 fixer for
// the EV-margin classification (P-1), lowest-unbroken values with ranges (P-2), every-caller charts (P-6), one file per
// setup, and the decode validation (R-5).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  buildNashChart, CHART_BINS, CHART_GRID, CHART_MAX, CHART_PLUS, chartColor, chartFileName, ChartFile, chartGame, chartKey,
  chartRow, ChartRow, decodeChart, decodeChartFile, EncodedChart, encodeChart, formatChartValue, isShipped, NashChart,
  SHIPPED_SETUPS,
} from '../src/lib/nashChart';
import { N_CLASSES } from '../src/lib/pushfold';
import { HAND_CLASSES } from '../src/lib/hands';
import { idx, shippedTieMatrix } from './helpers';

const raw = (key: string): ChartFile => {
  const s = SHIPPED_SETUPS.find((x) => chartKey(x) === key)!;
  return JSON.parse(readFileSync(new URL(`../src/lib/nash-charts/${chartFileName(s)}.json`, import.meta.url), 'utf8'));
};
const shipped = (key: string): NashChart => decodeChartFile(raw(key));
const row = (f: (h: number) => number) => Array.from({ length: N_CLASSES }, (_, h) => f(h));
/** Every chart row of a chart (shove rows, then every caller vs every opener). */
const rowsOf = (c: NashChart): ChartRow[] => [...c.push, ...c.call.flat().filter((r): r is ChartRow => r !== null)];

describe('B-4 nash chart: row / format / encoding edge cases', () => {
  it('a NaN margin counts as "not played"; a margin just above −eps counts as played (≈ indifferent)', () => {
    const grid = [1, 2, 3];
    const r = chartRow(grid, [row(() => -0.0099), row(() => NaN), row((h) => (h === 0 ? NaN : -1))]);
    expect(r.values[0]).toBe(1);
    expect(r.mixed.length).toBe(N_CLASSES);
    expect(r.islands).toEqual({});
  });

  it('a class only missing at the smallest grid stack has value 0 and its range; a gap in the middle splits it', () => {
    const grid = [1, 2, 3];
    const r = chartRow(grid, [row(() => -1), row(() => -1), row((h) => (h === 5 ? 1 : -1))]);
    expect(r.values[5]).toBe(0);
    expect(r.islands).toEqual({ 5: [[3, CHART_PLUS]] });
    const r2 = chartRow(grid, [row(() => 1), row(() => -1), row(() => 1)]);
    expect(r2.values[0]).toBe(1);
    expect(Object.keys(r2.islands).length).toBe(N_CLASSES);
  });

  it('formatChartValue: NaN / negative = "—", anything ≥ CHART_PLUS = "20+", half steps kept', () => {
    expect(formatChartValue(NaN)).toBe('—');
    expect(formatChartValue(-3)).toBe('—');
    expect(formatChartValue(CHART_PLUS + 7)).toBe(`${CHART_MAX}+`);
    expect(formatChartValue(CHART_MAX)).toBe(String(CHART_MAX));
    expect(formatChartValue(0.5)).toBe('0.5');
  });

  it('decodeChart rejects wrong lengths, unknown or out-of-range characters, bad row counts / ranges / mixed (R-5)', () => {
    const e = raw('8|bb|1').chart;
    const p0 = e.push[0];
    const withPush0 = (r: unknown): EncodedChart => ({ ...e, push: [r as EncodedChart['push'][0], ...e.push.slice(1)] });
    expect(() => decodeChart(withPush0({ ...p0, v: p0.v.slice(1) }))).toThrow(/169/);
    expect(() => decodeChart(withPush0({ ...p0, v: '!' + p0.v.slice(1) }))).toThrow(/bad chart character/);
    // 'z' decodes to 30.5 (> CHART_PLUS), '1' to 0.5 (< CHART_MIN): both rejected.
    expect(() => decodeChart(withPush0({ ...p0, v: 'z' + p0.v.slice(1) }))).toThrow(/bad chart character/);
    expect(() => decodeChart(withPush0({ ...p0, v: '1' + p0.v.slice(1) }))).toThrow(/bad chart character/);
    expect(() => decodeChart({ ...e, push: e.push.slice(1) })).toThrow(/row count/);
    expect(() => decodeChart({ ...e, call: e.call.map((r) => r.slice(1)) })).toThrow(/row count/);
    expect(() => decodeChart(withPush0({ ...p0, m: [169] }))).toThrow(/mixed/);
    expect(() => decodeChart(withPush0({ ...p0, i: { 0: [[3, 2]] } }))).toThrow(/ranges/);
    expect(() => decodeChart({ ...e, n: 12 })).toThrow(/table size/);
    const c = shipped('8|bb|1');
    expect(() => encodeChart({ ...c, push: [{ ...c.push[0], values: [-1, ...c.push[0].values.slice(1)] }] })).toThrow(/out of range/);
    // Not a multiple of the grid step: rejected instead of being rounded silently.
    expect(() => encodeChart({ ...c, push: [{ ...c.push[0], values: [3.25, ...c.push[0].values.slice(1)] }] })).toThrow(/out of range/);
  });

  it('chartColor: empty for 0 / NaN / negative, last bin for out-of-range values (no crash, R-5)', () => {
    expect(chartColor(0)).toBe('var(--cell)');
    expect(chartColor(NaN)).toBe('var(--cell)');
    expect(chartColor(-2)).toBe('var(--cell)');
    expect(chartColor(30.5)).toBe(CHART_BINS[CHART_BINS.length - 1].color);
    expect(chartColor(1)).toBe(CHART_BINS[0].color);
    expect(chartColor(CHART_PLUS)).toBe(CHART_BINS[CHART_BINS.length - 1].color);
  });

  it('chartGame copies the ante (no aliasing) and fills every seat with the stack', () => {
    const setup = { n: 7, ante: { type: 'classic' as const, amount: 0.1 } };
    const g = chartGame(setup, 4.5);
    expect(g.stacks).toEqual(Array(7).fill(4.5));
    g.ante.amount = 99;
    expect(setup.ante.amount).toBe(0.1);
  });

  it('chartKey distinguishes ante amounts; isShipped for the standard setups only', () => {
    expect(isShipped({ n: 9, ante: { type: 'bb', amount: 1 } })).toBe(true);
    expect(isShipped({ n: 9, ante: { type: 'bb', amount: 0.5 } })).toBe(false);
    expect(isShipped({ n: 6, ante: { type: 'bb', amount: 1 } })).toBe(true);
    expect(isShipped({ n: 7, ante: { type: 'classic', amount: 0.1 } })).toBe(false);
    expect(isShipped({ n: 2, ante: { type: 'classic', amount: 0.1 } })).toBe(true);
    expect(isShipped({ n: 8, ante: { type: 'classic', amount: 0.125 } })).toBe(true);
  });
});

describe('B-4 nash chart: shipped chart invariants', () => {
  const keys = SHIPPED_SETUPS.map(chartKey);

  it('values are grid stacks; mixed lists sorted / unique; ranges lie above the value, ordered and disjoint', () => {
    const allowed = new Set([0, ...CHART_GRID, CHART_PLUS]);
    for (const k of keys) {
      const c = shipped(k);
      expect(c.labels.length).toBe(c.n);
      for (const r of rowsOf(c)) {
        expect(r.values.every((v) => allowed.has(v))).toBe(true);
        expect([...r.mixed].sort((a, b) => a - b)).toEqual(r.mixed);
        expect(new Set(r.mixed).size).toBe(r.mixed.length);
        for (const h of r.mixed) expect(r.values[h]).toBeGreaterThan(0);
        for (const [hs, ranges] of Object.entries(r.islands)) {
          const h = Number(hs);
          expect(r.values[h]).toBeLessThan(CHART_PLUS);
          let prev = r.values[h];
          for (const [a, b] of ranges) {
            // At least one unplayed grid stack between two played ranges.
            expect(a).toBeGreaterThan(prev + 0.5 - 1e-9);
            expect(b).toBeGreaterThanOrEqual(a);
            prev = b;
          }
        }
      }
    }
  });

  it('pairs ordered AA ≥ KK ≥ … ≥ 22 and suited ≥ offsuit, up to one grid step at ≈ indifferent / non-monotone cells', () => {
    const PAIRS = ['AA', 'KK', 'QQ', 'JJ', 'TT', '99', '88', '77', '66', '55', '44', '33', '22'];
    const bad: string[] = [];
    let checked = 0;
    for (const k of keys) {
      for (const r of rowsOf(shipped(k))) {
        const soft = (h: number) => r.mixed.includes(h) || h in r.islands;
        const cmp = (hi: number, lo: number) => {
          checked++;
          const tol = soft(hi) || soft(lo) ? 0.5 : 0;
          if (r.values[hi] + tol < r.values[lo]) bad.push(`${k}: ${HAND_CLASSES[hi].label} ${r.values[hi]} < ${HAND_CLASSES[lo].label} ${r.values[lo]}`);
        };
        for (const h of HAND_CLASSES) if (h.label.endsWith('o')) cmp(idx(h.label.slice(0, 2) + 's'), h.index);
        for (let i = 1; i < PAIRS.length; i++) cmp(idx(PAIRS[i - 1]), idx(PAIRS[i]));
      }
    }
    expect(bad.length, bad.slice(0, 5).join('; ')).toBeLessThanOrEqual(checked * 0.002);
  });

  it('no ante / BB ante: 9-max opener k+1 is the same game as 8-max opener k (folded seats put nothing in the pot)', () => {
    for (const ante of ['none|0', 'bb|1']) {
      const nine = shipped(`9|${ante}`);
      const eight = shipped(`8|${ante}`);
      for (let k = 0; k < 7; k++) {
        expect(nine.push[k + 1]).toEqual(eight.push[k]);
        expect(nine.call[k + 1].slice(1)).toEqual(eight.call[k]);
      }
    }
  });

  it('classic ante: 9-max is NOT the 8-max chart shifted (each extra seat adds dead money)', () => {
    const nine = shipped('9|classic|0.125');
    const eight = shipped('8|classic|0.125');
    const total = (r: number[]) => r.reduce((a, v) => a + v, 0);
    expect(total(nine.push[1].values)).toBeGreaterThanOrEqual(total(eight.push[0].values));
    expect(nine.push[1].values).not.toEqual(eight.push[0].values);
  });

  it('the SB shoves wider than UTG in total, and the BB calls the SB wider than it calls UTG', () => {
    const total = (r: number[]) => r.reduce((a, v) => a + v, 0);
    for (const k of keys) {
      const c = shipped(k);
      if (c.n === 2) continue;
      expect(total(c.push[c.n - 2].values)).toBeGreaterThan(total(c.push[0].values));
      expect(total(c.call[c.n - 2][c.n - 1]!.values)).toBeGreaterThan(total(c.call[0][c.n - 1]!.values));
    }
  });

  it('caller charts (P-6): SB vs BTN and BTN vs CO exist; the BB calls a BTN shove wider than the SB does', () => {
    const total = (r: number[]) => r.reduce((a, v) => a + v, 0);
    const c = shipped('9|bb|1');
    const [co, btn, sb, bb] = [5, 6, 7, 8];
    expect(c.labels[btn]).toBe('BTN');
    expect(c.call[btn][sb]!.values[idx('AA')]).toBe(CHART_PLUS);
    expect(c.call[co][btn]!.values[idx('AA')]).toBe(CHART_PLUS);
    // The SB still has the BB behind (and posted less): it calls tighter than the BB.
    expect(total(c.call[btn][bb]!.values)).toBeGreaterThan(total(c.call[btn][sb]!.values));
  });
});

describe('B-4 nash chart: small on-demand setups', () => {
  it('7-max classic 10% on a 2-point grid: 6 openers, labels, AA always, 72o never at 15bb', () => {
    const c = buildNashChart(shippedTieMatrix(), { n: 7, ante: { type: 'classic', amount: 0.1 } }, { grid: [14, 15] });
    expect(c.labels).toEqual(['UTG', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB']);
    expect(c.push.length).toBe(6);
    for (let k = 0; k < 6; k++) {
      expect(c.push[k].values[idx('AA')]).toBe(CHART_PLUS);
      expect(c.call[k][6]!.values[idx('AA')]).toBe(CHART_PLUS);
    }
    expect(c.push[0].values[idx('72o')]).toBe(0);
  });

  it('heads-up: labels SB/BB, one opener, one caller', () => {
    const c = buildNashChart(shippedTieMatrix(), { n: 2, ante: { type: 'none', amount: 0 } }, { grid: [10] });
    expect(c.labels).toEqual(['SB', 'BB']);
    expect(c.push.length).toBe(1);
    expect(c.call).toEqual([[null, c.call[0][1]]]);
  });
});
