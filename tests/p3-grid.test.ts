// B-43 (P3-1b): the shipped preflop grid (docs/PREFLOP.md §8) — lookup, canonical sub-games, file format, staleness,
// determinism, shipped ≡ fresh solve, best-response fill, profile evaluation, loader behaviour, texts, invariants.
// Reads the committed files in public/preflop/<contentId>/ (no solving except where an AC asks for a fresh solve).
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { HAND_BY_LABEL, rangeWeight } from '../src/lib/hands';
import {
  evaluatePreflopProfile, PREFLOP_CALL_NODES, PREFLOP_SEAT_NODES, PREFLOP_TARGET, PreflopGame, PreflopNodeSolution, PreflopOpenerResult, PreflopProfile,
  PreflopCallNodes, PreflopSeatNode, preflopKey, resultProfile, solvePreflopOpener,
} from '../src/lib/preflop';
import {
  canonicalPreflop, DecodedOpener, decodeOpener, fnv1a64, onPreflopGridFamily, PF_GRID, PREFLOP_GRID_FORMAT, preflopGridRef, PreflopGridFile, remapOpenerResult, walkGridOpener,
} from '../src/lib/preflopGrid';
import {
  buildGridFile, gridBandFailures, gridContentId, gridFileSpecs, gridIdOf, PREFLOP_BUILD_AVERAGING, PREFLOP_BUILD_CAP, PREFLOP_BUILD_TARGET, preflopFingerprint, servedOpeners, pctOfRows,
} from '../src/lib/preflopGridBuild';
import { PREFLOP_GRID_FINGERPRINT, PREFLOP_GRID_ID } from '../src/lib/preflopGridId';
import { fetchGridJson, preflopGridUrl, PreflopGridFileError, preflopService } from '../src/lib/preflopService';
import { gridFooterText, gridNoteText, nearestGridStack, otherStack, PF_NARROW_RANGE, PF_QUICK_STACKS } from '../src/lib/preflopStudy';
import { m } from './helpers';

const ROOT = new URL('../public/preflop/', import.meta.url);
const DIR = new URL(`${PREFLOP_GRID_ID}/`, ROOT);
const text = (name: string) => readFileSync(new URL(`${name}.json`, DIR), 'utf8');
const SPECS = gridFileSpecs();
const FILES = new Map<string, unknown>(SPECS.map((s) => [s.name, JSON.parse(text(s.name))]));
const file = (name: string) => FILES.get(name) as PreflopGridFile;

const BB = { type: 'bb' as const, amount: 1 }, NONE = { type: 'none' as const, amount: 0 }, CL = { type: 'classic' as const, amount: 0.125 };
const game = (n: number, stackBb: number, ante: PreflopGame['ante'] = BB, openBb = 2, extra: Partial<PreflopGame> = {}): PreflopGame => ({ n, stackBb, ante, openBb, ...extra });
const idx = (l: string) => HAND_BY_LABEL.get(l)!.index;

/** Every decision of a result, a profile or a mask, with its name; the opener's first one apart (`open`). */
const later = <T>(x: Record<PreflopSeatNode, (T | null)[]> & { calls: PreflopCallNodes<T> }): [string, T | null][] => [
  ...PREFLOP_SEAT_NODES.flatMap((key) => x[key].map((s, j): [string, T | null] => [`${key}:${j}`, s])),
  ...PREFLOP_CALL_NODES.flatMap((key) => x.calls[key].flatMap((row, c) => row.map((s, i): [string, T | null] => [`${key}:${c}:${i}`, s]))),
];
const nodesOf = (r: PreflopOpenerResult): [string, PreflopNodeSolution | null][] => [['open', r.open], ...later<PreflopNodeSolution>(r)];
/** Per decision: the classes whose rows the file does not hold. */
const maskOf = (d: DecodedOpener) => new Map(later<Uint8Array>(d.unreached));

/** A service whose fetch reads the committed files (the worker's path, minus the network); counts the loads. */
function fsService(over: { fetchFile?: (name: string) => Promise<unknown>; saveData?: () => boolean; warn?: (s: string) => void } = {}) {
  const fetched: string[] = [];
  const fetchFile = over.fetchFile ?? (async (name: string) => { fetched.push(name); return JSON.parse(text(name)); });
  return { svc: preflopService({ m, fetchFile, saveData: over.saveData, warn: over.warn ?? (() => undefined) }), fetched };
}

