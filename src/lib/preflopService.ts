// The worker's preflop request (docs/PREFLOP.md §8.4): one opener sub-game for the Study view. Lookup order: the
// worker LRU of sub-games (canonical key: a ring sub-game serves 6 / 7 / 8 / 9-max) → the shipped grid file (lazy fetch,
// file LRU, then the other 6 stacks of the family prefetched, nearest first) → an on-demand solve. A file that does not
// load ('fetch': network error or timeout) or is not usable ('stale': 4xx, not JSON, not this build's, corrupt, or its
// decoded profile misses PREFLOP_TARGET) falls back to the solve with a note for the UI; after a 'fetch' fallback the
// next request for that spot tries the grid again.
// Pure apart from the injected fetch, so tests run it in Node with a mocked fetch reading public/preflop/.
import type { TieEquityMatrix } from './chips';
import { lazy, lru } from './lru';
import { mapCallNodes, preflopKey, preflopOpenerErrors, PreflopGame, PreflopOpenerResult, PreflopProfile, PREFLOP_WAITING_TARGET, resultProfile, solvePreflopOpener } from './preflop';
import { canonicalPreflop, decodeOpener, evaluateDecoded, fnv1a64, PF_GRID, preflopGridFileName, preflopGridRef, remapOpenerResult } from './preflopGrid';
import { PREFLOP_GRID_FINGERPRINT, PREFLOP_GRID_ID } from './preflopGridId';
import { besideShort, openerRanges, PF_SEAT_KINDS, preflopEquities, PreflopEquities } from './preflopStudy';
import type { MultiGame } from './pushfoldMulti';
import type { PreflopIcmPayoff } from './preflopIcm';

/** Why a grid setting was solved on demand: the file did not load (network / timeout), or it is not usable. */
export type PreflopGridNote = 'fetch' | 'stale';
/** Where a Preflop Study answer came from: the shipped grid file or an on-demand solve. */
export type PreflopSource = 'grid' | 'solve';

/**
 * Preflop Study answer: one opener sub-game with its equities; `source` 'grid' (shipped file; `ms` = load + decode,
 * `iterations` from the header, `exploitability` of the decoded profile) or 'solve' (on demand; `ms` = solve time);
 * `cached`: from the worker LRU; `gridNote`: a grid setting that had to be solved (kept on cache hits).
 */
export type PreflopSolution = PreflopOpenerResult & {
  /** The opener's raise reaching each responder seat (openerRanges): his range in a pot that responder plays. */
  raiseReach: (number[] | null)[];
  ms: number; cached: boolean; equities: PreflopEquities; source: PreflopSource; gridNote?: PreflopGridNote;
  /** ICM answer (B-44b, getIcm): the chipEV answer of the same spot, for the comparison, and ICM details. */
  icm?: PreflopIcmInfo;
};

/**
 * ICM details of an answer: the chipEV answer it is compared with, the prize pool share of a bb, `chain`:
 * how the later openers play — 'icm' (full backward chain) or 'chipEV'
 * (their chipEV strategies: the opener's fold value is slightly high, his ICM range slightly too tight).
 */
/** `chipEv`: the same table without the prizes, unless the request was `lean`. */
export interface PreflopIcmInfo { chipEv?: PreflopSolution; chipValue: number; chain: 'icm' | 'chipEV' }

/**
 * An ICM request whose later openers' chipEV answers would have to be solved on demand (the grid did not load): failed
 * fast instead of several silent solves (QA B-44b R-4).
 */
export const ICM_GRID_FAILED = 'ICM cần dữ liệu tính sẵn của bàn này nhưng không tải / đọc được (mạng?) — thử lại sau, hoặc xem chipEV.';

interface Entry { res: PreflopOpenerResult; ms: number; equities: PreflopEquities; source: PreflopSource; gridNote?: PreflopGridNote; icm?: Omit<PreflopIcmInfo, 'chipEv'> }

/** An entry of the canonical game served to an n-max table: result and equities drop the first res.n − n seats alike. */
function remapEntry(e: Entry, n: number): Entry {
  const shift = e.res.n - n;
  if (!shift) return e;
  const equities = {
    ...Object.fromEntries(PF_SEAT_KINDS.map((kind) => [kind, e.equities[kind].slice(shift)])),
    calls: mapCallNodes(n, (key, c, i) => e.equities.calls[key][c + shift][i + shift]),
  } as PreflopEquities;
  return { ...e, res: remapOpenerResult(e.res, n), equities };
}

