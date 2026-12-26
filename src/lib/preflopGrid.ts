// The shipped preflop grid (Phase 3 batch 1b, docs/PREFLOP.md §8): which settings are precomputed, the file of a
// sub-game, the canonical sub-game of an opener (perf F-7) and the decoder of the versioned, reach-sparse, 8-bit
// quantized files in public/preflop/<gridId>/ (written by scripts/build-preflop.ts via preflopGridBuild.ts).
// Runtime code: the worker decodes (preflopService.ts), the page only asks preflopGridRef / onPreflopGridFamily.
import { positionLabels } from './chips';
import type { TieEquityMatrix } from './chips';
import { isInt, isNum, isObject } from './num';
import {
  evaluatePreflopProfile, hasLimp, PfAction, preflopGameErrors, PreflopGame, PreflopOpenerResult, PreflopProfile, PREFLOP_SEAT_NODES, PreflopCallNode, PreflopCallNodes, PreflopSeatNode,
  mapCallNodes, preflopSizes, PreflopUnreached,
} from './preflop';
import { PREFLOP_GRID_FINGERPRINT } from './preflopGridId';
import type { AnteType } from './tournament';

/**
 * File format version (header `format`). 2: per-opener `checksum` (QA P3-1b R-5). 3: the batch 2 tree (B-44, §9): vs 3-bet
 * gains the 4-bet to size, and the vs4betRaise / vs5bet infosets follow vs4bet. 4: the SB opener comes twice, raise-or-fold
 * and with the limp (B-46, entry flag `limp`). 5: cold calls and what follows them (B-47), called pots at their measured value
 * (B-49).
 */
export const PREFLOP_GRID_FORMAT = 5;
/** Strategy units per row: frequencies are stored in steps of 1/200 (0.5%). */
export const PREFLOP_GRID_QUANT = 200;

/**
 * The precomputed grid (§8.1): the standard game only (chipEV, measured pot values, raises allowed,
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

/** 64-bit FNV-1a over the string's UTF-16 code units (16-bit limbs), as 16 hex digits (pure TS, no node:crypto). */
export function fnv1a64(s: string): string {
  // Offset basis 0xcbf29ce484222325, prime 0x100000001b3 = 2^40 + 0x1b3.
  let h0 = 0x2325, h1 = 0x8422, h2 = 0x9ce4, h3 = 0xcbf2;
  for (let i = 0; i < s.length; i++) {
    h0 ^= s.charCodeAt(i);
    let t0 = h0 * 0x1b3, t1 = h1 * 0x1b3, t2 = h2 * 0x1b3 + (h0 << 8), t3 = h3 * 0x1b3 + (h1 << 8);
    t1 += t0 >>> 16; t2 += t1 >>> 16; t3 += t2 >>> 16;
    h0 = t0 & 0xffff; h1 = t1 & 0xffff; h2 = t2 & 0xffff; h3 = t3 & 0xffff;
  }
  return [h3, h2, h1, h0].map((x) => x.toString(16).padStart(4, '0')).join('');
}

/** BB ante / no ante, n ≥ 3: the sub-game of opener k depends only on the seats behind him (§8.1, "ring"). */
const isRing = (g: Pick<PreflopGame, 'n' | 'ante' | 'stacks'>) => !g.stacks && g.n >= 3 && g.ante.type !== 'classic';
const RING_N = 9;

/** The settings (all but the stack) are those of a grid family: the game is precomputed at the grid stacks. */
export function onPreflopGridFamily(g: PreflopGame): boolean {
  return !g.stacks && PF_GRID.tables.includes(g.n) && PF_GRID.opens.includes(g.openBb)
    && PF_GRID.antes.some((a) => a.type === g.ante.type && a.amount === g.ante.amount)
    && (g.flats ?? 'all') === 'all' && g.allowRaise !== false && (g.realization ?? 'measured') === 'measured';
}

