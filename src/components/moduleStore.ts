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
    subscribe,
    set(patch: Partial<T>) {
      state = { ...state, ...patch };
      listeners.forEach((l) => l());
    },
    use: () => useSyncExternalStore(subscribe, get, get),
  };
}

/**
 * Hand under the pointer / focus and the clicked hand of a Study view (−1 = none), in their own module store: read only
 * by the grids and the detail, so hovering does not re-render the rest of the results.
 */
export function handFocus() {
  const store = moduleStore({ hover: -1, selected: -1 });
  return {
    setHover: (hover: number) => { if (store.get().hover !== hover) store.set({ hover }); },
    select: (selected: number) => { if (store.get().selected !== selected) store.set({ selected }); },
    /** The picked hand alone. */
    useSelected: (): number => store.use().selected,
    /** The hovered hand, else the selected one. */
    useFocused(): number {
      const { hover, selected } = store.use();
      return hover >= 0 ? hover : selected;
    },
  };
}
