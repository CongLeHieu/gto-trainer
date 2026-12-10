// QA P3-1b tester: edge cases of the shipped preflop grid (B-43, docs/PREFLOP.md §8) not covered by p3-grid.test.ts —
// malformed headers, float-noise settings, canonical-key edges, loader concurrency / prefetch failures / wrong-game
// files, the reach-sparse masks of the shipped files, and the "Stack khác" / slider helpers.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PreflopGame, preflopKey } from '../src/lib/preflop';
import {
  canonicalPreflop, decodeOpener, onPreflopGridFamily, PF_GRID, preflopGridFileName, preflopGridRef, PreflopGridFile, remapOpenerResult,
} from '../src/lib/preflopGrid';
import { PREFLOP_GRID_ID } from '../src/lib/preflopGridId';
import { preflopService } from '../src/lib/preflopService';
import { nearestGridStack, otherStack, PF_QUICK_STACKS } from '../src/lib/preflopStudy';
import { m } from './helpers';

const DIR = new URL(`../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
const text = (name: string) => readFileSync(new URL(`${name}.json`, DIR), 'utf8');
const load = (name: string) => JSON.parse(text(name)) as PreflopGridFile;

const BB = { type: 'bb' as const, amount: 1 }, NONE = { type: 'none' as const, amount: 0 }, CL = { type: 'classic' as const, amount: 0.125 };
const game = (n: number, stackBb: number, ante: PreflopGame['ante'] = BB, openBb = 2, extra: Partial<PreflopGame> = {}): PreflopGame => ({ n, stackBb, ante, openBb, ...extra });

function service(fetchFile: (name: string) => Promise<unknown>, saveData = true) {
  const warns: string[] = [];
  return { svc: preflopService({ m, fetchFile, saveData: () => saveData, warn: (s) => warns.push(s) }), warns };
}

describe('decodeOpener: malformed input is rejected with an Error (never a TypeError crash or a silent decode)', () => {
  const name = 'pf-none-hu-o2-s25';
  const cases: [string, unknown, number][] = [
    ['null', null, 0],
    ['a string', 'pf', 0],
    ['an array', [], 0],
    ['no solver', (() => { const f = load(name) as Partial<PreflopGridFile>; delete f.solver; return f; })(), 0],
    ['quant 100', (() => { const f = load(name); f.solver.quant = 100; return f; })(), 0],
    ['buildTarget a string', (() => { const f = load(name); (f.solver as { buildTarget: unknown }).buildTarget = '0.001'; return f; })(), 0],
    ['no game', (() => { const f = load(name) as Partial<PreflopGridFile>; delete f.game; return f; })(), 0],
    ['game without ante', (() => { const f = load(name); delete (f.game as Partial<PreflopGridFile['game']>).ante; return f; })(), 0],
    ['game.n = 1', (() => { const f = load(name); f.game.n = 1; return f; })(), 0],
    ['stack 0', (() => { const f = load(name); f.game.stackBb = 0; return f; })(), 0],
    ['openers not an array', (() => { const f = load(name); (f as { openers: unknown }).openers = { k: 0 }; return f; })(), 0],
    ['opener with null entry', (() => { const f = load(name); (f.openers as unknown[]) = [null]; return f; })(), 0],
    ['kFile 1 on HU (only opener 0)', load(name), 1],
    ['kFile -1', load(name), -1],
    ['kFile 0.5', load(name), 0.5],
    ['iterations NaN', (() => { const f = load(name); f.openers[0].iterations = NaN; return f; })(), 0],
    // QA P3-1b R-5: iterations a non-negative integer; the data must match its checksum.
    ['iterations -5', (() => { const f = load(name); f.openers[0].iterations = -5; return f; })(), 0],
    ['iterations 1.5', (() => { const f = load(name); f.openers[0].iterations = 1.5; return f; })(), 0],
    ['checksum missing', (() => { const f = load(name); delete (f.openers[0] as Partial<PreflopGridFile['openers'][0]>).checksum; return f; })(), 0],
    ['checksum of another opener', (() => { const f = load('pf-bb1-ring-o2-s25'); f.openers[0].checksum = f.openers[1].checksum; return f; })(), 0],
    ['same-length byte corruption (checksum mismatch)', (() => {
      const f = load(name);
      const d = f.openers[0].data;
      f.openers[0].data = d.slice(0, 20) + (d[20] === 'B' ? 'C' : 'B') + d.slice(21);
      return f;
    })(), 0],
    ['decodedExploitability missing', (() => { const f = load(name); delete (f.openers[0] as Partial<PreflopGridFile['openers'][0]>).decodedExploitability; return f; })(), 0],
    ['data a number', (() => { const f = load(name); (f.openers[0] as { data: unknown }).data = 42; return f; })(), 0],
    ['data empty', (() => { const f = load(name); f.openers[0].data = ''; return f; })(), 0],
  ];
  for (const [label, f, k] of cases) {
    it(label, () => {
      let err: unknown = null;
      try { decodeOpener(f, k); } catch (e) { err = e; }
      expect(err).toBeInstanceOf(Error);
      expect(err).not.toBeInstanceOf(TypeError);
    });
  }
  it('a ring file decodes for every 9-max opener but not for k = 8 (the BB never opens)', () => {
    const f = load('pf-bb1-ring-o2-s25');
    for (let k = 0; k <= 7; k++) expect(decodeOpener(f, k).k).toBe(k);
    expect(() => decodeOpener(f, 8)).toThrow();
  });
  it('another gridId argument rejects an otherwise valid file', () => {
    expect(() => decodeOpener(load('pf-none-hu-o2-s25'), 0, '0000000000')).toThrow(/gridId/);
  });
});

describe('reach-sparse masks of the shipped files (§8.2 + the §8.8 deviation)', () => {
  // A sample over every family: all openers of every file at 25 and 60bb.
  const names = PF_GRID.opens.flatMap((o) => [25, 60].flatMap((s) => PF_GRID.antes.flatMap((a) => {
    const fams = a.type === 'classic' ? [2, 6, 7, 8, 9] : [2, 9];
    return fams.map((n) => preflopGridFileName({ n, stackBb: s, ante: { type: a.type, amount: a.amount }, openBb: o }));
  })));
  it('vsJam / vsRaise rows are always stored (never masked); only vs3bet / vsResponderJam / vs4bet may be', () => {
    let masked = 0;
    for (const name of names) {
      const f = load(name);
      for (const o of f.openers) {
        const d = decodeOpener(f, o.k);
        for (let j = 0; j < d.game.n; j++) {
          expect(d.unreached.vsJam[j]).toBeNull();
          expect(d.unreached.vsRaise[j]).toBeNull();
          if (j <= d.k) for (const key of ['vsJam', 'vsRaise', 'vs3bet', 'vsResponderJam', 'vs4bet'] as const) expect(d.profile[key][j]).toBeNull();
        }
        // vs3bet / vsResponderJam mask: exactly the classes the opener never raises (after rounding).
        for (let j = d.k + 1; j < d.game.n; j++) {
          const mask = d.unreached.vsResponderJam[j];
          for (let h = 0; h < 169; h++) expect(mask ? mask[h] : 0).toBe(d.profile.open[1][h] > 0 ? 0 : 1);
          if (mask) masked++;
        }
      }
    }
    expect(masked).toBeGreaterThan(0);
  }, 60000);
});

describe('grid membership with values a UI can produce', () => {
  it('float noise is off the grid (exact match only), the exact decimals are on it', () => {
    expect(onPreflopGridFamily(game(8, 25, BB, 0.2 + 2))).toBe(true); // 2.2 exactly
    expect(onPreflopGridFamily(game(8, 25, BB, 2.2 + 1e-12))).toBe(false);
    expect(onPreflopGridFamily(game(8, 25, { type: 'classic', amount: 0.1 + 0.025 }))).toBe(true);
    expect(preflopGridRef(game(8, 25.000001), 5)).toBeNull();
  });
  it('ante type and amount must both match a grid ante (none with a stray amount, bb 0.125, classic 1 are off the grid)', () => {
    expect(onPreflopGridFamily(game(8, 25, NONE))).toBe(true);
    for (const ante of [{ type: 'none' as const, amount: 1 }, { type: 'bb' as const, amount: 0.125 }, { type: 'classic' as const, amount: 1 }]) {
      expect(onPreflopGridFamily(game(8, 25, ante))).toBe(false);
    }
  });
  it('table sizes outside the grid (3, 4, 5) are off the grid; the HU file is "hu" for every ante', () => {
    for (const n of [3, 4, 5]) expect(preflopGridRef(game(n, 25), 0)).toBeNull();
    for (const a of PF_GRID.antes) expect(preflopGridRef(game(2, 25, { type: a.type, amount: a.amount }), 0)!.file).toBe(`pf-${a.tag}-hu-o2-s25`);
  });
  it('the file name prints open / stack with String(x)', () => {
    expect(preflopGridFileName(game(9, 60, CL, 2.2))).toBe('pf-cl0.125-9max-o2.2-s60');
    expect(preflopGridFileName(game(6, 15, NONE, 2.5))).toBe('pf-none-ring-o2.5-s15');
  });
});

describe('canonical sub-games: edges', () => {
  it('canonical of a canonical game is itself; HU and classic are identity', () => {
    const c = canonicalPreflop(game(6, 40, NONE), 2);
    expect(canonicalPreflop(c.game, c.k)).toEqual({ game: c.game, k: c.k, shift: 0 });
    for (const g of [game(2, 25), game(2, 25, NONE), game(6, 25, CL), game(9, 25, CL)]) expect(canonicalPreflop(g, 0)).toEqual({ game: g, k: 0, shift: 0 });
  });
  it('the SB opener (one seat behind) has the same key at 6 / 7 / 8 / 9-max; HU SB does not share it', () => {
    const key = (g: PreflopGame, k: number) => { const c = canonicalPreflop(g, k); return preflopKey(c.game, c.k); };
    const ring = [6, 7, 8, 9].map((n) => key(game(n, 30), n - 2));
    expect(new Set(ring).size).toBe(1);
    expect(key(game(2, 30), 0)).not.toBe(ring[0]);
  });
  it('remapOpenerResult is the identity on a 9-max result', () => {
    const f = load('pf-none-hu-o2-s25');
    expect(f.game.n).toBe(2);
    const res = { n: 9, k: 3 } as unknown as Parameters<typeof remapOpenerResult>[0];
    expect(remapOpenerResult(res, 9)).toBe(res);
  });
});

describe('preflopService: loader edges', () => {
  it('two openers of one file requested concurrently share one fetch', async () => {
    const fetched: string[] = [];
    const { svc } = service(async (name) => { fetched.push(name); await new Promise((r) => setTimeout(r, 20)); return JSON.parse(text(name)); });
    const [a, b] = await Promise.all([svc.get(game(8, 30), 5), svc.get(game(8, 30), 6)]);
    expect([a.source, b.source]).toEqual(['grid', 'grid']);
    expect(fetched).toEqual(['pf-bb1-ring-o2-s30']);
  });
  it('a file holding another game (s40 served for s25) is rejected as stale', async () => {
    const { svc, warns } = service(async () => JSON.parse(text('pf-none-hu-o2-s40')));
    const r = await svc.get(game(2, 25, NONE), 0);
    expect([r.source, r.gridNote, r.stackBb]).toEqual(['solve', 'stale', 25]);
    expect(warns.join()).toMatch(/another game/);
  }, 20000);
  it('a ring file served for a classic-ante request is rejected (ante mismatch)', async () => {
    const { svc } = service(async () => JSON.parse(text('pf-bb1-ring-o2-s25')));
    const r = await svc.get(game(9, 25, CL), 7);
    expect([r.source, r.gridNote]).toEqual(['solve', 'stale']);
  }, 30000);
  it('a failed prefetch is not kept: the stack is fetched again when requested and served from the grid', async () => {
    const fetched: string[] = [];
    let failS40 = true;
    const { svc } = service(async (name) => {
      fetched.push(name);
      if (failS40 && name.endsWith('-s40')) throw new Error('HTTP 503');
      return JSON.parse(text(name));
    }, false);
    await svc.get(game(2, 25, BB), 0);
    await svc.prefetched();
    expect(fetched.filter((x) => x.endsWith('-s40')).length).toBe(1);
    failS40 = false;
    const r = await svc.get(game(2, 40, BB), 0);
    expect([r.source, r.gridNote]).toEqual(['grid', undefined]);
    expect(fetched.filter((x) => x.endsWith('-s40')).length).toBe(2);
  }, 20000);
  it('off-grid settings and off-grid stacks never fetch', async () => {
    const fetched: string[] = [];
    const { svc } = service(async (name) => { fetched.push(name); return JSON.parse(text(name)); });
    const a = await svc.get(game(2, 27, BB), 0);
    const b = await svc.get(game(2, 25, BB, 2.3), 0);
    expect([a.source, b.source, a.gridNote, b.gridNote]).toEqual(['solve', 'solve', undefined, undefined]);
    expect(fetched).toEqual([]);
  }, 20000);
  it('an invalid opener throws before any fetch', async () => {
    const fetched: string[] = [];
    const { svc } = service(async (name) => { fetched.push(name); return JSON.parse(text(name)); });
    await expect(svc.get(game(8, 25), 7)).rejects.toThrow();
    await expect(svc.get(game(8, 25), -1)).rejects.toThrow();
    expect(fetched).toEqual([]);
  });
  it('prefetch of a 6-max ring family requests ring files (never 6max), nearest stacks first', async () => {
    const fetched: string[] = [];
    const { svc } = service(async (name) => { fetched.push(name); return JSON.parse(text(name)); }, false);
    await svc.get(game(6, 50, NONE, 2.2), 4);
    await svc.prefetched();
    expect(fetched).toEqual([50, 40, 60, 30, 25, 20, 15].map((s) => `pf-none-ring-o2.2-s${s}`));
  });
  it('a grid answer served to 7-max carries 7-max labels and per-seat arrays of length 7', async () => {
    const { svc } = service(async (name) => JSON.parse(text(name)));
    const r = await svc.get(game(7, 20), 0);
    expect(r.source).toBe('grid');
    expect([r.n, r.k, r.labels.length, r.vsRaise.length, r.vsJam.length, r.equities.vsRaise.length]).toEqual([7, 0, 7, 7, 7, 7]);
    expect(r.labels[r.k]).toBe('UTG');
  });
});

describe('"Stack khác" input and the snapping slider', () => {
  it('whitespace and trailing ".0" are accepted; negatives, zero, fractions and grid stacks are not', () => {
    expect([otherStack('27.0'), otherStack('\t33\n'), otherStack('16'), otherStack('59')]).toEqual([27, 33, 16, 59]);
    for (const s of ['-27', '0', '27.5', '1e3', 'NaN', 'Infinity', ...PF_QUICK_STACKS.map(String)]) expect(otherStack(s)).toBeNull();
  });
  it('nearest grid stack: midpoints go to the smaller stack, out-of-range values clamp to the ends', () => {
    const at = (s: number) => PF_QUICK_STACKS[nearestGridStack(s)];
    expect([17.5, 22.5, 27.5, 35, 45, 55].map(at)).toEqual([15, 20, 25, 30, 40, 50]);
    expect([1, 14, 61, 1000].map(at)).toEqual([15, 15, 60, 60]);
    for (const [i, s] of PF_QUICK_STACKS.entries()) expect(nearestGridStack(s)).toBe(i);
  });
});
