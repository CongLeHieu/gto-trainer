// The shipped preflop grid (Phase 3 batch 1b, docs/PREFLOP.md §8): which settings are precomputed, the file of a
// sub-game, the canonical sub-game of an opener (perf F-7) and the decoder of the versioned, reach-sparse, 8-bit
// quantized files in public/preflop/<gridId>/ (written by scripts/build-preflop.ts via preflopGridBuild.ts).
// Runtime code: the worker decodes (preflopService.ts), the page only asks preflopGridRef / onPreflopGridFamily.
import { positionLabels } from './chips';
import {
  PfAction, preflopGameErrors, PreflopGame, PreflopOpenerResult, PreflopProfile, PreflopSeatNode, preflopSizes,
  PreflopUnreached, REALIZATION, RealizationModel,
} from './preflop';
import { PREFLOP_GRID_ID } from './preflopGridId';
import type { AnteType } from './tournament';

/** File format version (header `format`). */
export const PREFLOP_GRID_FORMAT = 1;
/** Strategy units per row: frequencies are stored in steps of 1/200 (0.5%). */
export const PREFLOP_GRID_QUANT = 200;

/**
 * The precomputed grid (§8.1): the standard game only (chipEV, default realization, BB-only flats, raises allowed,
 * uniform stacks). Ante tags name the files.
 */
export const PF_GRID = {
  tables: [9, 8, 7, 6, 2],
  antes: [
    { tag: 'bb1', type: 'bb', amount: 1 },
    { tag: 'cl0.125', type: 'classic', amount: 0.125 },
    { tag: 'none', type: 'none', amount: 0 },
  ] as { tag: string; type: AnteType; amount: number }[],
  opens: [2, 2.2, 2.5],
  stacks: [15, 20, 25, 30, 40, 50, 60],
};

/** BB ante / no ante, n ≥ 3: the sub-game of opener k depends only on the seats behind him (§8.1, "ring"). */
const isRing = (g: Pick<PreflopGame, 'n' | 'ante'>) => g.n >= 3 && g.ante.type !== 'classic';
const RING_N = 9;

/** The settings (all but the stack) are those of a grid family: the game is precomputed at the grid stacks. */
export function onPreflopGridFamily(g: PreflopGame): boolean {
  const r = g.realization ?? {};
  return PF_GRID.tables.includes(g.n) && PF_GRID.opens.includes(g.openBb)
    && PF_GRID.antes.some((a) => a.type === g.ante.type && a.amount === g.ante.amount)
    && (g.flats ?? 'bb') === 'bb' && g.allowRaise !== false
    && (Object.keys(r) as (keyof RealizationModel)[]).every((key) => r[key] === undefined || r[key] === REALIZATION[key]);
}

/** File name (without .json) of a grid family at a stack. */
export function preflopGridFileName(g: Pick<PreflopGame, 'n' | 'ante' | 'openBb' | 'stackBb'>): string {
  const ante = PF_GRID.antes.find((a) => a.type === g.ante.type && a.amount === g.ante.amount)!.tag;
  const table = g.n === 2 ? 'hu' : isRing(g) ? 'ring' : `${g.n}max`;
  return `pf-${ante}-${table}-o${String(g.openBb)}-s${String(g.stackBb)}`;
}

/**
 * The shipped file of opener k's sub-game, or null when the game is off the grid. `kFile`: the opener in the file's
 * solved game; `shift`: seats to drop when serving it (ring files hold the 9-max game).
 */
export function preflopGridRef(g: PreflopGame, k: number): { file: string; kFile: number; shift: number } | null {
  if (!onPreflopGridFamily(g) || !PF_GRID.stacks.includes(g.stackBb) || !(Number.isInteger(k) && k >= 0 && k <= g.n - 2)) return null;
  const shift = isRing(g) ? RING_N - g.n : 0;
  return { file: preflopGridFileName(g), kFile: k + shift, shift };
}

/**
 * The canonical sub-game of opener k (§8.1, perf F-7): with a BB ante or no ante (n ≥ 3) the 9-max game at opener
 * k + (9 − n) — the same seats behind, the same sub-game (exact in chipEV) — else the game itself. Its preflopKey is
 * the worker cache key, so a table-size change reuses solved sub-games. `shift`: seats to drop to serve it to g.
 */