describe('AC 1: preflopGridRef — a file ref exactly for the grid settings', () => {
  it('every grid table × ante × open × stack × opener has a ref to a shipped file (ring: 9-max opener k + 9 − n)', () => {
    let count = 0;
    for (const n of PF_GRID.tables) for (const a of PF_GRID.antes) for (const o of PF_GRID.opens) for (const S of PF_GRID.stacks) {
      const g = game(n, S, { type: a.type, amount: a.amount }, o);
      expect(onPreflopGridFamily(g)).toBe(true);
      for (let k = 0; k <= n - 2; k++) {
        const ref = preflopGridRef(g, k)!;
        expect(FILES.has(ref.file)).toBe(true);
        const ring = n >= 3 && a.type !== 'classic';
        expect(ref.kFile).toBe(k + (ring ? 9 - n : 0));
        expect(canonicalPreflop(g, k).shift).toBe(ring ? 9 - n : 0);
        expect(ref.file).toBe(`pf-${a.tag}-${n === 2 ? 'hu' : ring ? 'ring' : `${n}max`}-o${o}-s${S}`);
        count++;
      }
    }
    expect(count).toBe(7 * 3 * 3 * (8 + 7 + 6 + 5 + 1));
  });
  it('null for anything else', () => {
    const base = game(8, 25);
    expect(preflopGridRef(base, 5)).not.toBeNull();
    expect(preflopGridRef({ ...base, realization: 'measured', flats: 'all' }, 5)).not.toBeNull(); // the defaults
    for (const g of [
      { ...base, ante: { type: 'bb' as const, amount: 1.25 } }, { ...base, ante: { type: 'classic' as const, amount: 0.1 } }, { ...base, openBb: 2.3 },
      { ...base, stackBb: 27 }, { ...base, flats: 'bb' as const }, { ...base, allowRaise: false }, { ...base, realization: 'equity' as const },
    ]) expect(preflopGridRef(g, 5)).toBeNull();
    for (const k of [-1, 7, 1.5]) expect(preflopGridRef(base, k)).toBeNull();
  });
  it('the grid stacks are the quick stack buttons', () => expect(PF_GRID.stacks).toEqual(PF_QUICK_STACKS));
});

/** Largest |Δfreq| over the rows `stored(name, h)` and |ΔEV| at the Study nodes where fresh plays the action ≥ 5%. */
function compare(served: PreflopOpenerResult, fresh: PreflopOpenerResult, stored: (key: string, h: number) => boolean) {
  let freq = 0, ev = 0, off = 0, rows = 0;
  const one = (key: string, a: PreflopNodeSolution | null, b: PreflopNodeSolution | null) => {
    expect(a === null).toBe(b === null);
    if (!a || !b) return;
    expect(a.actions).toEqual(b.actions);
    const study = /^(open$|vsRaise:|vsJam:)/.test(key);
    // Facing nodes whose EVs the Study view presents as stable: the opener raises / jams ≥ PF_NARROW_RANGE of hands.
    // Below RARE_NODE the view shows "tình huống hiếm" and no grid; between the two it carries the "range rất hẹp" note
    // (EVs ± 0.4bb, QA P3-1b P-5), because the conditional EVs rest on a range of a few 0.5% steps (B-44: the SB's
    // 0.29% open-jam range at 6-max 40bb moved the BB's call EVs by 0.17bb between the grid and a fresh solve).
    const act = served.open.actions.indexOf(key.startsWith('vsJam') ? 'allin' : 'raise');
    const openerFreq = key === 'open' ? 1 : Math.min(rangeWeight(served.open.freq[act]), rangeWeight(fresh.open.freq[act]));
    const shown = openerFreq >= PF_NARROW_RANGE;
    for (let x = 0; x < a.actions.length; x++) {
      for (let h = 0; h < 169; h++) {
        if (stored(key, h)) {
          const d = Math.abs(a.freq[x][h] - b.freq[x][h]);
          freq = Math.max(freq, d); rows++;
          off += d;
        }
        if (study && shown && b.freq[x][h] >= 0.05) ev = Math.max(ev, Math.abs(a.ev[x][h] - b.ev[x][h]));
      }
    }
  };
  const b = nodesOf(fresh);
  nodesOf(served).forEach(([key, x], i) => one(key, x, b[i][1]));
  return { freq, ev, off: off / rows };
}

/** Served (grid) vs fresh solve at the build target / cap, with the stored rows of the shipped file. */
async function servedVsFresh(g: PreflopGame, k: number) {
  const { svc } = fsService();
  const served = await svc.get(g, k);
  expect(served.source).toBe('grid');
  const ref = preflopGridRef(g, k)!;
  const d = decodeOpener(file(ref.file), ref.kFile);
  const fresh = solvePreflopOpener(m, g, k, { target: 0, maxIterations: served.iterations, averaging: PREFLOP_BUILD_AVERAGING }); // as far as the build went: the last bit of a sum moves the stop by a few iterations
  const mask = maskOf(d), shift = ref.kFile - k;
  const d2 = compare(served, fresh, (key, h) => !mask.get(key.replace(/(?<=:)\d+/g, (x) => String(+x + shift)))?.[h]);
  return { served, fresh, ...d2 };
}