/** File name (without .json) of a grid family at a stack. */
export function preflopGridFileName(g: Pick<PreflopGame, 'n' | 'ante' | 'openBb' | 'stackBb'>): string {
  const ante = PF_GRID.antes.find((a) => a.type === g.ante.type && a.amount === g.ante.amount)!.tag;
  const table = g.n === 2 ? 'hu' : isRing(g) ? 'ring' : `${g.n}max`;
  return `pf-${ante}-${table}-o${String(g.openBb)}-s${String(g.stackBb)}`;
}

/**
 * The shipped file of opener k's sub-game, or null when the game is off the grid: the file of its canonical sub-game
 * (ring files hold the 9-max game), `kFile` the opener in the file's solved game.
 */
export function preflopGridRef(g: PreflopGame, k: number): { file: string; kFile: number } | null {
  if (!onPreflopGridFamily(g) || !PF_GRID.stacks.includes(g.stackBb) || !(Number.isInteger(k) && k >= 0 && k <= g.n - 2)) return null;
  const c = canonicalPreflop(g, k);
  return { file: preflopGridFileName(c.game), kFile: c.k };
}

/**
 * The canonical sub-game of opener k (§8.1, perf F-7): with a BB ante or no ante (n ≥ 3) the 9-max game at opener
 * k + (9 − n) — the same seats behind, the same sub-game (exact in chipEV) — else the game itself. Its preflopKey is
 * the worker cache key, so a table-size change reuses solved sub-games. `shift`: seats to drop to serve it to g. The SB's
 * limp option only exists in his own sub-game: it is dropped for the other openers.
 */
export function canonicalPreflop(game: PreflopGame, k: number): { game: PreflopGame; k: number; shift: number } {
  const g = game.sbLimp && !hasLimp(game, k) ? { ...game, sbLimp: undefined } : game;
  if (!isRing(g) || g.n === RING_N) return { game: g, k, shift: 0 };
  const shift = RING_N - g.n;
  return { game: { ...g, n: RING_N }, k: k + shift, shift };
}

/** Serves a result of the canonical (9-max) game to an n-max table: drops the first 9 − n seats. */
export function remapOpenerResult<T extends PreflopOpenerResult>(res: T, n: number): T {
  const shift = res.n - n;
  if (!shift) return res;
  const out: T = { ...res, n, k: res.k - shift, labels: positionLabels(n) };
  for (const key of PREFLOP_SEAT_NODES) out[key] = res[key].slice(shift);
  out.calls = mapCallNodes(n, (key, c, i) => res.calls[key][c + shift][i + shift]);
  return out;
}

// ---------------------------------------------------------------------------------------------
// File format (§8.2)
// ---------------------------------------------------------------------------------------------

export interface PreflopGridOpener {
  /** Opener in the solved game. */
  k: number;
  /** The SB's sub-game with the limp (PreflopGame.sbLimp); absent: raise or fold. */
  limp?: true;
  iterations: number;
  /** Of the unrounded solve (≤ the build target). */
  exploitability: number;
  /** Of the decoded profile, as the loader rebuilds it (≤ PREFLOP_TARGET). */
  decodedExploitability: number;
  /** fnv1a64 of `data` (format 2): same-length corruptions of the bytes are rejected. */
  checksum: string;
  /** Base64 of the strategy bytes (walkGridOpener order). */
  data: string;
}

export interface PreflopGridFile {
  format: number;
  /**
   * The solver-side id of the build (PREFLOP_GRID_FINGERPRINT: fingerprint + format + build policy + grid). The
   * directory the file is served from is named by the content hash of all files instead (PREFLOP_GRID_ID).
   */
  gridId: string;
  solver: { fingerprint: string; buildTarget: number; quant: number };
  /** The SOLVED game (ring files: n = 9). */
  game: { n: number; stackBb: number; ante: { type: AnteType; amount: number }; openBb: number };
  openers: PreflopGridOpener[];
}

