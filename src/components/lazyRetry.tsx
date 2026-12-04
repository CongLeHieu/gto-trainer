import { ComponentType, lazy, LazyExoticComponent } from 'react';

/** Bumped by every "Thử lại" of an error boundary: lazy components that failed before it load again. */
let generation = 0;
export const retryFailedLoads = () => { generation++; };

/** `load` memoised: one call in flight or done; after a failure (rejected promise) the next call loads again. */
export function memoImport<T>(load: () => Promise<T>): () => Promise<T> {
  let loading: Promise<T> | null = null;
  return () => (loading ??= load().catch((e) => { loading = null; throw e; }));
}

/**
 * React.lazy that can retry (QA B-4 R-1): React.lazy caches a failed import for good (offline, or a redeploy replaced
 * the hashed chunk). After a failure, the first render of the stable wrapper following a retryFailedLoads() (the error
 * boundary's "Thử lại") uses a fresh lazy component, which loads the chunk again. Not swapped on the failure itself:
 * React re-renders once after an error, and a fresh lazy there would load (and fail) again and again.
 * `preload()` starts loading the chunk ahead of the first render (prefetch on hover / when likely needed); it is
 * memoised (one load in flight or done; a failed load is tried again by the next call or render) and never rejects.
 */
export function lazyRetry<C extends ComponentType<any>>(load: () => Promise<{ default: C }>): C & { preload: () => Promise<void> } {
  let failedAt = -1;
  const get = memoImport(load);
  const fresh = (): LazyExoticComponent<C> => lazy(() => get().catch((e) => { failedAt = generation; throw e; }));
  let current = fresh();
  const Wrapper = ((props: any) => {
    if (failedAt >= 0 && failedAt < generation) {
      failedAt = -1;
      current = fresh();
    }
    const Current = current;
    return <Current {...props} />;
  }) as unknown as C & { preload: () => Promise<void> };
  Wrapper.preload = () => get().then(() => {}, () => {});
  return Wrapper;
}
