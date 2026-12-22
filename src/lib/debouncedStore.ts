import type { KeyValueStore } from './settingsStorage';

/**
 * Debounced writes to a key-value store (B-32): `set(key, value)` stores the last value of each key at most once per
 * `ms` (a thunk: serialised only when written). `flush()` writes every pending key now: call it on pagehide / hidden and
 * before switching keys (sign in / out), so a write never lands under the wrong user or is lost. Pure, tested.
 */
export function debouncedStore(store: KeyValueStore, ms = 1000) {
  const pending = new Map<string, () => string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    pending.forEach((v, k) => store.setItem(k, v()));
    pending.clear();
  };
  return {
    set(k: string, value: () => string) {
      pending.set(k, value);
      timer ??= setTimeout(flush, ms);
    },
    flush,
  };
}
