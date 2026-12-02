import { useSyncExternalStore } from 'react';

/**
 * Module-level state that outlives the component (switching tabs / views unmounts it): a running solve keeps updating
 * it and the result is there when the view comes back (QA B-3 R-6).
 */
export function moduleStore<T extends object>(initial: T) {
  let state = initial;
  const listeners = new Set<() => void>();
  const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
  const get = () => state;
  return {
    get,
    set(patch: Partial<T>) {
      state = { ...state, ...patch };
      listeners.forEach((l) => l());
    },
    use: () => useSyncExternalStore(subscribe, get),
  };
}
