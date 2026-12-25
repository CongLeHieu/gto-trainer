// QA B-66a fixer: regression tests for R-1 (sign-out undone by an in-flight beginner-prefs write), R-2 (a throwing
// onReady callback), R-3 / R-4 / T-2 (account-module load state for the header) and perf F-1 (index.html preload script).
import { runInNewContext } from 'node:vm';
import { createClient } from '@supabase/supabase-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { accountSync } from '../src/lib/beginnerAccount';
import { lazyClient } from '../src/lib/lazyClient';
import { signOutAfter } from '../src/lib/signOut';
import { authPreloadScript, CALLBACK_PARAMS, SESSION_KEY, shouldLoadAuthAtStartup } from '../src/lib/authBoot';

const deferred = <T = void>() => {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
};
const tick = () => new Promise((r) => setTimeout(r));
const settled = async (p: Promise<unknown>) => {
  let done = false;
  p.then(() => { done = true; }, () => { done = true; });
  for (let i = 0; i < 5; i++) await Promise.resolve();
  return done;
};
const prefs = (seen: string[]) => ({ on: true, chosen: true, seen, pending: true }) as never;

describe('R-1 accountSync.flush(): settles when the pending and in-flight writes settle', () => {
  it('nothing pending or in flight: resolves at once', async () => {
    const s = accountSync(vi.fn(), undefined, 1000);
    expect(await settled(s.flush())).toBe(true);
  });
  it('a debounced change: flush sends it and waits for its answer', async () => {
    const d = deferred<{ error?: unknown }>();
    const write = vi.fn(() => d.promise);
    const s = accountSync(write, undefined, 1000);
    s.push(prefs(['trainer']));
    const f = s.flush();
    expect(write).toHaveBeenCalledTimes(1);
    expect(await settled(f)).toBe(false);
    d.resolve({});
    expect(await settled(f)).toBe(true);
  });
  it('a write already in flight (nothing left to flush) is still waited for', async () => {
    vi.useFakeTimers();
    try {
      const d = deferred<{ error?: unknown }>();
      const write = vi.fn(() => d.promise);
      const s = accountSync(write, undefined, 1000);
      s.push(prefs(['trainer']));
      vi.advanceTimersByTime(1000); // the debounce fired: write in flight
      expect(write).toHaveBeenCalledTimes(1);
      const f = s.flush();
      expect(write).toHaveBeenCalledTimes(1);
      expect(await settled(f)).toBe(false);
      d.resolve({});
      expect(await settled(f)).toBe(true);
    } finally { vi.useRealTimers(); }
  });
  it('never rejects: a failed or throwing write, or a throwing ok callback', async () => {
    const s1 = accountSync(() => Promise.reject(new Error('offline')), undefined, 1000);
    s1.push(prefs(['a']));
    await expect(s1.flush()).resolves.toBeUndefined();
    const s2 = accountSync(() => { throw new Error('sync'); }, undefined, 1000);
    s2.push(prefs(['a']));
    await expect(s2.flush()).resolves.toBeUndefined();
    const s3 = accountSync(async () => ({}), () => { throw new Error('ok threw'); }, 1000);
    s3.push(prefs(['a']));
    await expect(s3.flush()).resolves.toBeUndefined();
  });
});

// ---- R-1 with the real supabase-js: fake fetch, in-memory storage (the reviewer's qa/scripts/b66a-signout-race.mjs) ----
const KEY = 'sb-example-auth-token';
const USER = { id: 'u1', aud: 'authenticated', role: 'authenticated', email: 'a@b.c', user_metadata: {}, app_metadata: {}, created_at: 'x' };

