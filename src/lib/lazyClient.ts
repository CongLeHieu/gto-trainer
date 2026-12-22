// B-66a: a lazily loaded singleton (the Supabase client, docs/specs/B-66a.md). Pure: no DOM, no env.

export interface LazyClient<T> {
  /** Loads once (one load in flight or done); after a failed load the next call loads again. */
  get(): Promise<T>;
  /** The loaded value, or undefined while not loaded. */
  current(): T | undefined;
  /** Runs `cb` once the value is loaded (at once when it already is). Returns an unsubscribe function. */
  onReady(cb: (v: T) => void): () => void;
}

export function lazyClient<T>(load: () => Promise<T>): LazyClient<T> {
  let loading: Promise<T> | null = null;
  let value: { v: T } | null = null;
  const waiters = new Set<(v: T) => void>();
  return {
    get: () => (loading ??= load().then(
      (v) => {
        value = { v };
        const ws = [...waiters];
        waiters.clear();
        for (const w of ws) w(v);
        return v;
      },
      (e) => { loading = null; throw e; },
    )),
    current: () => value?.v,
    onReady(cb) {
      if (value) { cb(value.v); return () => {}; }
      waiters.add(cb);
      return () => { waiters.delete(cb); };
    },
  };
}
