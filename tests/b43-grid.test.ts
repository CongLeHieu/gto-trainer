// B-43: shipped preflop grid (src/lib/preflopGrid.ts, shippedPreflop.ts, src/lib/preflop-charts/*.json; PREFLOP.md §8).
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { PreflopGame, solvePreflopOpener } from '../src/lib/preflop';
import {
  checkGridFile, decodeOpener, encodeOpener, freqsOf, GridFile, gridFileName, gridGames, gridSource, GRID_QUANT, GRID_TARGET,
  quantizeRow, shiftFreqs,
} from '../src/lib/preflopGrid';
import { isShippedPreflop, loadShippedPreflop } from '../src/lib/shippedPreflop';
import { m } from './helpers';

const DIR = new URL('../src/lib/preflop-charts/', import.meta.url);
const BB = { type: 'bb' as const, amount: 1 };
const CLASSIC = { type: 'classic' as const, amount: 0.125 };
const game = (n: number, stackBb: number, ante = BB, openBb = 2): PreflopGame => ({ n, stackBb, ante, openBb });
const readFile = (name: string): GridFile => JSON.parse(readFileSync(new URL(`${name}.json`, DIR), 'utf8'));
const maxDiff = (a: ArrayLike<number>, b: ArrayLike<number>, keep: (h: number) => boolean = () => true) => {
  let d = 0;
  for (let h = 0; h < a.length; h++) if (keep(h)) d = Math.max(d, Math.abs(a[h] - b[h]));
  return d;
};

describe('B-43 grid: quantization', () => {
  it('largest remainder: integers sum to GRID_QUANT, each within 1 step of the exact value', () => {
    for (const row of [[1, 0, 0], [0.3333, 0.3333, 0.3334], [0.0024, 0.9976], [0.5, 0.25, 0.125, 0.125], [0.001, 0.001, 0.998]]) {
      const q = quantizeRow(row);
      expect(q.reduce((a, b) => a + b, 0)).toBe(GRID_QUANT);
      q.forEach((x, a) => expect(Math.abs(x - row[a] * GRID_QUANT)).toBeLessThan(1));
    }
  });
});

describe('B-43 grid: encode / decode', () => {
  const g = game(6, 25, CLASSIC);
  const res = solvePreflopOpener(m, g, 2, { maxIterations: 200 });
  const dec = decodeOpener(g, 2, encodeOpener(g, res));
  const raised = (h: number) => Math.round(res.open.freq[1][h] * GRID_QUANT) > 0;

  it('every stored row decodes within one quantization step (≤ 0.005) of the solve', () => {
    const f = freqsOf(res);
    for (const key of ['vsRaise', 'vsJam'] as const) {
      f[key].forEach((node, j) => node?.forEach((a, i) => expect(maxDiff(a, dec[key][j]![i])).toBeLessThanOrEqual(1 / GRID_QUANT)));
    }
    f.open.forEach((a, i) => expect(maxDiff(a, dec.open[i])).toBeLessThanOrEqual(1 / GRID_QUANT));
    // The opener's later nodes only for the classes that raise (the others are not stored).
    for (const key of ['vs3bet', 'vsResponderJam'] as const) {
      f[key].forEach((node, j) => node?.forEach((a, i) => expect(maxDiff(a, dec[key][j]![i], raised)).toBeLessThanOrEqual(1 / GRID_QUANT)));
    }
  });

  it('unreached rows decode to fold; every row sums to 1', () => {
    const vs3 = dec.vs3bet.find((x) => x)!;
    let folded = 0;
    for (let h = 0; h < 169; h++) {
      if (!raised(h)) { expect(vs3[0][h]).toBe(1); folded++; }
      for (const node of [dec.open, ...dec.vsRaise.filter((x) => x), ...dec.vs4bet.filter((x) => x)]) {
        expect(node!.reduce((s, a) => s + a[h], 0)).toBeCloseTo(1, 12);
      }
    }
    expect(folded).toBeGreaterThan(50); // CO at 25bb raises well under 70% of the classes
  });

  it('corrupt data is rejected', () => {
    const s = encodeOpener(g, res);
    expect(() => decodeOpener(g, 2, s.slice(0, -8))).toThrow(/corrupt/);
    expect(() => decodeOpener(g, 1, s)).toThrow();
  });

  it('fixed strategies: evaluating a solve\'s own strategies reproduces its EVs and exploitability', () => {
    const ev = solvePreflopOpener(m, g, 2, { fixed: freqsOf(res) });
    expect(ev.iterations).toBe(0);
    expect(ev.exploitability).toBeCloseTo(res.exploitability, 9);
    res.open.ev.forEach((a, i) => expect(maxDiff(a, ev.open.ev[i])).toBeLessThan(1e-9));
    res.vsRaise[5]!.ev.forEach((a, i) => expect(maxDiff(a, ev.vsRaise[5]!.ev[i])).toBeLessThan(1e-9));
  });

  it('fixed strategies of the wrong shape are rejected', () => {
    expect(() => solvePreflopOpener(m, game(6, 25, CLASSIC), 1, { fixed: freqsOf(res) })).toThrow(/do not match/);
  });
});

