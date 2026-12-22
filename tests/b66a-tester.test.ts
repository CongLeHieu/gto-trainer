// QA B-66a tester: edge cases of the lazy Supabase client not covered by tests/b66a.test.ts
// (startup decision edge syntax, waiter ordering / re-entrancy, retry after a failed load with subscribers waiting,
// data calls racing the first load, unsubscribe while loading).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { lazyClient } from '../src/lib/lazyClient';
import { shouldLoadAuthAtStartup } from '../src/lib/authBoot';

describe('shouldLoadAuthAtStartup: edge syntax', () => {
  const HOME = 'https://gto.example/';
  it('only a full sb-<ref>-auth-token key counts as a stored session', () => {
    expect(shouldLoadAuthAtStartup(['sb-ref-auth-token-code-verifier'], HOME)).toBe(false); // PKCE verifier alone
    expect(shouldLoadAuthAtStartup(['sb--auth-token'], HOME)).toBe(false); // empty ref
    expect(shouldLoadAuthAtStartup(['xsb-ref-auth-token', 'SB-REF-AUTH-TOKEN', 'sb-ref-auth'], HOME)).toBe(false);
    expect(shouldLoadAuthAtStartup(['sb-a-b-auth-token'], HOME)).toBe(true); // a ref with dashes
  });
  it('callback params are matched by exact name, in the query or the hash, even with an empty value', () => {
    expect(shouldLoadAuthAtStartup([], HOME + '#access_token=')).toBe(true);
    expect(shouldLoadAuthAtStartup([], HOME + '?error_description=expired')).toBe(true);
    expect(shouldLoadAuthAtStartup([], HOME + '?error_code=otp_expired')).toBe(true);
    expect(shouldLoadAuthAtStartup([], HOME + '?ref=1#type=recovery')).toBe(false);
    expect(shouldLoadAuthAtStartup([], HOME + '?codex=1&my_access_token=2')).toBe(false);
    expect(shouldLoadAuthAtStartup([], HOME + '#/ranges')).toBe(false);
    expect(shouldLoadAuthAtStartup([], HOME + 'ranges?x=1#refresh_token=r&access_token=a')).toBe(true);
    expect(shouldLoadAuthAtStartup([], '')).toBe(false);
  });
});

describe('lazyClient: ordering, re-entrancy, retry with waiters', () => {
  it('waiters fire once, in subscription order; a waiter that subscribes another runs it at once', async () => {
    const c = lazyClient(async () => 'v');
    const order: string[] = [];
    c.onReady(() => {
      order.push('a');
      c.onReady(() => order.push('nested'));
    });
    c.onReady(() => order.push('b'));
    await c.get();
    await c.get();
    expect(order).toEqual(['a', 'nested', 'b']);
  });

  it('a waiter subscribed before a failed load fires after a later successful retry (sign-in recovers after "Thử lại")', async () => {
    let n = 0;
    const c = lazyClient(async () => { if (n++ < 2) throw new Error('offline'); return 'ok'; });
    const ready = vi.fn();
    c.onReady(ready);
    await expect(c.get()).rejects.toThrow('offline');
    await expect(c.get()).rejects.toThrow('offline');
    expect(ready).not.toHaveBeenCalled();
    await expect(c.get()).resolves.toBe('ok');
    expect(ready).toHaveBeenCalledTimes(1);
    expect(n).toBe(3);
  });

  it('concurrent callers during a failing load all see the same rejection, with one load', async () => {
    let n = 0;
    let fail!: (e: Error) => void;
    const c = lazyClient(() => { n++; return new Promise<string>((_, rej) => { fail = rej; }); });
    const a = c.get();
    const b = c.get();
    fail(new Error('aborted'));
    await expect(a).rejects.toThrow('aborted');
    await expect(b).rejects.toThrow('aborted');
    expect(n).toBe(1);
  });
});

// ---- db.ts with a mocked lazy chunk ----
const mock = vi.hoisted(() => ({ n: 0 }));
vi.mock('../src/lib/supabaseClient', () => ({
  createClient: () => {
    mock.n++;
    const q: Record<string, unknown> = {};
    for (const m of ['select', 'order', 'limit']) q[m] = () => q;
    q.then = (res: (r: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(res);
    return { from: () => q };
  },
}));

async function freshDb() {
  vi.resetModules();
  vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'dummy');
  return import('../src/lib/db');
}

describe('db.ts: data calls and subscribers around the first load', () => {
  afterEach(() => { vi.unstubAllEnvs(); mock.n = 0; });

  it('a data call racing the startup getSupabase() shares the one client', async () => {
    const db = await freshDb();
    const [c, rows] = await Promise.all([db.getSupabase(), db.listRanges(), db.loadDrillDecisions()]);
    expect(rows).toEqual([]);
    expect(mock.n).toBe(1);
    expect(db.loadedSupabase()).toBe(c);
  });

  it('onSupabaseReady unsubscribed while loading (component unmounted) never fires; a live one does', async () => {
    const db = await freshDb();
    const gone = vi.fn();
    const live = vi.fn();
    const stop = db.onSupabaseReady(gone);
    db.onSupabaseReady(live);
    const p = db.getSupabase();
    stop();
    const c = await p;
    expect(gone).not.toHaveBeenCalled();
    expect(live).toHaveBeenCalledWith(c);
  });

  it('onSupabaseReady never triggers a load by itself (anonymous useUser mount downloads nothing)', async () => {
    const db = await freshDb();
    db.onSupabaseReady(() => {});
    await new Promise((r) => setTimeout(r, 10));
    expect(mock.n).toBe(0);
    expect(db.loadedSupabase()).toBeNull();
  });
});
