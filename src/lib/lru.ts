/** Small least-recently-used cache: `get` refreshes an entry, `set` evicts the oldest one beyond `max` entries. */
export function lru<K, V>(max: number) {
  const m = new Map<K, V>();
  return {
    get(k: K): V | undefined {
      const v = m.get(k);
      if (v !== undefined) { m.delete(k); m.set(k, v); }
      return v;
    },
    set(k: K, v: V) {
      m.delete(k);
      if (m.size >= max) m.delete(m.keys().next().value!);
      m.set(k, v);
    },
    delete(k: K) { m.delete(k); },
    clear() { m.clear(); },
  };
}

/** Lazily loaded chunk: `load` runs on the first call and is shared; a failed load is retried on the next call. */
export function lazy<T>(load: () => Promise<T>): () => Promise<T> {
  let p: Promise<T> | null = null;
  return () => (p ??= load().catch((err) => { p = null; throw err; }));
}