export interface PreflopServiceOptions {
  m: TieEquityMatrix;
  /**
   * Loads and parses one grid file (name without .json); rejects on failure — with a PreflopGridFileError when the
   * server answered but the file is not usable (fetchGridJson).
   */
  fetchFile: (name: string) => Promise<unknown>;
  /** The user asked to save data (navigator.connection.saveData): no prefetch. */
  saveData?: () => boolean;
  /** The headers' solver-side id this build accepts (PREFLOP_GRID_FINGERPRINT). */
  fingerprint?: string;
  warn?: (msg: string) => void;
}

/** URL of a grid file under the site's base (directory `gridId`, the content hash PREFLOP_GRID_ID by default). */
export const preflopGridUrl = (base: string, name: string, gridId: string = PREFLOP_GRID_ID) => `${base}preflop/${gridId}/${name}.json`;

/** A grid file the server answered for but that cannot be used (4xx, not JSON): the loader reports 'stale', not 'fetch'. */
export class PreflopGridFileError extends Error {
  name = 'PreflopGridFileError';
}

/** A grid load that does not complete within this time (stalled connection) fails like a network error (QA P3-1b R-2). */
export const PREFLOP_FETCH_TIMEOUT_MS = 8000;

/**
 * Fetches and parses a grid file, aborted after `timeoutMs`. Network errors, the timeout and 5xx reject with a plain
 * Error ('fetch'); 4xx and a body that is not JSON (truncated, an HTML page from a proxy) with PreflopGridFileError.
 */
export async function fetchGridJson(
  url: string, doFetch: (url: string, init: RequestInit) => Promise<Response> = (u, i) => fetch(u, i), timeoutMs = PREFLOP_FETCH_TIMEOUT_MS,
): Promise<unknown> {
  const signal = typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(timeoutMs) : undefined;
  const r = await doFetch(url, { signal });
  if (!r.ok) throw r.status >= 400 && r.status < 500 ? new PreflopGridFileError(`HTTP ${r.status}`) : new Error(`HTTP ${r.status}`);
  const text = await r.text(); // a stalled body rejects with the timeout
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new PreflopGridFileError(`not JSON (${(e as Error).message})`);
  }
}

/** The other grid stacks of a family, nearest to `stackBb` first (ties: the smaller stack), for the prefetch (perf F-3). */
export const prefetchOrder = (stackBb: number): number[] => {
  const at = PF_GRID.stacks.indexOf(stackBb);
  const dist = (s: number) => Math.abs(PF_GRID.stacks.indexOf(s) - at);
  return PF_GRID.stacks.filter((s) => s !== stackBb).sort((a, b) => dist(a) - dist(b) || a - b);
};

/** See roughOpener. */
const ROUGH_TARGET = 0.02, ROUGH_ITERATIONS = 100;

/** Early seats have the big trees (10–30 s to PREFLOP_TARGET). */
const waitingTarget = (g: PreflopGame, k: number) => (g.n - k > 6 ? PREFLOP_WAITING_TARGET : undefined);