function setup(delays: Record<string, number>, status: Record<string, number> = {}) {
  const mem = new Map<string, string>();
  const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };
  const now = Math.floor(Date.now() / 1000);
  const jwt = 'h.' + Buffer.from(JSON.stringify({ sub: 'u1', exp: now + 3600 })).toString('base64url') + '.s';
  mem.set(KEY, JSON.stringify({ access_token: jwt, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: now + 3600, user: USER }));
  const api: string[] = [];
  const fetch = async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const u = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const id = `${init.method ?? 'GET'} ${u.pathname}`;
    api.push(id);
    await new Promise((r) => setTimeout(r, delays[id] ?? 0));
    if (status[id]) return new Response(JSON.stringify({ message: 'server error' }), { status: status[id], headers: { 'content-type': 'application/json' } });
    if (id === 'PUT /auth/v1/user') return new Response(JSON.stringify({ ...USER, user_metadata: JSON.parse(String(init.body)).data }), { status: 200, headers: { 'content-type': 'application/json' } });
    if (id === 'POST /auth/v1/logout') return new Response(null, { status: 204 });
    return new Response('{}', { status: 404, headers: { 'content-type': 'application/json' } });
  };
  const c = createClient('https://example.supabase.co', 'dummy', { auth: { storage, autoRefreshToken: false, persistSession: true }, global: { fetch } });
  const events: string[] = [];
  c.auth.onAuthStateChange((e, s) => events.push(`${e}:${s ? 'session' : 'null'}`));
  // App: the beginner-prefs account writer (beginnerSync.startSync), a change debounced 1 s
  const sync = accountSync((p) => c.auth.updateUser({ data: { gto_beginner: p } }), undefined, 1000);
  return { c, mem, events, api, sync };
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('R-1 sign-out while a beginner-prefs write is in flight (real supabase-js)', () => {
  it('the write answers after the logout would: signOutAfter waits for it, the user ends signed out', async () => {
    const { c, mem, events, api, sync } = setup({ 'PUT /auth/v1/user': 150, 'POST /auth/v1/logout': 30 });
    await sleep(20);
    sync.push(prefs(['trainer'])); // a change within the debounce, then "Đăng xuất"
    expect(await signOutAfter(c.auth, sync.flush())).toBeNull();
    await sleep(50);
    expect(api).toEqual(['PUT /auth/v1/user', 'POST /auth/v1/logout']);
    expect(mem.has(KEY)).toBe(false);
    expect((await c.auth.getSession()).data.session).toBeNull();
    expect(events.at(-1)).toBe('SIGNED_OUT:null');
  });

  it('backstop: a write that outlives the wait restores the session; it is removed again once the write settles', async () => {
    const { c, mem, events, sync } = setup({ 'PUT /auth/v1/user': 150, 'POST /auth/v1/logout': 30 });
    await sleep(20);
    sync.push(prefs(['trainer']));
    const writes = sync.flush();
    expect(await signOutAfter(c.auth, writes, 0)).toBeNull(); // the wait timed out: signed out before the PUT answered
    await writes; // the PUT answers: auth-js saves the old session back (USER_UPDATED) ...
    await sleep(50); // ... and the backstop signs this device out again
    expect(events).toContain('USER_UPDATED:session');
    expect(mem.has(KEY)).toBe(false);
    expect((await c.auth.getSession()).data.session).toBeNull();
    expect(events.at(-1)).toBe('SIGNED_OUT:null');
  });

  it('review C-1: the late backstop keeps a new sign-in of the same user (the outliving write failed, saved nothing)', async () => {
    const { c, mem, sync } = setup({ 'PUT /auth/v1/user': 150, 'POST /auth/v1/logout': 30 }, { 'PUT /auth/v1/user': 401 });
    await sleep(20);
    sync.push(prefs(['trainer']));
    const writes = sync.flush();
    expect(await signOutAfter(c.auth, writes, 0)).toBeNull();
    expect(mem.has(KEY)).toBe(false);
    // the same user signs in again (another tab / magic link) before the PUT answers: a session issued later
    const now = Math.floor(Date.now() / 1000);
    const jwt = 'h.' + Buffer.from(JSON.stringify({ sub: 'u1', exp: now + 3700 })).toString('base64url') + '.s';
    const fresh = JSON.stringify({ access_token: jwt, refresh_token: 'r2', token_type: 'bearer', expires_in: 3700, expires_at: now + 3700, user: USER });
    mem.set(KEY, fresh);
    await writes; // the PUT fails (revoked token): nothing saved; the backstop runs
    await sleep(50);
    expect(mem.get(KEY)).toBe(fresh);
  });

  it('no write pending: signs out at once', async () => {
    const { c, mem, api, sync } = setup({});
    await sleep(20);
    expect(await signOutAfter(c.auth, sync.flush())).toBeNull();
    expect(api).toEqual(['POST /auth/v1/logout']);
    expect(mem.has(KEY)).toBe(false);
  });

  it('a failed sign-out (server error) is reported and keeps the session, as before (no local sign-out)', async () => {
    const { c, mem, sync } = setup({}, { 'POST /auth/v1/logout': 500 });
    await sleep(20);
    expect(await signOutAfter(c.auth, sync.flush())).toBeTruthy();
    expect(mem.has(KEY)).toBe(true);
  });
});