export function canonicalPreflop(g: PreflopGame, k: number): { game: PreflopGame; k: number; shift: number } {
  if (!isRing(g) || g.n === RING_N) return { game: g, k, shift: 0 };
  const shift = RING_N - g.n;
  return { game: { ...g, n: RING_N }, k: k + shift, shift };
}

/** Serves a result of the canonical (9-max) game to an n-max table: drops the first 9 − n seats. */
export function remapOpenerResult<T extends PreflopOpenerResult>(res: T, n: number): T {
  const shift = res.n - n;
  if (!shift) return res;
  return {
    ...res, n, k: res.k - shift, labels: positionLabels(n),
    vsRaise: res.vsRaise.slice(shift), vsJam: res.vsJam.slice(shift), vs3bet: res.vs3bet.slice(shift),
    vs4bet: res.vs4bet.slice(shift), vsResponderJam: res.vsResponderJam.slice(shift),
  };
}

// ---------------------------------------------------------------------------------------------
// File format (§8.2)
// ---------------------------------------------------------------------------------------------

export interface PreflopGridOpener {
  /** Opener in the solved game. */
  k: number;
  iterations: number;
  /** Of the unrounded solve (≤ the build target). */
  exploitability: number;
  /** Of the decoded profile, as the loader rebuilds it (≤ PREFLOP_TARGET). */
  decodedExploitability: number;
  /** Base64 of the strategy bytes (walkGridOpener order). */
  data: string;
}

export interface PreflopGridFile {
  format: number;
  gridId: string;
  solver: { fingerprint: string; realization: RealizationModel; flats: 'bb'; buildTarget: number; quant: number };
  /** The SOLVED game (ring files: n = 9). */
  game: { n: number; stackBb: number; ante: { type: AnteType; amount: number }; openBb: number };
  openers: PreflopGridOpener[];
}

/** One infoset of an opener's data, in file order. */
export interface GridInfoset { key: 'open' | PreflopSeatNode; j: number; actions: PfAction[] }

const ALL = Array.from({ length: 169 }, (_, h) => h);

/**
 * Walks opener k's infosets in file order (§8.2) with the classes stored for each: `rows` returns the infoset's units
 * (per action, 169 classes, 0..200; 0 on unstored rows), from which the later infosets' stored classes follow —
 * the builder (quantized solve) and the loader (decoded bytes) therefore agree without flags. Order: open; then per
 * responder j: vsJam, vsRaise, vs3bet (3-bet only), vsResponderJam, vs4bet (3-bet only). Reach-sparse: vs3bet /
 * vsResponderJam rows only for the classes the opener raises, vs4bet rows only for the classes j 3-bets.
 * vsJam and vsRaise always store all 169 rows, even when the opener never jams / raises (deviation from §8.2, which
 * omitted them): their counterfactual values are weighted by the opener's reach, so with zero reach every action is
 * worth 0 and a best-response fill would pick fold — the opener's untaken jam then looks like a free steal (decoded
 * exploitability 2.36 bb on 9-max 40bb UTG). Storing the solver's rows keeps the decoded profile ≤ PREFLOP_TARGET.
 */
export function walkGridOpener(g: PreflopGame, k: number, rows: (inf: GridInfoset, stored: number[]) => Uint8Array[]): void {
  const sz = preflopSizes(g, k);
  const uo = rows({ key: 'open', j: k, actions: ['fold', 'raise', 'allin'] }, ALL);
  const raised = ALL.filter((h) => uo[1][h] > 0);
  for (let j = k + 1; j < g.n; j++) {
    const tb = sz.threeBet[j] !== null;
    const acts: PfAction[] = ['fold'];
    if (g.flats === 'all' || j === g.n - 1) acts.push('call');
    if (tb) acts.push('raise');
    acts.push('allin');
    rows({ key: 'vsJam', j, actions: ['fold', 'call'] }, ALL);
    const ur = rows({ key: 'vsRaise', j, actions: acts }, ALL);
    if (tb) rows({ key: 'vs3bet', j, actions: ['fold', 'call', 'allin'] }, raised);
    rows({ key: 'vsResponderJam', j, actions: ['fold', 'call'] }, raised);
    if (tb) {
      const r3 = ur[acts.indexOf('raise')];
      rows({ key: 'vs4bet', j, actions: ['fold', 'call'] }, ALL.filter((x) => r3[x] > 0));
    }
  }
}

