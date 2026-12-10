// The worker's preflop request (docs/PREFLOP.md §8.4): one opener sub-game for the Study view. Lookup order: the
// worker LRU of sub-games (canonical key: a ring sub-game serves 6 / 7 / 8 / 9-max) → the shipped grid file (lazy fetch,
// file LRU, then the other 6 stacks of the family prefetched) → an on-demand solve. A file that fails to load
// ('fetch') or does not match this build ('stale') falls back to the solve with a note for the UI.
// Pure apart from the injected fetch, so tests run it in Node with a mocked fetch reading public/preflop/.
import type { TieEquityMatrix } from './chips';
import { lazy, lru } from './lru';
import { evaluatePreflopProfile, preflopKey, preflopOpenerErrors, PreflopGame, PreflopOpenerResult, solvePreflopOpener } from './preflop';
import { canonicalPreflop, decodeOpener, PF_GRID, preflopGridFileName, preflopGridRef, remapOpenerResult } from './preflopGrid';
import { PREFLOP_GRID_ID } from './preflopGridId';
import { preflopEquities, PreflopEquities } from './preflopStudy';

/** Why a grid setting was solved on demand: the file did not load, or it is not this build's. */
export type PreflopGridNote = 'fetch' | 'stale';

/**
 * Preflop Study answer: one opener sub-game with its equities; `source` 'grid' (shipped file; `ms` = load + decode,
 * `iterations` from the header, `exploitability` of the decoded profile) or 'solve' (on demand; `ms` = solve time);
 * `cached`: from the worker LRU; `gridNote`: a grid setting that had to be solved.
 */
export type PreflopSolution = PreflopOpenerResult & {
  ms: number; cached: boolean; equities: PreflopEquities; source: 'grid' | 'solve'; gridNote?: PreflopGridNote;
};

interface Entry { res: PreflopOpenerResult; ms: number; equities: PreflopEquities; source: 'grid' | 'solve' }

export interface PreflopServiceOptions {
  m: TieEquityMatrix;
  /** Loads and parses one grid file (name without .json); rejects on failure. */
  fetchFile: (name: string) => Promise<unknown>;
  /** The user asked to save data (navigator.connection.saveData): no prefetch. */
  saveData?: () => boolean;
  gridId?: string;
  warn?: (msg: string) => void;
}

/** URL of a grid file under the site's base. */
export const preflopGridUrl = (base: string, name: string) => `${base}preflop/${PREFLOP_GRID_ID}/${name}.json`;

export function preflopService({ m, fetchFile, saveData, gridId = PREFLOP_GRID_ID, warn }: PreflopServiceOptions) {
  /** Sub-games by canonical preflopKey, least recently used first (≈ 0.3 MB each). */
  const solved = lru<string, Entry>(32);
  /** Parsed files by name; a failed load is not kept (lazy retries on the next call). */
  const files = lru<string, () => Promise<unknown>>(32);
  const file = (name: string) => {
    let f = files.get(name);
    if (!f) files.set(name, (f = lazy(() => fetchFile(name))));
    return f();
  };
  let prefetching: Promise<void> = Promise.resolve();
  /** The other stacks of a grid family, one after another (fetch + parse only; decoding stays per request). */
  const prefetch = (g: PreflopGame) => {
    if (saveData?.()) return;
    const names = PF_GRID.stacks.filter((s) => s !== g.stackBb).map((s) => preflopGridFileName({ ...g, stackBb: s }));
    prefetching = (async () => { for (const name of names) await file(name).catch(() => undefined); })();
  };

  /** From the grid file of `ref`, or null with the reason. */
  async function fromGrid(c: ReturnType<typeof canonicalPreflop>, ref: NonNullable<ReturnType<typeof preflopGridRef>>): Promise<Entry | PreflopGridNote> {
    const t0 = performance.now();
    let json: unknown;
    try {
      json = await file(ref.file);
    } catch (e) {
      warn?.(`preflop grid: ${ref.file} not loaded (${(e as Error).message}); solving on demand`);
      return 'fetch';
    }
    try {
      const d = decodeOpener(json, ref.kFile, gridId);
      const g = c.game;
      if (d.game.n !== g.n || d.game.stackBb !== g.stackBb || d.game.openBb !== g.openBb || d.game.ante.type !== g.ante.type || d.game.ante.amount !== g.ante.amount) {
        throw new Error('preflop grid: file holds another game');
      }
      const res = evaluatePreflopProfile(m, d.game, d.k, d.profile, d.unreached, { iterations: d.iterations, target: d.target });
      return { res, ms: performance.now() - t0, equities: preflopEquities(m, res), source: 'grid' };
    } catch (e) {
      warn?.(`preflop grid: ${ref.file} rejected (${(e as Error).message}); solving on demand`);
      return 'stale';
    }
  }

  /** Opener k's sub-game of `game` (served to its table), with progress [iteration, cap] while solving. */
  async function get(game: PreflopGame, k: number, onProgress?: (it: number, cap: number) => void): Promise<PreflopSolution> {
    const errors = preflopOpenerErrors(game, k);
    if (errors.length) throw new Error(errors.join('; '));
    const c = canonicalPreflop(game, k);
    const key = preflopKey(c.game, c.k);
    const serve = (e: Entry, cached: boolean, gridNote?: PreflopGridNote): PreflopSolution => {
      const eq = c.shift ? { vsRaise: e.equities.vsRaise.slice(c.shift), vsJam: e.equities.vsJam.slice(c.shift) } : e.equities;
      return { ...remapOpenerResult(e.res, game.n), ms: e.ms, cached, equities: eq, source: e.source, ...(gridNote ? { gridNote } : {}) };
    };
    const hit = solved.get(key);
    if (hit) return serve(hit, true);
    let note: PreflopGridNote | undefined;
    const ref = preflopGridRef(game, k);
    if (ref) {
      const r = await fromGrid(c, ref);
      if (typeof r !== 'string') {
        solved.set(key, r);
        prefetch(game);
        return serve(r, false);
      }
      note = r;
    }
    const t0 = performance.now();
    const res = solvePreflopOpener(m, c.game, c.k, { onProgress });
    const entry: Entry = { res, ms: performance.now() - t0, equities: preflopEquities(m, res), source: 'solve' };
    solved.set(key, entry);
    return serve(entry, false, note);
  }

  /** `prefetched()`: the background prefetch started by the last grid answer (tests). */
  return { get, prefetched: () => prefetching };
}