describe('R-2 lazyClient: a throwing onReady callback', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('is reported, does not stop the other callbacks, and does not break get()', async () => {
    const reportError = vi.fn();
    vi.stubGlobal('reportError', reportError);
    let loads = 0;
    const c = lazyClient(async () => { loads++; return 'client'; });
    const err = new Error('listener threw');
    const after = vi.fn();
    c.onReady(() => { throw err; });
    c.onReady(after);
    for (let i = 0; i < 3; i++) await expect(c.get()).resolves.toBe('client');
    expect(after).toHaveBeenCalledWith('client');
    expect(reportError).toHaveBeenCalledWith(err);
    expect(c.current()).toBe('client');
    expect(loads).toBe(1);
  });
});

// ---- R-3 / R-4 / T-2: load state of the account module ----
describe('db.ts authLoadState (header: restoring session, failed restore, reload after 2 failures)', () => {
  afterEach(() => { vi.doUnmock('../src/lib/supabaseClient'); vi.unstubAllEnvs(); });
  async function freshDb(mod: () => Record<string, unknown>) {
    vi.resetModules();
    vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'dummy');
    vi.doMock('../src/lib/supabaseClient', mod);
    return import('../src/lib/db');
  }

  it('restoreSession: restoring -> failed (failures counted) -> retry -> restoring -> loaded, idle after the first auth event', async () => {
    let fail = true;
    const db = await freshDb(() => {
      if (fail) throw new Error('Failed to fetch dynamically imported module');
      return { createClient: () => ({ ok: true }) };
    });
    const seen: string[] = [];
    db.authLoadState.subscribe(() => { const s = db.authLoadState.get(); seen.push(`${s.startup}/${s.failures}`); });
    expect(db.authLoadState.get()).toEqual({ startup: 'idle', failures: 0 });
    db.restoreSession();
    expect(db.authLoadState.get().startup).toBe('restoring'); // sync: the first render already shows it
    await vi.waitFor(() => expect(db.authLoadState.get()).toEqual({ startup: 'failed', failures: 1 }));
    db.restoreSession(); // header "Thử lại"
    expect(db.authLoadState.get().startup).toBe('restoring');
    await vi.waitFor(() => expect(db.authLoadState.get()).toEqual({ startup: 'failed', failures: 2 })); // "Tải lại trang" offered
    fail = false;
    db.restoreSession();
    await vi.waitFor(() => expect(db.loadedSupabase()).toEqual({ ok: true }));
    expect(db.authLoadState.get()).toEqual({ startup: 'restoring', failures: 0 }); // until INITIAL_SESSION
    db.authStartupDone(null);
    expect(db.authLoadState.get()).toEqual({ startup: 'idle', failures: 0 });
    db.restoreSession(); // loaded: no-op (never stuck in 'restoring')
    expect(db.authLoadState.get().startup).toBe('idle');
    expect(seen).toEqual(['restoring/0', 'failed/1', 'restoring/1', 'failed/2', 'restoring/2', 'restoring/0', 'idle/0']);
  });

  it('B-66c onRestored: runs with the restored account, one after another, once; kept through a failed load', async () => {
    let fail = true;
    const db = await freshDb(() => {
      if (fail) throw new Error('offline');
      return { createClient: () => ({ ok: true }) };
    });
    const log: string[] = [];
    db.onRestored(async () => { log.push('never'); }); // no restore under way: a plain signed-out answer
    db.restoreSession();
    db.onRestored(async (id) => { await tick(); log.push(`1 ${id}`); });
    await vi.waitFor(() => expect(db.authLoadState.get().startup).toBe('failed'));
    db.onRestored(async (id) => { log.push(`2 ${id}`); });
    fail = false;
    db.restoreSession();
    await vi.waitFor(() => expect(db.loadedSupabase()).toEqual({ ok: true }));
    expect(log).toEqual([]);
    db.authStartupDone('u1');
    db.authStartupDone('u1'); // later auth events (token refresh)
    await vi.waitFor(() => expect(log).toHaveLength(2));
    await tick();
    expect(log).toEqual(['1 u1', '2 u1']);
  });

  it('an on-demand load failure (sign-in popover) counts failures but does not set the startup state', async () => {
    const db = await freshDb(() => { throw new Error('offline'); });
    await expect(db.getSupabase()).rejects.toBeInstanceOf(db.SupabaseLoadError);
    await expect(db.getSupabase()).rejects.toBeInstanceOf(db.SupabaseLoadError);
    expect(db.authLoadState.get()).toEqual({ startup: 'idle', failures: 2 });
    expect(db.SUPABASE_LOAD_MSG).toContain('tải lại trang');
  });
});

