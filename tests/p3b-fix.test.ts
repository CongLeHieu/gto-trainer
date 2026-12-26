// QA P3-1b fixes (B-43): waiting state of computeLatest (R-3), Study helpers (P-5 / P-7 / R-7 / R-9), prefetch order
// (perf F-3), the solver's sliver purification (P-4) and the shown EVs with best-response continuations (P-3).
// Grid-file, loader and format regressions (R-1 / R-2 / R-4 / R-5 / R-6 / T-4 / T-6) are in p3-grid.test.ts and
// p3b-edge.test.ts.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  evaluatePreflopProfile, PREFLOP_DISPLAY_EPS, PREFLOP_SEAT_NODES, PREFLOP_SLIVER_EV, PREFLOP_SLIVER_FREQ, PREFLOP_TARGET, PreflopGame,
  PreflopNodeSolution, PreflopOpenerResult, PreflopProfile, resultProfile, solvePreflopOpener,
} from '../src/lib/preflop';
import { PF_GRID } from '../src/lib/preflopGrid';
import { prefetchOrder } from '../src/lib/preflopService';
import { narrowRangeText, otherStackHint, PF_NARROW_RANGE, PF_QUICK_STACKS, pctRow, preflopReport } from '../src/lib/preflopStudy';
import { m } from './helpers';

/** Minimal Worker stand-in (as tests/p3-simplify.test.ts). */
class FakeWorker {
  static all: FakeWorker[] = [];
  posted: { id: number; [k: string]: unknown }[] = [];
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: unknown = null;
  onmessageerror: unknown = null;
  constructor() { FakeWorker.all.push(this); }
  postMessage(msg: { id: number }) { this.posted.push(msg); }
  terminate() { /* nothing to stop */ }
  reply(data: unknown) { this.onmessage!({ data }); }
}

describe('computeLatest onStart (R-3 / T-2: "waiting" vs "sent to the worker")', () => {
  beforeAll(() => { vi.stubGlobal('Worker', FakeWorker); });
  afterAll(() => { vi.unstubAllGlobals(); });
  it('fires at once on an idle channel, and only when a waiting call is sent', async () => {
    const { computeLatest } = await import('../src/lib/compute');
    const req = { kind: 'icm', stacks: [1, 2], payouts: [1], others: [] } as never;
    const started: string[] = [];
    computeLatest('t-p3b-start', req, () => undefined, { onStart: () => started.push('a') });
    expect(started).toEqual(['a']);
    computeLatest('t-p3b-start', req, () => undefined, { onStart: () => started.push('b') });
    expect(started).toEqual(['a']); // b waits behind a
    const w = FakeWorker.all[FakeWorker.all.length - 1];
    w.reply({ id: w.posted[0].id, result: 1 });
    await new Promise((r) => setTimeout(r, 0));
    expect(started).toEqual(['a', 'b']);
  });
});

describe('Study helpers', () => {
  it('P-7 pctRow: whole percentages summing to 100; a 0.5% step reads 1%, not 0', () => {
    expect(pctRow([0.995, 0.005])).toEqual([99, 1]);
    expect(pctRow([0.005, 0.995])).toEqual([1, 99]);
    expect(pctRow([0.875, 0.125])).toEqual([87, 13]);
    expect(pctRow([0.335, 0.33, 0.335])).toEqual([34, 33, 33]);
    expect(pctRow([1, 0, 0])).toEqual([100, 0, 0]);
    expect(pctRow([0.998, 0.002])).toEqual([100, 0]); // a live 0.2%: shown as "<1%" by the grid
    // .5 / .5 ties go to the smaller frequency despite float noise (14.5 × 100 / 100 → 14.4999…).
    expect(pctRow([0.145, 0.855])).toEqual([15, 85]);
    expect(pctRow([0, 0.855, 0.145])).toEqual([0, 85, 15]);
    expect(pctRow([0.445, 0.555])).toEqual([45, 55]);
    for (let a = 1; a < 200; a += 2) {
      if (a === 100) continue;
      const row = pctRow([a / 200, (200 - a) / 200]);
      const small = a < 100 ? 0 : 1;
      expect(row[small]).toBe(Math.ceil(Math.min(a, 200 - a) / 2));
    }
    for (let a = 0; a <= 200; a++) for (let b = 0; a + b <= 200; b += 7) {
      const row = pctRow([a / 200, b / 200, (200 - a - b) / 200]);
      expect(row.reduce((x, y) => x + y, 0)).toBe(100);
    }
  });
  it('R-7 otherStackHint: a grid stack points to its button; out of range / fractions get the range; valid or empty: none', () => {
    expect(otherStackHint('25')).toBe('25bb có dữ liệu tính sẵn — chọn nút 25.');
    expect(otherStackHint('14')).toBe('Nhập stack nguyên từ 15 đến 60bb.');
    expect(otherStackHint('27.5')).toBe('Nhập stack nguyên từ 15 đến 60bb.');
    for (const s of ['', ' ', '27', '59']) expect(otherStackHint(s)).toBeNull();
  });
  it('R-9: the quick stacks are the grid stacks (one list)', () => expect(PF_QUICK_STACKS).toBe(PF_GRID.stacks));
  it('perf F-3: prefetch order is nearest stack first (ties: the smaller)', () => {
    expect(prefetchOrder(25)).toEqual([20, 30, 15, 40, 50, 60]);
    expect(prefetchOrder(15)).toEqual([20, 25, 30, 40, 50, 60]);
    expect(prefetchOrder(60)).toEqual([50, 40, 30, 25, 20, 15]);
  });
});

const BB = { type: 'bb' as const, amount: 1 }, NONE = { type: 'none' as const, amount: 0 };
const nodesOf = (r: PreflopOpenerResult) => [r.open, ...PREFLOP_SEAT_NODES.flatMap((key) => r[key])].filter((s): s is PreflopNodeSolution => s !== null);