describe('AC 2 / AC 7: shipped ≡ fresh solve (frequencies ± 0.005 on average over the stored rows, Study EVs ± 0.05bb, decoded ≤ 0.002)', () => {
  it('canonical remap is exact: a 9-max ring sub-game served to 6 / 8-max equals the direct n-max solve (1e-9)', () => {
    for (const ante of [BB, NONE]) {
      for (const [n, k] of [[6, 0], [8, 4]]) {
        const g = game(n, 30, ante);
        const c = canonicalPreflop(g, k);
        expect(c.game.n).toBe(9);
        expect(c.k).toBe(k + 9 - n);
        const via = remapOpenerResult(solvePreflopOpener(m, c.game, c.k, { target: 0, maxIterations: 40 }), n);
        const direct = solvePreflopOpener(m, g, k, { target: 0, maxIterations: 40 });
        expect(via.labels).toEqual(direct.labels);
        expect(via.k).toBe(k);
        const d = compare(via, direct, () => true);
        expect(d.freq).toBeLessThanOrEqual(1e-9);
        expect(Math.abs(via.exploitability - direct.exploitability)).toBeLessThanOrEqual(1e-9);
      }
    }
  }, 30000);
  it('classic antes and HU are never canonicalized', () => {
    for (const g of [game(6, 25, CL), game(8, 40, CL), game(2, 25, BB), game(2, 25, NONE), game(9, 25, BB)]) {
      const c = canonicalPreflop(g, 0);
      expect(c).toEqual({ game: g, k: 0, shift: 0 });
    }
  });
  const cases: [string, PreflopGame, number][] = [
    ['6-max BB ante 25bb open 2 UTG (via ring)', game(6, 25, BB), 0],
    ['9-max none 15bb open 2 UTG (ring b = 8)', game(9, 15, NONE), 0],
    ['8-max classic 60bb open 2.2 BTN', game(8, 60, CL, 2.2), 5],
    ['HU none 40bb open 2.5', game(2, 40, NONE, 2.5), 0],
    ['8-max no ante 40bb open 2 HJ (via ring)', game(8, 40, NONE), 3],
    // QA P3-1b R-1: the SB opener (open + 1bb, one responder), from a ring file and from a classic file.
    ['6-max BB ante 40bb open 2 SB (via ring)', game(6, 40, BB), 4],
    ['9-max classic 50bb open 2.2 SB', game(9, 50, CL, 2.2), 7],
  ];
  for (const [label, g, k] of cases) {
    it(label, async () => {
      const { served, off, ev } = await servedVsFresh(g, k);
      expect(served.n).toBe(g.n);
      expect(served.k).toBe(k);
      expect(off).toBeLessThanOrEqual(0.005); // on average: a hand between two equal actions can hang on the last bit of a sum
      expect(ev).toBeLessThanOrEqual(0.05);
      expect(served.exploitability).toBeLessThanOrEqual(PREFLOP_TARGET);
    }, 30000);
  }
});

describe('AC 3: the worker LRU uses the canonical key', () => {
  it('9-max LJ and 6-max UTG (same ante / open / stack) share one key; classic does not', () => {
    const key = (g: PreflopGame, k: number) => { const c = canonicalPreflop(g, k); return preflopKey(c.game, c.k); };
    for (const ante of [BB, NONE, { type: 'bb' as const, amount: 1.5 }]) expect(key(game(6, 27, ante, 2.3), 0)).toBe(key(game(9, 27, ante, 2.3), 3));
    expect(key(game(6, 25, CL), 0)).not.toBe(key(game(9, 25, CL), 3));
  });
  it('grid: after loading 9-max LJ, a 6-max UTG request is a cache hit (no fetch)', async () => {
    const { svc, fetched } = fsService({ saveData: () => true });
    const a = await svc.get(game(9, 25), 3);
    expect(a.cached).toBe(false);
    const b = await svc.get(game(6, 25), 0);
    expect(b.cached).toBe(true);
    expect(fetched).toEqual(['pf-bb1-ring-o2-s25']);
    expect(b.labels[b.k]).toBe('UTG');
    expect(b.vsRaise.length).toBe(6);
    expect(Array.from(b.open.freq[1])).toEqual(Array.from(a.open.freq[1]));
  });
  it('on demand (off grid, open 2.3): after solving 9-max LJ, 6-max UTG is a cache hit', async () => {
    const { svc, fetched } = fsService();
    const a = await svc.get(game(9, 20, BB, 2.3), 3);
    expect([a.source, a.cached, a.gridNote]).toEqual(['solve', false, undefined]);
    const b = await svc.get(game(6, 20, BB, 2.3), 0);
    expect([b.source, b.cached]).toEqual(['solve', true]);
    expect(b.equities.vsRaise.length).toBe(6);
    expect(fetched).toEqual([]);
  }, 30000);
});