describe('B-43 grid: sources and dedup across table sizes (F-7)', () => {
  it('BB ante / no ante 6–8-max come from the 9-max file with seats shifted; classic and HU have their own files', () => {
    expect(gridSource(game(6, 25), 0)).toEqual({ file: 'pf-9-bb-1-o2-s25', k: 3, shift: 3 });
    expect(gridSource(game(8, 40, { type: 'none', amount: 0 }, 2.2), 4)).toEqual({ file: 'pf-9-none-0-o2.2-s40', k: 5, shift: 1 });
    expect(gridSource(game(7, 30, CLASSIC, 2.5), 1)).toEqual({ file: 'pf-7-classic-0.125-o2.5-s30', k: 1, shift: 0 });
    expect(gridSource(game(2, 15), 0)).toEqual({ file: 'pf-2-bb-1-o2-s15', k: 0, shift: 0 });
  });

  it('other stacks, antes, opens, tree options and models are not on the grid', () => {
    expect(gridSource(game(9, 35), 0)).toBeNull();
    expect(gridSource(game(9, 25, { type: 'bb', amount: 0.5 }), 0)).toBeNull();
    expect(gridSource(game(9, 25, BB, 3), 0)).toBeNull();
    expect(gridSource({ ...game(9, 25), flats: 'all' }, 0)).toBeNull();
    expect(gridSource({ ...game(9, 25), realization: { gamma: 1 } }, 0)).toBeNull();
    expect(gridSource(game(9, 25), 8)).toBeNull();
    expect(isShippedPreflop(game(9, 35), 0)).toBe(false);
  });

  it('shiftFreqs moves the responders down and keeps the opener\'s root', () => {
    const f = decodeOpener(game(9, 25), 3, readFile('pf-9-bb-1-o2-s25').openers[3].s);
    const s = shiftFreqs(f, 3, 6);
    expect(s.open).toBe(f.open);
    expect(s.vsRaise.length).toBe(6);
    expect(s.vsRaise[5]).toBe(f.vsRaise[8]);
    expect(s.vsRaise[0]).toBeNull();
  });

  it('6-max UTG served from the 9-max LJ file ≡ a fresh 6-max solve (within quantization + solver noise)', async () => {
    const g = game(6, 25);
    const shipped = (await loadShippedPreflop(m, g, 0))!;
    const fresh = solvePreflopOpener(m, g, 0, { target: GRID_TARGET });
    expect(shipped.labels).toEqual(fresh.labels);
    expect(shipped.k).toBe(0);
    // Same deterministic solve up to the seat shift: frequencies within one quantization step.
    fresh.open.freq.forEach((a, i) => expect(maxDiff(a, shipped.open.freq[i])).toBeLessThanOrEqual(1 / GRID_QUANT + 1e-12));
    fresh.vsRaise[5]!.freq.forEach((a, i) => expect(maxDiff(a, shipped.vsRaise[5]!.freq[i])).toBeLessThanOrEqual(1 / GRID_QUANT + 1e-12));
    // EVs of the shipped strategies are close to the solve's (rounding moves them by well under 0.05 bb).
    fresh.open.ev.forEach((a, i) => expect(maxDiff(a, shipped.open.ev[i], (h) => fresh.open.freq[i][h] > 0.01)).toBeLessThan(0.05));
    expect(shipped.exploitability).toBeLessThanOrEqual(GRID_TARGET);
  });
});