/** One infoset of an opener's data, in file order. */
export type GridInfoset = { key: 'open' | PreflopSeatNode; j: number; actions: PfAction[] } | { key: PreflopCallNode; c: number; i: number; actions: PfAction[] };

const ALL = Array.from({ length: 169 }, (_, h) => h);

/**
 * Walks opener k's infosets in file order (§8.2) with the classes stored for each: `rows` returns the infoset's units
 * (per action, 169 classes, 0..200; 0 on unstored rows), from which the later infosets' stored classes follow —
 * the builder (quantized solve) and the loader (decoded bytes) therefore agree without flags. Order: open; then per
 * responder j: vsJam, vsRaise, vs3bet (3-bet only), vsResponderJam, vs4bet (3-bet only), vs4betRaise and vs5bet (4-bet
 * to size only; format 3); last, with an SB limp, vsLimp, vsIso (iso-raise only), vsLimpJam and vsLimpRaise (iso-raise
 * only); then, per seat c that calls, 3-bets or jams and seat i behind him, the PREFLOP_CALL_NODES (those after a 3-bet or
 * a squeeze to size when it fits the stack), a seat's later rows only for the classes that come there.
 * Reach-sparse: vs3bet / vsResponderJam rows only for the classes the opener raises, vs4bet /
 * vs4betRaise rows only for the classes j 3-bets, vs5bet rows only for the classes the opener raises and 4-bets, vsIso /
 * vsLimpJam rows only for the classes he limps, vsLimpRaise rows only for the classes the BB raises.
 * vsJam and vsRaise always store all 169 rows, even when the opener never jams / raises (deviation from §8.2, which
 * omitted them): their counterfactual values are weighted by the opener's reach, so with zero reach every action is
 * worth 0 and a best-response fill would pick fold — the opener's untaken jam then looks like a free steal (decoded
 * exploitability 2.36 bb on 9-max 40bb UTG). Storing the solver's rows keeps the decoded profile ≤ PREFLOP_TARGET.
 */