describe('AC 4: every committed file', () => {
  it('public/preflop/ holds exactly one directory (the gridId) with the 189 expected names', () => {
    expect(readdirSync(ROOT)).toEqual([PREFLOP_GRID_ID]);
    expect(SPECS.length).toBe(189);
    expect(readdirSync(DIR).sort()).toEqual(SPECS.map((s) => `${s.name}.json`).sort());
  });
  it('the directory is named by the content hash of its files (R-4 / perf F-2: immutable URLs never change bytes)', () => {
    expect(gridContentId(SPECS.map((s) => [s.name, text(s.name)]))).toBe(PREFLOP_GRID_ID);
    // Any byte change of any file changes it; the order of the list does not.
    const texts = SPECS.map((s): [string, string] => [s.name, text(s.name)]);
    expect(gridContentId([...texts].reverse())).toBe(PREFLOP_GRID_ID);
    texts[7] = [texts[7][0], texts[7][1].replace(/"iterations":(\d+)/, (_, x) => `"iterations":${+x + 1}`)];
    expect(gridContentId(texts)).not.toBe(PREFLOP_GRID_ID);
    expect(preflopGridUrl('/', 'pf-x')).toBe(`/preflop/${PREFLOP_GRID_ID}/pf-x.json`);
    expect(preflopGridUrl('/b/', 'pf-x', 'abc')).toBe('/b/preflop/abc/pf-x.json');
  });
  it('parses against the schema; one opener per k, then the SB with a limp; build bounds; data consumed exactly; rows sum to 200 units', () => {
    let bad = 0, checked = 0;
    for (const s of SPECS) {
      const raw = text(s.name);
      const f = file(s.name);
      expect(JSON.stringify(f) + '\n').toBe(raw); // compact, fixed key order
      expect(Object.keys(f)).toEqual(['format', 'gridId', 'solver', 'game', 'openers']);
      expect(f.format).toBe(PREFLOP_GRID_FORMAT);
      expect(f.gridId).toBe(PREFLOP_GRID_FINGERPRINT);
      expect(f.solver).toEqual({ fingerprint: f.solver.fingerprint, buildTarget: 0.001, quant: 200 });
      expect(f.solver.fingerprint).toMatch(/^[0-9a-f]{16}$/);
      expect(f.game).toEqual({ n: s.game.n, stackBb: s.game.stackBb, ante: s.game.ante, openBb: s.game.openBb });
      expect(f.openers.map((o) => [o.k, o.limp === true])).toEqual([...s.openers.map((k) => [k, false]), [s.game.n - 2, true]]);
      for (const o of f.openers) {
        expect(Object.keys(o)).toEqual(['k', ...(o.limp ? ['limp'] : []), 'iterations', 'exploitability', 'decodedExploitability', 'checksum', 'data']);
        expect(o.checksum).toBe(fnv1a64(o.data));
        expect(o.exploitability).toBeLessThanOrEqual(0.0011); // the last clean-up may lift a value that met 0.001
        expect(o.decodedExploitability).toBeLessThanOrEqual(0.002);
        expect(o.iterations).toBeLessThanOrEqual(4000);
        const d = decodeOpener(f, o.k, undefined, o.limp); // throws on leftover / missing bytes
        const rows = (rs: ArrayLike<number>[], mask: Uint8Array | null) => {
          for (let h = 0; h < 169; h++) {
            let units = 0;
            for (const r of rs) units += Math.round(r[h] * 200);
            if (units !== 200) bad++;
            // Unstored rows decode as pure fold (QA B-44a R-1: they were all-zero), then get the best response at load.
            if (mask?.[h] && Math.round(rs[0][h] * 200) !== 200) bad++;
            checked++;
          }
        };
        rows(d.profile.open, null);
        const mask = maskOf(d);
        for (const [key, r] of later<ArrayLike<number>[]>(d.profile)) if (r) rows(r, mask.get(key) ?? null);
      }
    }
    expect(bad).toBe(0);
    expect(checked).toBeGreaterThan(1134 * 169 * 5);
  }, 60000);
});