export interface DecodedOpener {
  game: PreflopGame;
  k: number;
  profile: PreflopProfile;
  /** Unstored rows (filled with best responses by evaluatePreflopProfile). */
  unreached: PreflopUnreached;
  iterations: number;
  /** The build target (header). */
  target: number;
  exploitability: number;
  decodedExploitability: number;
}

const fromBase64 = (s: string): Uint8Array => {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

const isNumber = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

/**
 * Decodes opener `kFile` of a grid file. Throws (the loader then solves on demand, "stale") when the header is not
 * this build's (format, gridId, quant), the game or opener is invalid, or the data does not have exactly the bytes of
 * the layout rebuilt from the game (walkGridOpener), or a row's stored units exceed 200.
 */
export function decodeOpener(file: unknown, kFile: number, gridId: string = PREFLOP_GRID_ID): DecodedOpener {
  const f = file as Partial<PreflopGridFile> | null;
  if (!f || typeof f !== 'object' || f.format !== PREFLOP_GRID_FORMAT) throw new Error('preflop grid: wrong format');
  if (f.gridId !== gridId) throw new Error(`preflop grid: gridId ${String(f.gridId)} ≠ ${gridId}`);
  if (f.solver?.quant !== PREFLOP_GRID_QUANT || !isNumber(f.solver.buildTarget)) throw new Error('preflop grid: wrong solver header');
  const gg = f.game;
  if (!gg || !gg.ante) throw new Error('preflop grid: no game');
  const game: PreflopGame = { n: gg.n, stackBb: gg.stackBb, ante: { type: gg.ante.type, amount: gg.ante.amount }, openBb: gg.openBb };
  if (preflopGameErrors(game).length || !Number.isInteger(kFile) || kFile < 0 || kFile > game.n - 2) throw new Error('preflop grid: invalid game');
  const o = Array.isArray(f.openers) ? f.openers.find((x) => x?.k === kFile) : undefined;
  if (!o || typeof o.data !== 'string' || !isNumber(o.iterations) || !isNumber(o.exploitability) || !isNumber(o.decodedExploitability)) {
    throw new Error(`preflop grid: no opener ${kFile}`);
  }
  const bytes = fromBase64(o.data);
  const seats = () => new Array<null>(game.n).fill(null);
  const profile = { open: [] as Float64Array[], vsJam: seats(), vsRaise: seats(), vs3bet: seats(), vsResponderJam: seats(), vs4bet: seats() } as PreflopProfile;
  const unreached = { vsJam: seats(), vsRaise: seats(), vs3bet: seats(), vsResponderJam: seats(), vs4bet: seats() } as PreflopUnreached;
  let pos = 0;
  walkGridOpener(game, kFile, ({ key, j, actions }, stored) => {
    const nA = actions.length;
    if (pos + (nA - 1) * stored.length > bytes.length) throw new Error('preflop grid: data too short');
    const units = actions.map(() => new Uint8Array(169));
    for (let a = 0; a < nA - 1; a++) for (const h of stored) units[a][h] = bytes[pos++];
    for (const h of stored) {
      let s = 0;
      for (let a = 0; a < nA - 1; a++) s += units[a][h];
      if (s > PREFLOP_GRID_QUANT) throw new Error('preflop grid: row over 200 units');
      units[nA - 1][h] = PREFLOP_GRID_QUANT - s;
    }
    const freq = units.map((u) => Float64Array.from(u, (x) => x / PREFLOP_GRID_QUANT));
    if (key === 'open') profile.open = freq;
    else {
      profile[key][j] = freq;
      if (stored.length < 169) {
        const mask = new Uint8Array(169).fill(1);
        for (const h of stored) mask[h] = 0;
        unreached[key][j] = mask;
      }
    }
    return units;
  });
  if (pos !== bytes.length) throw new Error('preflop grid: data too long');
  return { game, k: kFile, profile, unreached, iterations: o.iterations, target: f.solver.buildTarget, exploitability: o.exploitability, decodedExploitability: o.decodedExploitability };
}