export function walkGridOpener(g: PreflopGame, k: number, rows: (inf: GridInfoset, stored: number[]) => Uint8Array[]): void {
  const sz = preflopSizes(g, k);
  const limp = hasLimp(g, k);
  const uo = rows({ key: 'open', j: k, actions: limp ? ['fold', 'call', 'raise', 'allin'] : ['fold', 'raise', 'allin'] }, ALL);
  const raised = ALL.filter((h) => uo[limp ? 2 : 1][h] > 0);
  /** Per seat: the classes that call the open, and that 3-bet it. */
  const called: number[][] = [], threeBet: number[][] = [];
  for (let j = k + 1; j < g.n; j++) {
    const tb = sz.threeBet[j] !== null, fb = tb && sz.fourBet[j] !== null;
    const acts: PfAction[] = ['fold'];
    if (g.flats !== 'bb' || j === g.n - 1) acts.push('call');
    if (tb) acts.push('raise');
    acts.push('allin');
    rows({ key: 'vsJam', j, actions: ['fold', 'call'] }, ALL);
    const ur = rows({ key: 'vsRaise', j, actions: acts }, ALL), uc = ur[acts.indexOf('call')];
    called[j] = uc ? ALL.filter((x) => uc[x] > 0) : [];
    const u3 = tb ? rows({ key: 'vs3bet', j, actions: fb ? ['fold', 'call', 'raise', 'allin'] : ['fold', 'call', 'allin'] }, raised) : null;
    rows({ key: 'vsResponderJam', j, actions: ['fold', 'call'] }, raised);
    if (tb) {
      const r3 = ur[acts.indexOf('raise')];
      const threeBets = threeBet[j] = ALL.filter((x) => r3[x] > 0);
      rows({ key: 'vs4bet', j, actions: ['fold', 'call'] }, threeBets);
      if (fb) {
        rows({ key: 'vs4betRaise', j, actions: ['fold', 'call', 'allin'] }, threeBets);
        rows({ key: 'vs5bet', j, actions: ['fold', 'call'] }, raised.filter((h) => u3![2][h] > 0));
      }
    }
  }
  for (let c = k + 1; c < g.n - 1; c++) for (let i = c + 1; i < g.n; i++) {
    const at = (key: PreflopCallNode, actions: PfAction[], stored: number[]) => rows({ key, c, i, actions }, stored);
    const answer: PfAction[] = ['fold', 'call'];
    if (sz.threeBet[c] !== null) {
      at('cold3bet', ['fold', 'allin'], ALL);
      at('vsCold4bet', answer, raised);
      at('threeBetVsCold', answer, threeBet[c]);
      at('threeBetVsBoth', answer, threeBet[c]);
    }
    at('coldJam', answer, ALL);
    at('vsColdCall', answer, raised);
    if (g.flats === 'bb') continue;
    const squeeze = sz.squeeze[c][i] !== null;
    const acts: PfAction[] = ['fold', ...(i === g.n - 1 ? ['call' as const] : []), ...(squeeze ? ['raise' as const] : []), 'allin'];
    const ui = at('vsCall', acts, ALL);
    if (squeeze) {
      const us = ui[acts.indexOf('raise')], squeezed = ALL.filter((x) => us[x] > 0);
      at('vsSqueeze', ['fold', 'call', 'allin'], raised);
      at('callVsSqueeze', ['fold', 'call', 'allin'], called[c]);
      for (const key of ['callVsCalled', 'callVsBackJam'] as const) at(key, answer, called[c]);
      for (const key of ['squeezeVsJam', 'squeezeVsCallJam', 'squeezeVsBoth'] as const) at(key, answer, squeezed);
    }
    at('vsSqueezeJam', answer, raised);
    for (const key of ['callVsSqueezeJam', 'callVsJamCalled'] as const) at(key, answer, called[c]);
  }
  if (!limp) return;
  const j = g.n - 1, limped = ALL.filter((h) => uo[1][h] > 0);
  const ul = rows({ key: 'vsLimp', j, actions: sz.iso !== null ? ['call', 'raise', 'allin'] : ['call', 'allin'] }, ALL);
  if (sz.iso !== null) rows({ key: 'vsIso', j, actions: ['fold', 'call', 'allin'] }, limped);
  rows({ key: 'vsLimpJam', j, actions: ['fold', 'call'] }, limped);
  if (sz.iso !== null) rows({ key: 'vsLimpRaise', j, actions: ['fold', 'call'] }, ALL.filter((x) => ul[1][x] > 0));
}