describe('AC 5: staleness', () => {
  it('the solver fingerprint / gridId equal PREFLOP_GRID_FINGERPRINT', () => {
    const id = gridIdOf(preflopFingerprint(m));
    expect(id, 'Solver / model changed: run `npm run build:preflop` (about an hour, 4 jobs) and commit public/preflop/ + src/lib/preflopGridId.ts').toBe(PREFLOP_GRID_FINGERPRINT);
    expect(file(SPECS[0].name).solver.fingerprint).toBe(preflopFingerprint(m));
  });
  const name = 'pf-none-hu-o2-s25';
  /** Rewrites opener 0's bytes and re-signs them (a corruption the checksum cannot see; the decoded profile must). */
  const rewrite = (f: PreflopGridFile, edit: (bytes: Uint8Array, at: (key: string, j: number) => number) => void) => {
    const o = f.openers[0];
    const bytes = Uint8Array.from(atob(o.data), (c) => c.charCodeAt(0));
    const starts = new Map<string, number>();
    let pos = 0;
    walkGridOpener({ ...f.game, ante: { ...f.game.ante } }, 0, (inf, stored) => {
      const { actions } = inf;
      if ('j' in inf) starts.set(`${inf.key}${inf.j}`, pos);
      const units = actions.map(() => new Uint8Array(169));
      for (let a = 0; a < actions.length - 1; a++) for (const h of stored) units[a][h] = bytes[pos++];
      return units;
    });
    edit(bytes, (key, j) => starts.get(`${key}${j}`)!);
    o.data = btoa(String.fromCharCode(...bytes));
    o.checksum = fnv1a64(o.data);
  };
  const doctored: [string, (f: PreflopGridFile) => void][] = [
    ['wrong gridId', (f) => { f.gridId = 'ffffffffff'; }],
    ['wrong format', (f) => { f.format = 1; }],
    ['data one byte longer', (f) => { f.openers[0].data += 'AA=='; f.openers[0].checksum = fnv1a64(f.openers[0].data); }],
    ['data shorter', (f) => { f.openers[0].data = f.openers[0].data.slice(0, -8); f.openers[0].checksum = fnv1a64(f.openers[0].data); }],
    // R-5: a same-length corruption of the bytes.
    ['checksum mismatch (one base64 character changed)', (f) => { const d = f.openers[0].data; f.openers[0].data = (d[0] === 'A' ? 'B' : 'A') + d.slice(1); }],
    ['negative iterations', (f) => { f.openers[0].iterations = -5; }],
    // R-1: a valid, re-signed file whose strategy this solver rates far above PREFLOP_TARGET (BB calls every jam).
    ['decoded profile not converged', (f) => rewrite(f, (bytes, at) => { bytes.fill(0, at('vsJam', 1), at('vsJam', 1) + 169); })],
  ];
  for (const [label, doctor] of doctored) {
    it(`${label}: the loader rejects the file and the request solves with gridNote 'stale'`, async () => {
      const f = structuredClone(file(name));
      doctor(f);
      if (label !== 'decoded profile not converged') expect(() => decodeOpener(f, 0)).toThrow();
      const warn = vi.fn();
      const { svc } = fsService({ fetchFile: async () => f, warn });
      const r = await svc.get(game(2, 25, NONE), 0);
      expect([r.source, r.gridNote]).toEqual(['solve', 'stale']);
      expect(warn).toHaveBeenCalledOnce();
    }, 20000);
  }
});

describe('AC 6: determinism', () => {
  it('the three HU files of (open 2, 25bb) built twice in-process are identical and equal the committed files', () => {
    const fp = preflopFingerprint(m);
    for (const s of SPECS.filter((x) => x.game.n === 2 && x.game.openBb === 2 && x.game.stackBb === 25)) {
      const a = buildGridFile(m, s, PREFLOP_GRID_FINGERPRINT, fp);
      const b = buildGridFile(m, s, PREFLOP_GRID_FINGERPRINT, fp);
      expect(a).toBe(b);
      expect(a).toBe(text(s.name));
    }
  }, 30000);
});

describe('AC 8: reach-sparse best-response fill', () => {
  // 9-max 40bb BB ante UTG: many unstored vs-3-bet / vs-4-bet rows.
  const ref = preflopGridRef(game(9, 40), 0)!;
  const d = decodeOpener(file(ref.file), ref.kFile);
  const meta = { iterations: d.iterations, target: d.target };
  const br = evaluatePreflopProfile(m, d.game, d.k, d.profile, d.unreached, meta);
  // The same profile with every unstored row set to pure fold, evaluated as given.
  const mask = maskOf(d), foldProfile = structuredClone(d.profile);
  for (const [key, rows] of later<ArrayLike<number>[]>(foldProfile)) rows?.forEach((r, a) => mask.get(key)?.forEach((un, h) => { if (un) (r as Float64Array)[h] = a === 0 ? 1 : 0; }));
  const fold = evaluatePreflopProfile(m, d.game, d.k, foldProfile, null, meta);
  it('there are unstored rows to fill', () => {
    const n = [...mask.values()].reduce((b, mk) => b + (mk ? mk.reduce((c, x) => c + x, 0) : 0), 0);
    expect(n).toBeGreaterThan(500);
  });
  it('no unstored row changes the EV of an action a reached class takes (vs the pure-fold fill, 1e-9)', () => {
    let checked = 0;
    const folds = nodesOf(fold);
    nodesOf(br).forEach(([key, s], i) => {
      const f = folds[i][1];
      if (!s || !f) return;
      for (let a = 0; a < s.actions.length; a++) {
        for (let h = 0; h < 169; h++) {
          if (mask.get(key)?.[h]) continue;
          if (!(s.freq[a][h] > 0)) continue;
          expect(Math.abs(s.ev[a][h] - f.ev[a][h])).toBeLessThanOrEqual(1e-9);
          checked++;
        }
      }
    });
    expect(checked).toBeGreaterThan(2000);
  });
  it('a filled row is pure; an untaken action is worth at least its value under the fold fill', () => {
    let filled = 0, untaken = 0;
    const folds = nodesOf(fold);
    nodesOf(br).forEach(([key, s], i) => {
      const f = folds[i][1];
      if (!s || !f) return;
      for (let h = 0; h < 169; h++) {
        if (mask.get(key)?.[h]) {
          const row = s.freq.map((x) => x[h]);
          expect(row.filter((x) => x === 1).length).toBe(1);
          expect(row.filter((x) => x === 0).length).toBe(row.length - 1);
          filled++;
        }
        for (let a = 0; a < s.actions.length; a++) {
          if (s.freq[a][h] === 0) { expect(s.ev[a][h]).toBeGreaterThanOrEqual(f.ev[a][h] - 1e-9); untaken++; }
        }
      }
    });
    expect(filled).toBeGreaterThan(500);
    expect(untaken).toBeGreaterThan(1000);
    expect(br.exploitability).toBeLessThanOrEqual(PREFLOP_TARGET);
  });
});

