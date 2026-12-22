import type { KeyValueStore } from './settingsStorage';

/**
 * Debounced writes to a key-value store (B-32): `set(key, value)` stores at most once per `ms` per key, the last value
 * (a thunk: serialised only when written). `flush()` writes every pending key now: call it on pagehide / hidden and
 * before switching keys (sign in / out), so a write never lands under the wrong user or is lost. Pure, tested.
 */
export function debouncedStore(store: KeyValueStore, ms = 1000) {
  const pending = new Map<string, () => string>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const write = (k: string) => {
    clearTimeout(timers.get(k));
    timers.delete(k);
    const v = pending.get(k);
    pending.delete(k);
    if (v) store.setItem(k, v());
  };
  return {
    set(k: string, value: () => string) {
      pending.set(k, value);
      if (!timers.has(k)) timers.set(k, setTimeout(() => write(k), ms));
    },
    flush() { [...pending.keys()].forEach(write); },
  };
}
