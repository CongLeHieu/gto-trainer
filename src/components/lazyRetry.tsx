import { ComponentType, lazy, LazyExoticComponent } from 'react';

/** Bumped by every "Thử lại" of an error boundary: lazy components that failed before it load again. */
let generation = 0;
export const retryFailedLoads = () => { generation++; };

/**
 * React.lazy that can retry (QA B-4 R-1): React.lazy caches a failed import for good (offline, or a redeploy replaced
 * the hashed chunk). After a failure, the first render of the stable wrapper following a retryFailedLoads() (the error
 * boundary's "Thử lại") uses a fresh lazy component, which loads the chunk again. Not swapped on the failure itself:
 * React re-renders once after an error, and a fresh lazy there would load (and fail) again and again.
 */
export function lazyRetry<C extends ComponentType<any>>(load: () => Promise<{ default: C }>): C {
  let failedAt = -1;
  const fresh = (): LazyExoticComponent<C> => lazy(() => load().catch((e) => { failedAt = generation; throw e; }));
  let current = fresh();
  return ((props: any) => {
    if (failedAt >= 0 && failedAt < generation) {
      failedAt = -1;
      current = fresh();
    }
    const Current = current;
    return <Current {...props} />;
  }) as unknown as C;
}