describe('AC 9: evaluatePreflopProfile = the solver on its own unrounded profile', () => {
  for (const [label, g, k] of [['8-max 25bb CO', game(8, 25), 4], ['HU 40bb', game(2, 40), 0], ['6-max 30bb classic CO', game(6, 30, CL, 2.2), 2]] as const) {
    it(label, () => {
      const r = solvePreflopOpener(m, g, k);
      const e = evaluatePreflopProfile(m, g, k, resultProfile(r), null, { iterations: r.iterations, target: r.target });
      expect(Math.abs(e.exploitability - r.exploitability)).toBeLessThanOrEqual(1e-12);
      expect([e.iterations, e.target]).toEqual([r.iterations, r.target]);
      const ea = nodesOf(e);
      nodesOf(r).forEach(([, s], i) => {
        expect(ea[i][1] === null).toBe(s === null);
        s?.ev.forEach((row, a) => row.forEach((v, h) => expect(Math.abs(ea[i][1]!.ev[a][h] - v)).toBeLessThanOrEqual(1e-9)));
      });
    }, 20000);
  }
});

describe('AC 10: loader behaviour (mocked fetch)', () => {
  it("a grid answer: source 'grid', iterations from the header, the decoded exploitability", async () => {
    const { svc, fetched } = fsService({ saveData: () => true });
    const r = await svc.get(game(8, 25), 5);
    const f = file('pf-bb1-ring-o2-s25');
    const o = f.openers.find((x) => x.k === 6)!;
    expect([r.source, r.cached, r.gridNote]).toEqual(['grid', false, undefined]);
    expect(r.iterations).toBe(o.iterations);
    expect(r.target).toBe(0.001);
    expect(Math.abs(r.exploitability - o.decodedExploitability)).toBeLessThanOrEqual(1e-6);
    expect(r.labels[r.k]).toBe('BTN');
    expect(fetched).toEqual(['pf-bb1-ring-o2-s25']);
  });
  it("a network error: solves with gridNote 'fetch'; the failed fetch is not cached (the next request fetches again)", async () => {
    let calls = 0;
    const { svc } = fsService({ fetchFile: async (name) => (++calls === 1 ? Promise.reject(new TypeError('Failed to fetch')) : JSON.parse(text(name))), saveData: () => true });
    const a = await svc.get(game(6, 15, CL), 3);
    expect([a.source, a.gridNote]).toEqual(['solve', 'fetch']);
    const b = await svc.get(game(6, 15, CL), 4); // same file, another opener
    expect(calls).toBe(2);
    expect([b.source, b.gridNote]).toEqual(['grid', undefined]);
  }, 20000);
  it("T-4: after a 'fetch' fallback the same spot tries the grid again (served from it once it loads); still failing: the cached solve", async () => {
    let calls = 0, fail = true;
    const { svc } = fsService({ fetchFile: async (name) => { calls++; if (fail) throw new TypeError('Failed to fetch'); return JSON.parse(text(name)); }, saveData: () => true });
    const a = await svc.get(game(2, 20, NONE), 0);
    expect([a.source, a.gridNote, a.cached]).toEqual(['solve', 'fetch', false]);
    const b = await svc.get(game(2, 20, NONE), 0);
    expect([b.source, b.gridNote, b.cached, calls]).toEqual(['solve', 'fetch', true, 2]); // retried, no new solve
    fail = false;
    const c = await svc.get(game(2, 20, NONE), 0);
    expect([c.source, c.gridNote, c.cached, calls]).toEqual(['grid', undefined, false, 3]);
    const d = await svc.get(game(2, 20, NONE), 0);
    expect([d.source, d.cached, calls]).toEqual(['grid', true, 3]);
  }, 20000);
  it("R-6: a 'stale' note survives a worker-cache hit (and the grid is not retried for it)", async () => {
    let calls = 0;
    const { svc } = fsService({ fetchFile: async () => { calls++; throw new PreflopGridFileError('HTTP 404'); }, saveData: () => true });
    const a = await svc.get(game(2, 20, NONE), 0);
    expect([a.source, a.gridNote]).toEqual(['solve', 'stale']);
    const b = await svc.get(game(2, 20, NONE), 0);
    expect([b.source, b.gridNote, b.cached, calls]).toEqual(['solve', 'stale', true, 1]);
  }, 20000);
  it('R-2 / T-1: a stalled load times out into a fallback solve (note fetch), is not kept, and does not block other files', async () => {
    const hang = (_u: string, init: RequestInit) => new Promise<Response>((_, reject) => init.signal!.addEventListener('abort', () => reject(init.signal!.reason)));
    let stall = true;
    const fetchFile = (name: string) => fetchGridJson(`/x/${name}.json`, stall && name.endsWith('-s25')
      ? hang : async () => new Response(text(name)), 50);
    const { svc } = fsService({ fetchFile, saveData: () => true });
    const t0 = performance.now();
    const a = await svc.get(game(2, 25, NONE), 0);
    expect([a.source, a.gridNote]).toEqual(['solve', 'fetch']);
    expect(performance.now() - t0).toBeLessThan(10000);
    const b = await svc.get(game(2, 40, NONE), 0); // another file of the family
    expect([b.source, b.gridNote]).toEqual(['grid', undefined]);
    stall = false;
    const c = await svc.get(game(2, 25, NONE), 0); // the timed-out load was dropped: fetched again, from the grid
    expect([c.source, c.gridNote]).toEqual(['grid', undefined]);
  }, 30000);
  it("R-6 / T-6: fetchGridJson — 4xx and a body that is not JSON are file errors ('stale'); network errors, 5xx and the timeout are not ('fetch')", async () => {
    const res = (body: string, status = 200) => async () => new Response(body, { status });
    const kind = (p: Promise<unknown>) => p.then(() => 'ok', (e) => (e instanceof PreflopGridFileError ? 'file' : 'network'));
    expect(await fetchGridJson('/x', res('{"a":1}'))).toEqual({ a: 1 });
    expect(await kind(fetchGridJson('/x', res('nope', 404)))).toBe('file');
    expect(await kind(fetchGridJson('/x', res('{"a":', 200)))).toBe('file');
    expect(await kind(fetchGridJson('/x', res('<!doctype html><html></html>', 200)))).toBe('file');
    expect(await kind(fetchGridJson('/x', res('busy', 503)))).toBe('network');
    expect(await kind(fetchGridJson('/x', async () => { throw new TypeError('Failed to fetch'); }))).toBe('network');
    const hang = (_u: string, init: RequestInit) => new Promise<Response>((_, reject) => init.signal!.addEventListener('abort', () => reject(init.signal!.reason)));
    expect(await kind(fetchGridJson('/x', hang, 30))).toBe('network');
    const { svc } = fsService({ fetchFile: () => fetchGridJson('/x', res('<html>', 200)), saveData: () => true });
    const r = await svc.get(game(2, 20, NONE), 0);
    expect([r.source, r.gridNote]).toEqual(['solve', 'stale']);
  }, 20000);
  it('prefetch: the other 6 stacks of the family, one after another, nearest first (perf F-3); skipped with saveData', async () => {
    const { svc, fetched } = fsService({ saveData: () => false });
    await svc.get(game(7, 40, CL, 2.5), 2);
    await svc.prefetched();
    expect(fetched).toEqual([40, 30, 50, 25, 60, 20, 15].map((s) => `pf-cl0.125-7max-o2.5-s${s}`));
    const t0 = fetched.length;
    const r = await svc.get(game(7, 20, CL, 2.5), 2); // prefetched: no new fetch
    expect(r.source).toBe('grid');
    expect(fetched.length).toBe(t0);
    const s2 = fsService({ saveData: () => true });
    await s2.svc.get(game(7, 40, CL, 2.5), 2);
    await s2.svc.prefetched();
    expect(s2.fetched).toEqual(['pf-cl0.125-7max-o2.5-s40']);
  }, 20000);
  it("perf F-3: a newer family's prefetch stops the older family's queue", async () => {
    const fetched: string[] = [];
    const { svc } = fsService({
      fetchFile: async (name) => { fetched.push(name); await new Promise((r) => setTimeout(r, 10)); return JSON.parse(text(name)); }, saveData: () => false,
    });
    await svc.get(game(2, 25, NONE), 0);
    await svc.get(game(2, 25, BB), 0); // another family while the first one's queue runs
    await svc.prefetched();
    const none = fetched.filter((x) => x.startsWith('pf-none-hu'));
    expect(none.length).toBeLessThan(7);
    expect(fetched.filter((x) => x.startsWith('pf-bb1-hu')).length).toBe(7);
    // An off-grid request stops the running queue as well.
    fetched.length = 0;
    await svc.get(game(2, 25, CL), 0);
    await svc.get(game(2, 27, CL), 0);
    await svc.prefetched();
    expect(fetched.length).toBeLessThan(7);
    // Going back to another family answered from the worker LRU (no prefetch of its own) stops the queue too.
    fetched.length = 0;
    await svc.get(game(2, 30, NONE, 2.2), 0); // a new family: its queue runs
    await svc.get(game(2, 25, NONE), 0); // the none-hu o2 answer from the LRU
    await svc.prefetched();
    expect(fetched.filter((x) => x.startsWith('pf-none-hu-o2.2')).length).toBeLessThan(7);
  }, 30000);
});

