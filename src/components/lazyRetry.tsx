import { ComponentType, createContext, ReactNode, useContext, useEffect, useReducer } from 'react';

/** Bumped by every "Thử lại" of an error boundary: lazy components that failed before it load again. */
let generation = 0;
export const retryFailedLoads = () => { generation++; };

/** `load` memoised: one call in flight or done; after a failure (rejected promise) the next call loads again. */
export function memoImport<T>(load: () => Promise<T>): () => Promise<T> {
  let loading: Promise<T> | null = null;
  return () => (loading ??= load().catch((e) => { loading = null; throw e; }));
}

/** What a lazyRetry component shows while its chunk loads: set by the nearest <Loading>. */
const LoadingFallback = createContext<ReactNode>(null);
export const Loading = ({ fallback, children }: { fallback: ReactNode; children: ReactNode }) => (
  <LoadingFallback.Provider value={fallback}>{children}</LoadingFallback.Provider>
);

/**
 * A lazy component that can retry, without React.lazy / Suspense: React 19 keeps a Suspense fallback on screen for at
 * least 300 ms, even when the chunk is already there (QA B-79 R-1). Here a loaded chunk renders at once, and a chunk that
 * arrives later replaces the `<Loading>` fallback at once.
 * A failed load (offline, or a redeploy replaced the hashed chunk) throws to the error boundary on every render until
 * retryFailedLoads() (the boundary's "Thử lại"); the next render loads the chunk again (QA B-4 R-1). Not sooner: React
 * re-renders once after an error, and loading again there would load (and fail) again and again.
 * `preload()` starts loading the chunk ahead of the first render (prefetch on hover / when likely needed); it is
 * memoised (one load in flight or done; a failed load is tried again by the next call or render) and never rejects.
 */
export function lazyRetry<C extends ComponentType<any>>(load: () => Promise<{ default: C }>): C & { preload: () => Promise<void> } {
  let loaded: ComponentType<any> | null = null;
  let failure: { error: unknown; at: number } | null = null;
  const get = memoImport(() => load().then((m) => { loaded = m.default; }));
  const start = () => get().catch((error) => { failure = { error, at: generation }; });
  const Wrapper = ((props: any) => {
    const fallback = useContext(LoadingFallback);
    const [, update] = useReducer((n: number) => n + 1, 0);
    if (failure && failure.at < generation) failure = null;
    const Loaded = loaded;
    const settled = !!(Loaded || failure);
    if (!settled) void start();
    useEffect(() => {
      if (settled) return;
      let alive = true;
      // Settled between this render and the effect: `loaded` / `failure` is set, show it; else wait for the same load.
      void (loaded || failure ? Promise.resolve() : start()).then(() => { if (alive) update(); });
      return () => { alive = false; };
    }, [settled]);
    if (failure) throw failure.error;
    return Loaded ? <Loaded {...props} /> : fallback;
  }) as unknown as C & { preload: () => Promise<void> };
  Wrapper.preload = () => get().catch(() => {});
  return Wrapper;
}