describe('P-5: facing nodes with a narrow or rare opener range carry the "range rất hẹp" note', () => {
  it('8-max BB ante 40bb: the CO open-jam range is narrow or rare; his raise range is not', () => {
    const r = solvePreflopOpener(m, { n: 8, stackBb: 40, ante: BB, openBb: 2 }, 4);
    const jam = preflopReport(r, { kind: 'vsJam', hero: 7, opener: 4 });
    const raise = preflopReport(r, { kind: 'vsRaise', hero: 7, opener: 4 });
    expect(jam.openerFreq).toBeLessThan(PF_NARROW_RANGE);
    expect([jam.rare, jam.narrow]).toEqual([jam.openerFreq < 0.001, jam.openerFreq >= 0.001]);
    expect(raise.narrow).toBe(false);
    expect(preflopReport(r, { kind: 'rfi', hero: 4, opener: 4 }).narrow).toBe(false);
    expect(narrowRangeText('SB', 0.0122)).toBe('Range của SB rất hẹp (1.2% tay) — EV ở đây nhạy với làm tròn / hội tụ (±0.4bb); xem tần suất hơn là EV.');
  }, 90000);
});

const toProfile = (r: PreflopOpenerResult): PreflopProfile => {
  const p = { open: r.open.freq.map((f) => Float64Array.from(f)), calls: resultProfile(r).calls } as unknown as PreflopProfile; // B-10: filled below (cast via unknown)
  for (const key of PREFLOP_SEAT_NODES) p[key] = r[key].map((s) => (s ? s.freq.map((f) => Float64Array.from(f)) : null));
  return p;
};
const brRows = (s: PreflopNodeSolution) => {
  const rows = s.freq.map(() => new Float64Array(169));
  for (let h = 0; h < 169; h++) { let b = 0; for (let a = 1; a < s.ev.length; a++) if (s.ev[a][h] > s.ev[b][h]) b = a; rows[b][h] = 1; }
  return rows;
};

describe('P-4 / P-3: published strategies and shown EVs of live solves', () => {
  const cases: [string, PreflopGame, number][] = [
    ['9-max no ante 40bb UTG', { n: 9, stackBb: 40, ante: NONE, openBb: 2 }, 0],
    ['9-max BB ante 20bb open 2.5 UTG', { n: 9, stackBb: 20, ante: BB, openBb: 2.5 }, 0],
  ];
  let checked = 0; // over both cases: a cleaned-up strategy may have no such class
  for (const [label, g, k] of cases) {
    it(`${label}: no sliver (< 1% on an action > 0.05bb below the best); open-raise EVs below 2% own reach = best-response continuation`, () => {
      const r = solvePreflopOpener(m, g, k);
      expect(r.converged).toBe(true);
      expect(r.exploitability).toBeLessThanOrEqual(PREFLOP_TARGET);
      let slivers = 0;
      for (const s of nodesOf(r)) {
        for (let h = 0; h < 169; h++) {
          const best = Math.max(...s.ev.map((e) => e[h]));
          s.freq.forEach((f, a) => { if (f[h] > 0 && f[h] < PREFLOP_SLIVER_FREQ && s.ev[a][h] < best - PREFLOP_SLIVER_EV) slivers++; });
        }
      }
      expect(slivers).toBe(0);
      // The EV of raising with the best continuation (the opener's later rows as best responses, the rest as given).
      const meta = { iterations: r.iterations, target: r.target };
      const pO = toProfile(r);
      for (let j = k + 1; j < g.n; j++) {
        if (r.vs3bet[j]) pO.vs3bet[j] = brRows(r.vs3bet[j]!);
        if (r.vsResponderJam[j]) pO.vsResponderJam[j] = brRows(r.vsResponderJam[j]!);
      }
      const rO = evaluatePreflopProfile(m, g, k, pO, null, meta);
      const a = r.open.actions.indexOf('raise');
      for (let h = 0; h < 169; h++) {
        const f = r.open.freq[a][h];
        if (!(f >= 0.005 && f < PREFLOP_DISPLAY_EPS)) continue;
        expect(Math.abs(rO.open.ev[a][h] - r.open.ev[a][h])).toBeLessThanOrEqual(0.005);
        checked++;
      }
      if (label === cases[cases.length - 1][0]) expect(checked).toBeGreaterThan(0);
    }, 90000);
  }
  it('9-max no ante 40bb UTG: vs-raise EVs below 2% own 3-bet = best-response vs 4-bet continuation against the opener\'s own strategy', () => {
    const g: PreflopGame = { n: 9, stackBb: 40, ante: NONE, openBb: 2 };
    const r = solvePreflopOpener(m, g, 0);
    // The responders' vs 4-bet rows as best responses to the published opener (not to the opener's display fill).
    const pR = toProfile(r);
    for (let j = 1; j < g.n; j++) if (r.vs4bet[j]) pR.vs4bet[j] = brRows(r.vs4bet[j]!);
    const rR = evaluatePreflopProfile(m, g, 0, pR, null, { iterations: r.iterations, target: r.target });
    let checked = 0;
    for (let j = 1; j < g.n; j++) {
      const s = r.vsRaise[j], t = rR.vsRaise[j];
      if (!s || !t || !r.vs4bet[j]) continue;
      const a = s.actions.indexOf('raise');
      for (let h = 0; h < 169; h++) {
        const f = s.freq[a][h];
        if (!(f >= 0.005 && f < PREFLOP_DISPLAY_EPS)) continue;
        expect(Math.abs(t.ev[a][h] - s.ev[a][h])).toBeLessThanOrEqual(0.005);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(0);
  }, 90000);
});