describe('AC 13 / UI helpers: texts of the grid', () => {
  it('fallback notices (§8.5 copy)', () => {
    expect(gridNoteText('fetch')).toBe('Không tải được dữ liệu tính sẵn (mạng?) — đã giải trực tiếp.');
    expect(gridNoteText('stale')).toBe('Dữ liệu tính sẵn không đọc được hoặc không khớp phiên bản solver — đã giải trực tiếp.');
  });
  it('grid footer (R-1: "chưa đạt mục tiêu" when not converged)', () => {
    expect(gridFooterText(0.00071234, 'BTN', 310)).toBe('Dữ liệu tính sẵn · exploitability 0.0007 bb / khi fold tới BTN (sau làm tròn) · giải trước 310 vòng lặp');
    expect(gridFooterText(0.0505, 'SB', 310, false)).toBe('Dữ liệu tính sẵn · exploitability 0.0505 bb / khi fold tới SB (sau làm tròn) · giải trước 310 vòng lặp — chưa đạt mục tiêu 0.002 bb');
  });
  it('"Stack khác": whole 15–60 stacks off the grid only; the slider snaps to the nearest grid stack', () => {
    expect([otherStack('27'), otherStack(' 59 '), otherStack('15')]).toEqual([27, 59, null]);
    for (const s of ['', ' ', '14', '61', '27.5', 'abc', '25', '60']) expect(otherStack(s)).toBeNull();
    expect([27, 28, 15, 17, 18, 35, 45, 55, 60].map((s) => PF_QUICK_STACKS[nearestGridStack(s)])).toEqual([25, 30, 15, 15, 20, 30, 40, 50, 60]);
  });
});