export interface DecodedOpener {
  game: PreflopGame;
  k: number;
  profile: PreflopProfile;
  /** The actions of every stored infoset (profile layout: seat-indexed, null where the profile is). */
  actions: { open: PfAction[]; calls: PreflopCallNodes<PfAction[]> } & Record<PreflopSeatNode, (PfAction[] | null)[]>;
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

/**
 * Decodes opener `kFile` of a grid file (`limp`: the SB's sub-game with the limp). Throws (the loader then solves on demand, "stale") when the header is not
 * this build's (format, gridId = `fingerprint`, quant), the game or opener is invalid, `iterations` is not a
 * non-negative integer, the data does not match its checksum or does not have exactly the bytes of the layout rebuilt
 * from the game (walkGridOpener), or a row's stored units exceed 200.
 */
export function decodeOpener(file: unknown, kFile: number, fingerprint: string = PREFLOP_GRID_FINGERPRINT, limp = false): DecodedOpener {
  if (!isObject(file) || file.format !== PREFLOP_GRID_FORMAT) throw new Error('preflop grid: wrong format');
  const f = file as Partial<PreflopGridFile>;
  if (f.gridId !== fingerprint) throw new Error(`preflop grid: gridId ${String(f.gridId)} ≠ ${fingerprint}`);
  if (f.solver?.quant !== PREFLOP_GRID_QUANT || !isNum(f.solver.buildTarget)) throw new Error('preflop grid: wrong solver header');
  const gg = f.game;
  if (!gg || !gg.ante) throw new Error('preflop grid: no game');
  const game: PreflopGame = { n: gg.n, stackBb: gg.stackBb, ante: { type: gg.ante.type, amount: gg.ante.amount }, openBb: gg.openBb, ...(limp ? { sbLimp: true } : {}) };
  if (preflopGameErrors(game).length || !Number.isInteger(kFile) || kFile < 0 || kFile > game.n - 2) throw new Error('preflop grid: invalid game');
  const o = Array.isArray(f.openers) ? f.openers.find((x) => x?.k === kFile && (x.limp === true) === limp) : undefined;
  if (!o || typeof o.data !== 'string' || !isNum(o.iterations) || !isNum(o.exploitability) || !isNum(o.decodedExploitability)) {
    throw new Error(`preflop grid: no opener ${kFile}`);
  }
  if (!isInt(o.iterations) || o.iterations < 0) throw new Error('preflop grid: invalid iterations');
  if (o.checksum !== fnv1a64(o.data)) throw new Error('preflop grid: checksum mismatch');
  const bytes = fromBase64(o.data);
  const seatRecord = <V>() => Object.fromEntries(PREFLOP_SEAT_NODES.map((key) => [key, new Array<V | null>(game.n).fill(null)])) as Record<PreflopSeatNode, (V | null)[]>;
  const none = <V>() => mapCallNodes<V>(game.n, () => null);
  const profile: PreflopProfile = { open: [], calls: none(), ...seatRecord<Float64Array[]>() };
  const unreached: PreflopUnreached = { calls: none(), ...seatRecord<Uint8Array>() };
  const acts: DecodedOpener['actions'] = { open: [], calls: none(), ...seatRecord<PfAction[]>() };
  let pos = 0;
  walkGridOpener(game, kFile, (inf, stored) => {
    const { key, actions } = inf;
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
    // Unstored rows (filled with the best response at load) start as pure fold, a valid strategy, never all-zero
    // (QA B-44a R-1: an all-zero vs-5-bet row valued the opener's 4-bet as if a 5-bet jam left him 0 chips).
    if (stored.length < 169) {
      const isStored = new Uint8Array(169);
      for (const h of stored) isStored[h] = 1;
      for (let h = 0; h < 169; h++) if (!isStored[h]) units[0][h] = PREFLOP_GRID_QUANT;
    }
    const freq = units.map((u) => Float64Array.from(u, (x) => x / PREFLOP_GRID_QUANT));
    const mask = stored.length < 169 ? new Uint8Array(169).fill(1) : null;
    if (mask) for (const h of stored) mask[h] = 0;
    if (key === 'open') { profile.open = freq; acts.open = actions; } else if ('c' in inf) {
      const { c, i } = inf;
      profile.calls[inf.key][c][i] = freq; acts.calls[inf.key][c][i] = actions; unreached.calls[inf.key][c][i] = mask;
    } else {
      const { j } = inf, seat = key as PreflopSeatNode;
      profile[seat][j] = freq; acts[seat][j] = actions; unreached[seat][j] = mask;
    }
    return units;
  });
  if (pos !== bytes.length) throw new Error('preflop grid: data too long');
  return { game, k: kFile, profile, actions: acts, unreached, iterations: o.iterations, target: f.solver.buildTarget, exploitability: o.exploitability, decodedExploitability: o.decodedExploitability };
}

/** EVs + exploitability of a decoded opener as the loader serves them (evaluatePreflopProfile: best-response fill, two passes). */
export const evaluateDecoded = (m: TieEquityMatrix, d: DecodedOpener): PreflopOpenerResult =>
  evaluatePreflopProfile(m, d.game, d.k, d.profile, d.unreached, { iterations: d.iterations, target: d.target });
