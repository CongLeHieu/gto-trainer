// Shared request handling of the Study views (push/fold StudyTab and PreflopStudy, QA P3-1a R-1 / R-3 / R-6): one
// latest-only worker channel per view, Solve / Huỷ, the debounced automatic solve when the spot changes, and an
// optional main-thread cache of answers. The state lives in the view's module store, so it outlives the component.
import { useEffect, useRef } from 'react';
import { CancelLatest, ComputeRequest, computeLatest } from '../lib/compute';
import { workerErrorMessage } from '../lib/workerError';

/** The request fields a view's module store holds. */
export interface SolveState<S> {
  solved: S | null;
  progress: [number, number] | null;
  err: string;
  /**
   * Key of the latest request while it is waiting or running (the status and Huỷ are shown for that spot only);
   * `started`: sent to the worker (false while it waits behind another request of the channel, QA P3-1b R-3).
   */
  running: { key: string; started: boolean } | null;
  /** A cancelled request is not started again automatically (until the spot changes). */
  cancelledKey: string;
}

/** The request fields of a view's module store before any request (spread into its moduleStore). */
export const initialSolveState = <S>(): SolveState<S> => ({ solved: null, progress: null, err: '', running: null, cancelledKey: '' });

/** The view has been open this long before its first automatic solve. */
const ENTER_MS = 300;

interface Store<S> { get(): SolveState<S>; set(patch: Partial<SolveState<S>>): void; use(): SolveState<S> }

/**
 * The solve controller of one view. `cache` (key → answer): answers that land after the user moved on are kept there
 * and not shown; going back to them needs no request. Without a cache the latest answer is always shown (the view
 * marks it stale when the spot has changed).
 */
export function latestSolver<S extends { key: string }, R>(store: Store<S>, channel: string, cache?: { get(k: string): S | undefined; set(k: string, v: S): void }) {
  let autoTimer: ReturnType<typeof setTimeout> | undefined;
  /** The key the view currently shows / wants. */
  let wantedKey = '';
  /** Cancels the latest request (computeLatest). */
  let cancelLatest: CancelLatest | null = null;
  /**
   * The controller shared by the requests in flight / queued since the channel was last idle: Huỷ aborts them all in
   * the worker (QA P3-1a R-1). A spot change does NOT abort (that would restart the worker and drop its caches, QA B-5
   * F-2/F-3): computeLatest queues the new spot behind the running solve, whose result is cached.
   */
  let ctl: AbortController | null = null;
  /**
   * What the latest request solves when that takes seconds (FGS), else ''. A spot that needs other work aborts it
   * (cooperatively, the worker keeps its caches); another node of the same game waits for it and is then a cache hit.
   */
  let slowWork = '';
  /** The running request was started by useAutoSolve, not by the player's Giải button. */
  let auto = false, starting = false;
  const done = (patch: Partial<SolveState<S>> = {}) => store.set({ running: null, progress: null, ...patch });

  /**
   * Requests `key` (no-op while it is the running request); `toSolved` turns the worker's answer into the view's.
   * `slow`: names the work of a request that takes seconds; a later request with other work replaces it instead of waiting.
   */
  function solve(key: string, req: ComputeRequest, toSolved: (result: R) => S, slow = '') {
    clearTimeout(autoTimer);
    const st = store.get();
    if (st.running?.key === key) return;
    if (st.running && slowWork && slowWork !== slow) ctl?.abort();
    slowWork = slow;
    auto = starting;
    if (!ctl || ctl.signal.aborted) ctl = new AbortController();
    store.set({ running: { key, started: false }, err: '', progress: null, cancelledKey: '' });
    cancelLatest = computeLatest<R>(channel, req, ({ result, error }) => {
      ctl = null; // the channel's latest call is done: nothing else is in flight
      const shown = !cache || wantedKey === key;
      if (error !== undefined) return done(shown ? { err: workerErrorMessage(error) } : {});
      const s = toSolved(result);
      cache?.set(key, s);
      done(shown ? { solved: s } : {});
    }, {
      onProgress: (d, t) => store.set({ progress: [d, t] }),
      onStart: () => { if (store.get().running?.key === key) store.set({ running: { key, started: true } }); },
      signal: ctl.signal,
    });
  }

  /** Huỷ: stops every request of the shared controller in the worker; the cancelled spot is not solved again automatically. */
  function abort() {
    const { running } = store.get();
    if (!running) return;
    // A pending automatic solve is dropped too, and the spot on screen is the cancelled one (it may not be the running
    // request's yet while the stack slider is debounced).
    clearTimeout(autoTimer);
    ctl?.abort();
    done({ cancelledKey: wantedKey || running.key });
  }

  /**
   * Solves `key` as soon as it changes (debounced by `debounceMs` when `slider` changed, e.g. a stack slider) unless it
   * is blocked (invalid input), already solved (shown or cached), running, or was cancelled. `start` sends the request.
   * The worker is shared with every other view (B-117): a view only passed through solves nothing (ENTER_MS), and with `stopOnLeave` (kinds the
   * worker stops cooperatively, compute.ts) an automatic solve ends when the player leaves; it starts again when he is back.
   */
  function useAutoSolve(key: string, { blocked, slider, debounceMs, start, stopOnLeave = false }: { blocked: boolean; slider: number; debounceMs: number; start: () => void; stopOnLeave?: boolean }) {
    const { cancelledKey } = store.use();
    const lastSlider = useRef(slider), entered = useRef(false);
    useEffect(() => () => {
      if (!stopOnLeave || !auto || !store.get().running) return;
      ctl?.abort();
      done();
    }, [stopOnLeave]);
    useEffect(() => {
      const moved = lastSlider.current !== slider;
      lastSlider.current = slider;
      wantedKey = key;
      const st = store.get();
      const hit = cache?.get(key);
      if (hit !== undefined) {
        if (st.solved !== hit || st.err) store.set({ solved: hit, err: '' });
        // A request for a spot the user has left that is still waiting behind another solve is dropped (it would hold
        // the worker for seconds; QA P3-1a T-3). One already running finishes and lands in the cache.
        if (st.running && st.running.key !== key && cancelLatest?.({ ifWaiting: true })) done();
        return;
      }
      // Back on a solved spot: a cancelled one may start by itself again when the user returns to it.
      if (st.solved?.key === key && st.cancelledKey && st.cancelledKey !== key) store.set({ cancelledKey: '' });
      // ... and a slow solve of the spot he left is not worth waiting for.
      if (st.solved?.key === key && st.running && st.running.key !== key && slowWork) {
        ctl?.abort();
        done();
      }
      if (blocked || st.solved?.key === key || st.running?.key === key || st.cancelledKey === key) return;
      clearTimeout(autoTimer);
      const wait = entered.current ? 0 : ENTER_MS;
      entered.current = true;
      autoTimer = setTimeout(() => { starting = true; try { start(); } finally { starting = false; } }, moved ? debounceMs : wait);
      return () => clearTimeout(autoTimer);
    }, [key, blocked, cancelledKey]);
  }

  return { solve, abort, useAutoSolve };
}