describe('AC 15: universal invariants over all shipped files (open / vsRaise rows only)', () => {
  const served = servedOpeners(FILES, PREFLOP_GRID_FINGERPRINT);
  it('AA / KK RFI ≥ 99% from every position; 72o UTG ≤ 1%; RFI non-decreasing UTG → BTN (1 pt)', () => {
    let families = 0;
    for (const n of PF_GRID.tables) for (const a of PF_GRID.antes) for (const o of PF_GRID.opens) for (const S of PF_GRID.stacks) {
      const g = game(n, S, { type: a.type, amount: a.amount }, o);
      const os = Array.from({ length: n - 1 }, (_, k) => served(g, k));
      for (const x of os) for (const l of ['AA', 'KK']) expect(1 - x.open[0][idx(l)]).toBeGreaterThanOrEqual(0.99);
      if (n >= 3) {
        expect(1 - os[0].open[0][idx('72o')]).toBeLessThanOrEqual(0.01);
        const rfi = os.slice(0, n - 2).map((x) => 100 - pctOfRows(x.open[0]));
        for (let k = 1; k < rfi.length; k++) expect(rfi[k], `${n}max ${a.tag} o${o} ${S}bb k=${k}`).toBeGreaterThanOrEqual(rfi[k - 1] - 1);
      }
      families++;
    }
    expect(families).toBe(5 * 3 * 3 * 7);
  });
  it('the §5.4 bands hold for BB ante 1bb open 2 at every grid stack (8-max-equivalent openers)', () => {
    expect(gridBandFailures(FILES, PREFLOP_GRID_FINGERPRINT)).toEqual([]);
  });
  it('AC 14: the band check (build-preflop --check exit code) catches a grid outside the bands', () => {
    // The no-ante 25bb ring file with 2.5bb opens in place of the BB ante one: the BB defends too little.
    const doctored = new Map(FILES);
    doctored.set('pf-bb1-ring-o2-s25', FILES.get('pf-none-ring-o2.5-s25'));
    const fails = gridBandFailures(doctored, PREFLOP_GRID_FINGERPRINT);
    expect(fails.some((f) => /^25bb: BB defence vs BTN [\d.]+% outside \[70, 93\]$/.test(f))).toBe(true);
  });
});