describe('B-43 grid: shipped files', () => {
  const names = readdirSync(DIR).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort();

  it('exactly the files of gridGames(), each built with the current parameters and one entry per opener', () => {
    expect(names).toEqual(gridGames().map(gridFileName).sort());
    for (const g of gridGames()) {
      const f = readFile(gridFileName(g));
      expect(() => checkGridFile(f)).not.toThrow();
      expect(f.game).toEqual({ n: g.n, stackBb: g.stackBb, ante: g.ante, openBb: g.openBb });
      expect(f.openers.map((o) => o.k)).toEqual(Array.from({ length: g.n - 1 }, (_, k) => k));
    }
  });

  it('every opener converged to GRID_TARGET, before and after quantization', () => {
    for (const name of names) {
      for (const o of readFile(name).openers) {
        expect(o.expl, `${name} k=${o.k}`).toBeLessThanOrEqual(GRID_TARGET);
        expect(o.qexpl, `${name} k=${o.k}`).toBeLessThanOrEqual(GRID_TARGET);
      }
    }
  });

  it('size budgets: whole grid ≤ 4 MB raw, every file ≤ 12 KB gz', () => {
    let total = 0;
    for (const name of names) {
      const raw = readFileSync(new URL(`${name}.json`, DIR));
      total += raw.length;
      expect(gzipSync(raw).length, name).toBeLessThanOrEqual(12 * 1024);
    }
    expect(total).toBeLessThanOrEqual(4 * 1024 * 1024);
  });

  it('a stale file (other version / model) is rejected', () => {
    const f = readFile('pf-2-bb-1-o2-s25');
    expect(() => checkGridFile({ ...f, v: f.v + 1 })).toThrow(/other parameters/);
    expect(() => checkGridFile({ ...f, realization: { ...f.realization, gamma: 2 } })).toThrow(/other parameters/);
  });

  it('the loader reports the shipped exploitability and the offline iterations (samples)', async () => {
    for (const [g, k] of [[game(9, 25), 7], [game(8, 40, CLASSIC, 2.2), 5], [game(2, 60, { type: 'none', amount: 0 }, 2.5), 0]] as const) {
      const src = gridSource(g, k)!;
      const o = readFile(src.file).openers[src.k];
      const res = (await loadShippedPreflop(m, g, k))!;
      expect(res.iterations).toBe(o.it);
      expect(res.exploitability).toBeCloseTo(o.qexpl, 5);
      expect(res.converged).toBe(true);
    }
  });

  it('a shipped BTN solution equals a fresh solve of the same game (deterministic solver)', async () => {
    const g = game(9, 25);
    const fresh = solvePreflopOpener(m, g, 6, { target: GRID_TARGET });
    const shipped = (await loadShippedPreflop(m, g, 6))!;
    fresh.open.freq.forEach((a, i) => expect(maxDiff(a, shipped.open.freq[i])).toBeLessThanOrEqual(1 / GRID_QUANT + 1e-12));
    fresh.vsRaise[8]!.freq.forEach((a, i) => expect(maxDiff(a, shipped.vsRaise[8]!.freq[i])).toBeLessThanOrEqual(1 / GRID_QUANT + 1e-12));
  });
});