// ---- perf F-1: the index.html preload script makes the same decision as shouldLoadAuthAtStartup ----
describe('authPreloadScript (index.html inline script) matches shouldLoadAuthAtStartup', () => {
  const HOME = 'https://gto.example/';
  function run(keys: string[] | 'throw', href: string): string[] {
    const links: { rel: string; href: string }[] = [];
    const localStorage = keys === 'throw' ? new Proxy({}, { ownKeys() { throw new Error('SecurityError'); } }) : Object.fromEntries(keys.map((k) => [k, '1']));
    runInNewContext(authPreloadScript('/assets/supabaseClient-AbC-1.js'), {
      localStorage, location: { href }, URL, URLSearchParams,
      document: { createElement: () => ({}), head: { appendChild: (l: { rel: string; href: string }) => links.push(l) } },
    });
    return links.map((l) => `${l.rel} ${l.href}`);
  }
  const cases: [string[], string][] = [
    [[], HOME], [['gto.beginner'], HOME], [['sb-rohthrfpeualwcmgdkwx-auth-token'], HOME], [['sb-x-auth-token-code-verifier'], HOME],
    [['sb--auth-token'], HOME], [['xsb-x-auth-token'], HOME], [['sb-a-b-auth-token'], HOME],
    [[], `${HOME}#access_token=a&refresh_token=r`], [[], `${HOME}#error=access_denied&error_code=otp_expired`], [[], `${HOME}?code=0b1f`],
    [[], `${HOME}?error_description=x`], [[], `${HOME}#main`], [[], `${HOME}?codex=1#my_access_token=1`], [[], `${HOME}#/ranges`],
  ];
  it.each(cases)('keys %j, %s', (keys, href) => {
    expect(run(keys, href)).toEqual(shouldLoadAuthAtStartup(keys, href) ? ['modulepreload /assets/supabaseClient-AbC-1.js'] : []);
  });
  it('built from the exported constants (no second list to drift)', () => {
    const src = authPreloadScript('/x.js');
    expect(src).toContain(SESSION_KEY.toString());
    expect(src).toContain(JSON.stringify(CALLBACK_PARAMS));
  });
  it('localStorage blocked: still checks the URL, never throws', () => {
    expect(run('throw', HOME)).toEqual([]);
    expect(run('throw', `${HOME}#access_token=a`)).toEqual(['modulepreload /assets/supabaseClient-AbC-1.js']);
  });
});