export function preflopService({ m, fetchFile, saveData, fingerprint = PREFLOP_GRID_FINGERPRINT, warn }: PreflopServiceOptions) {
  /** Sub-games by canonical preflopKey, least recently used first (up to 3 MB each). */
  const solved = lru<string, Entry>(16);
  /** Parsed files by name; a failed load is not kept (lazy retries on the next call). */
  const files = lru<string, () => Promise<unknown>>(32);
  const file = (name: string) => {
    let f = files.get(name);
    if (!f) files.set(name, (f = lazy(() => fetchFile(name))));
    return f();
  };
  let prefetching: Promise<void> = Promise.resolve();
  /** Bumped by every prefetch and off-grid request: an older family's queue stops at its next file (perf F-3). */
  let generation = 0;
  /** The family the running prefetch belongs to (its file name at stack 0). */
  let prefetchFamily = '';
  const familyOf = (g: PreflopGame) => preflopGridFileName({ ...g, stackBb: 0 });
  /** The other stacks of a grid family, nearest first, one after another (fetch + parse only; decoding stays per request). */
  const prefetch = (g: PreflopGame) => {
    if (saveData?.()) return;
    const gen = ++generation;
    prefetchFamily = familyOf(g);
    const names = prefetchOrder(g.stackBb).map((s) => preflopGridFileName({ ...g, stackBb: s }));
    prefetching = (async () => {
      for (const name of names) {
        if (gen !== generation) return;
        await file(name).catch(() => undefined);
      }
    })();
  };

  /** The entry of the canonical sub-game `c` (on the grid) from its file, or the reason it could not be used (PreflopGridNote). */
  async function fromGrid(c: ReturnType<typeof canonicalPreflop>): Promise<Entry | PreflopGridNote> {
    const t0 = performance.now();
    const name = preflopGridFileName(c.game);
    let json: unknown;
    try {
      json = await file(name);
    } catch (e) {
      const bad = e instanceof PreflopGridFileError;
      warn?.(`preflop grid: ${name} ${bad ? 'unusable' : 'not loaded'} (${(e as Error).message}); solving on demand`);
      return bad ? 'stale' : 'fetch';
    }
    try {
      const d = decodeOpener(json, c.k, fingerprint, c.game.sbLimp === true);
      if (preflopKey(d.game, d.k) !== preflopKey(c.game, c.k)) throw new Error('preflop grid: file holds another game');
      const res = evaluateDecoded(m, d);
      // QA P3-1b R-1: a stored strategy that this solver rates above the on-demand target is not this model's answer
      // (a solver change the fingerprint missed, or a corrupt file): never served as 'grid'.
      if (!res.converged) throw new Error(`preflop grid: decoded exploitability ${res.exploitability} above the on-demand target`);
      return { res, ms: performance.now() - t0, equities: preflopEquities(m, res), source: 'grid' };
    } catch (e) {
      warn?.(`preflop grid: ${name} rejected (${(e as Error).message}); solving on demand`);
      return 'stale';
    }
  }

  /**
   * Opener k's sub-game of `game` (served to its table), with progress [iteration, cap] while solving. `gridOnly` (ICM
   * requests): a grid setting whose file cannot be used throws ICM_GRID_FAILED instead of solving on demand.
   */
  async function get(game: PreflopGame, k: number, onProgress?: (it: number, cap: number) => void, gridOnly = false): Promise<PreflopSolution> {
    const errors = preflopOpenerErrors(game, k);
    if (errors.length) throw new Error(errors.join('; '));
    const c = canonicalPreflop(game, k);
    const key = preflopKey(c.game, c.k);
    const serve = (entry: Entry, cached: boolean): PreflopSolution => {
      const e = remapEntry(entry, game.n);
      return { ...e.res, raiseReach: openerRanges(m, e.res, 'vsRaise'), ms: e.ms, cached, equities: e.equities, source: e.source, ...(e.gridNote ? { gridNote: e.gridNote } : {}) };
    };
    const hit = solved.get(key);
    const onGrid = preflopGridRef(game, k) !== null;
    // Settings off the grid, or another family (also when served from the LRU): the previous family's prefetch stops (perf F-3).
    if (!onGrid || familyOf(game) !== prefetchFamily) generation++;
    // A solve cached after a failed load (QA P3-1b T-4) does not stand in for the grid: the grid is tried again first.
    if (hit && !(onGrid && hit.gridNote === 'fetch')) return serve(hit, true);
    let note: PreflopGridNote | undefined;
    if (onGrid) {
      const r = await fromGrid(c);
      if (typeof r !== 'string') {
        solved.set(key, r);
        prefetch(game);
        return serve(r, false);
      }
      if (hit) return serve(hit, true);
      if (gridOnly) throw new Error(ICM_GRID_FAILED);
      note = r;
    }
    const t0 = performance.now();
    const res = besideShort(solvePreflopOpener(m, c.game, c.k, { onProgress, target: waitingTarget(c.game, c.k) }));
    const entry: Entry = { res, ms: performance.now() - t0, equities: preflopEquities(m, res), source: 'solve', ...(note ? { gridNote: note } : {}) };
    solved.set(key, entry);
    return serve(entry, false);
  }

  /**
   * Own stacks are never on the grid: the later openers of an early seat's fold value are solved here, up to six of them. The value needs
   * their ranges to a few percent only, so they stop early (a cached full answer is used as it is).
   */
  const roughOpener = (game: PreflopGame, j: number) => {
    const c = canonicalPreflop(game, j);
    return solved.get(preflopKey(c.game, c.k))?.res ?? solvePreflopOpener(m, c.game, c.k, { target: ROUGH_TARGET, maxIterations: ROUGH_ITERATIONS });
  };

  /** ICM payoffs by ICM game (their evaluations cached by stack multiset are shared by the openers of one table). */
  const payoffs = lru<string, PreflopIcmPayoff>(4);
  /** Fold-value chains by (game, ICM game, chain kind): opener j → his fold value (QA B-44b R-3; n floats each). */
  const chains = lru<string, Map<number, Float64Array>>(8);
  const icmModule = lazy(() => import('./preflopIcm'));

  /**
   * Opener k's sub-game of `game` with the ICM payoffs of `icm` (PREFLOP.md §9.5), solved on demand at the table size
   * (folded seats keep their chips: no canonical ring game). The later openers are ICM-solved (their own getIcm answers)
   * when there are at most PF_ICM_FULL_CHAIN_MAX of them, else they play their chipEV answers (get: the grid on grid
   * settings; QA B-44b R-4: a grid file that cannot be used fails the request instead of several silent solves). Fold
   * values are cached per table (R-3). Progress: [iteration, cap] of the ICM solve.
   */
  async function getIcm(game: PreflopGame, k: number, icm: MultiGame, onProgress?: (it: number, cap: number) => void, lean = false): Promise<PreflopSolution> {
    const errors = preflopOpenerErrors(game, k);
    const mod = await icmModule();
    errors.push(...mod.preflopIcmGameErrors(game, icm));
    if (errors.length) throw new Error(errors.join('; '));
    const icmKey = fnv1a64(JSON.stringify([icm.stacks, icm.ante, icm.mode, icm.payouts, icm.field ?? [], icm.bounty ?? null]));
    const key = `${preflopKey(game, k)}|icm:${icmKey}`;
    const chipEv = lean ? undefined : await get(game, k, undefined, true); // for the comparison in Study
    const serve = (e: Entry, cached: boolean): PreflopSolution => ({ ...e.res, raiseReach: openerRanges(m, e.res, 'vsRaise'), ms: e.ms, cached, equities: e.equities, source: e.source, icm: { ...e.icm!, ...(chipEv ? { chipEv } : {}) } });
    const hit = solved.get(key);
    if (hit) return serve(hit, true);
    const t0 = performance.now();
    const chain = mod.preflopIcmFullChain(game.n, k) ? 'icm' : 'chipEV';
    const full = chain === 'icm';
    let payoff = payoffs.get(icmKey);
    if (!payoff) payoffs.set(icmKey, (payoff = mod.preflopIcmPayoff(icm)));
    const chainKey = `${preflopKey(game, -1)}|icm:${icmKey}|${chain}`;
    let memo = chains.get(chainKey);
    if (!memo) chains.set(chainKey, (memo = new Map()));
    const later: PreflopProfile[] = [];
    for (const j of mod.preflopFoldChainNeed(game.n, k, memo)) {
      later[j] = resultProfile(full ? await getIcm(game, j, icm, undefined, lean) : game.stacks ? roughOpener(game, j) : await get(game, j, undefined, true));
    }
    const foldValue = mod.preflopFoldValue(m, game, k, (j) => later[j], payoff, memo);
    const res = besideShort(solvePreflopOpener(m, game, k, { onProgress, payoff, foldValue, target: waitingTarget(game, k) }));
    const entry: Entry = {
      res, ms: performance.now() - t0, equities: preflopEquities(m, res), source: 'solve',
      icm: { chipValue: payoff.chipValue, chain },
    };
    solved.set(key, entry);
    return serve(entry, false);
  }

  /** `prefetched()`: the background prefetch started by the last grid answer (tests). */
  return { get, getIcm, prefetched: () => prefetching };
}
