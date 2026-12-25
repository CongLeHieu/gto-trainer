// B-66a (docs/specs/B-66a.md): supabase-js is a lazy chunk. Memoised accessor, startup decision, data functions through
// a mocked client, and no static (value) import of supabase-js outside the lazy chunk.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lazyClient } from '../src/lib/lazyClient';
import { shouldLoadAuthAtStartup, signInLinkError } from '../src/lib/authBoot';

const ROOT = join(__dirname, '..');

describe('lazyClient', () => {
  it('loads once (concurrent and later calls share it) and onReady fires once loaded', async () => {
    const load = vi.fn(async () => ({ id: 1 }));
    const c = lazyClient(load);
    const ready = vi.fn();
    c.onReady(ready);
    expect(c.current()).toBeUndefined();
    expect(load).not.toHaveBeenCalled(); // onReady never loads
    const [a, b] = await Promise.all([c.get(), c.get()]);
    expect(a).toBe(b);
    expect(await c.get()).toBe(a);
    expect(load).toHaveBeenCalledTimes(1);
    expect(ready).toHaveBeenCalledTimes(1);
    expect(ready).toHaveBeenCalledWith(a);
    expect(c.current()).toBe(a);
    const late = vi.fn();
    c.onReady(late); // already loaded: at once
    expect(late).toHaveBeenCalledWith(a);
  });

  it('a failed load rejects, is forgotten, and the next call loads again', async () => {
    let n = 0;
    const c = lazyClient(async () => { if (n++ === 0) throw new Error('offline'); return 'ok'; });
    const ready = vi.fn();
    c.onReady(ready);
    await expect(c.get()).rejects.toThrow('offline');
    expect(ready).not.toHaveBeenCalled();
    expect(c.current()).toBeUndefined();
    await expect(c.get()).resolves.toBe('ok');
    expect(ready).toHaveBeenCalledWith('ok');
    expect(n).toBe(2);
  });

  it('an unsubscribed onReady callback never runs', async () => {
    const c = lazyClient(async () => 1);
    const cb = vi.fn();
    c.onReady(cb)();
    await c.get();
    expect(cb).not.toHaveBeenCalled();
  });
});

describe('shouldLoadAuthAtStartup', () => {
  const HOME = 'https://gto.example/';
  it('stored session key sb-<ref>-auth-token: load at startup', () => {
    expect(shouldLoadAuthAtStartup(['gto.beginner', 'sb-rohthrfpeualwcmgdkwx-auth-token'], HOME)).toBe(true);
    expect(shouldLoadAuthAtStartup(['sb-x-auth-token'], HOME)).toBe(true);
  });
  it('anonymous visitor (no session key, no auth params): on demand', () => {
    expect(shouldLoadAuthAtStartup([], HOME)).toBe(false);
    expect(shouldLoadAuthAtStartup(['gto.beginner', 'gto.tournamentSettings', 'sb-x-auth-token-code-verifier', 'xsb-x-auth-token', 'sb--auth-token'], HOME)).toBe(false);
    expect(shouldLoadAuthAtStartup([], `${HOME}#main`)).toBe(false);
    expect(shouldLoadAuthAtStartup([], `${HOME}?tab=study#x=1`)).toBe(false);
    expect(shouldLoadAuthAtStartup([], `${HOME}?token=1&access=2`)).toBe(false);
  });
  it('magic-link redirect (implicit flow, hash) or its error: load at startup', () => {
    expect(shouldLoadAuthAtStartup([], `${HOME}#access_token=eyJ.a.b&expires_in=3600&refresh_token=r&token_type=bearer&type=magiclink`)).toBe(true);
    expect(shouldLoadAuthAtStartup([], `${HOME}#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid`)).toBe(true);
    expect(shouldLoadAuthAtStartup([], `${HOME}#error_description=x`)).toBe(true);
    expect(shouldLoadAuthAtStartup([], `${HOME}?error_code=otp_expired`)).toBe(true);
  });
  it('PKCE redirect (?code=): load at startup', () => {
    expect(shouldLoadAuthAtStartup([], `${HOME}?code=0b1f2c`)).toBe(true);
  });
  it('an unparsable href is not an auth callback', () => {
    expect(shouldLoadAuthAtStartup([], 'not a url')).toBe(false);
  });
});

describe('signInLinkError (B-66e)', () => {
  const HOME = 'https://gto.example/';
  it('expired / used link: says so, and the hash is dropped', () => {
    const e = signInLinkError(`${HOME}?lab=x#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired&sb=`);
    expect(e?.message).toMatch(/hết hạn hoặc đã được dùng/);
    expect(e?.url).toBe('/?lab=x');
  });
  it('error in the query: only its params are removed', () => {
    expect(signInLinkError(`${HOME}?a=1&error=server_error&error_description=x#main`)?.url).toBe('/?a=1#main');
  });
  it('other errors: a general message that never repeats the text of the URL', () => {
    const e = signInLinkError(`${HOME}#error=server_error&error_description=Call+123`);
    expect(e?.message).toMatch(/Không đăng nhập được/);
    expect(e?.message).not.toMatch(/Call|server_error/);
  });
  it('no error: null (a successful link, a drill link, a plain or unparsable URL)', () => {
    for (const h of [HOME, `${HOME}#access_token=a&type=magiclink`, `${HOME}#bai=eyJ9`, `${HOME}?code=1`, 'not a url']) expect(signInLinkError(h)).toBeNull();
  });
});

// ---- db.ts through a mocked supabase-js chunk ----
const created = vi.hoisted(() => ({ n: 0, fail: false, calls: [] as [string, unknown[]][], result: { data: null as unknown, error: null as unknown } }));
vi.mock('../src/lib/supabaseClient', () => ({
  createClient: (url: string, key: string) => {
    if (created.fail) throw new Error('unexpected');
    created.n++;
    // The client is not thenable (a promise would adopt it); awaiting a query builder resolves to the response.
    const q: Record<string, unknown> = {};
    for (const m of ['select', 'insert', 'delete', 'eq', 'order', 'limit', 'upsert', 'maybeSingle', 'single']) {
      q[m] = (...a: unknown[]) => { created.calls.push([m, a]); return q; };
    }
    q.then = (res: (r: unknown) => unknown, rej: (e: unknown) => unknown) => Promise.resolve(created.result).then(res, rej);
    return { url, key, from: (...a: unknown[]) => { created.calls.push(['from', a]); return q; } };
  },
}));

async function freshDb(env: boolean) {
  vi.resetModules();
  if (env) {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'dummy');
  } else {
    vi.stubEnv('VITE_SUPABASE_URL', '');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', '');
  }
  return import('../src/lib/db');
}

describe('db.ts accessor', () => {
  beforeEach(() => { created.n = 0; created.calls = []; created.result = { data: null, error: null }; });
  afterEach(() => vi.unstubAllEnvs());

  it('without env: supabaseConfigured false, getSupabase null, data functions keep their local-only results, nothing loaded', async () => {
    const db = await freshDb(false);
    expect(db.supabaseConfigured).toBe(false);
    expect(await db.getSupabase()).toBeNull();
    expect(db.loadedSupabase()).toBeNull();
    expect(await db.listRanges()).toEqual([]);
    await expect(db.saveRange('x', [])).rejects.toThrow('Supabase is not configured');
    expect(await db.deleteRange('1')).toBeUndefined();
    expect(await db.loadTournamentSettings('u')).toBeNull();
    expect(await db.saveTournamentSettings('u', {})).toBe(false);
    expect(await db.loadDrillDecisions()).toEqual([]);
    expect(await db.loadDrillSession('s', () => null)).toEqual([]);
    expect(created.n).toBe(0);
    const cb = vi.fn();
    db.onSupabaseReady(cb);
    expect(cb).not.toHaveBeenCalled();
  });

  it('with env: nothing is loaded at import; getSupabase creates the client once and memoises it', async () => {
    const db = await freshDb(true);
    expect(db.supabaseConfigured).toBe(true);
    expect(created.n).toBe(0);
    expect(db.loadedSupabase()).toBeNull();
    const ready = vi.fn();
    db.onSupabaseReady(ready);
    const [a, b] = await Promise.all([db.getSupabase(), db.getSupabase()]);
    expect(a).toBe(b);
    expect(await db.getSupabase()).toBe(a);
    expect(created.n).toBe(1);
    expect((a as unknown as { url: string; key: string })).toMatchObject({ url: 'https://example.supabase.co', key: 'dummy' });
    expect(ready).toHaveBeenCalledWith(a);
    expect(db.loadedSupabase()).toBe(a);
  });

  it('data functions load the client on demand and send the same queries as before', async () => {
    const db = await freshDb(true);
    created.result = { data: [{ id: 'r1', name: 'n', data: [1], created_at: 't' }], error: null };
    expect(await db.listRanges()).toEqual([{ id: 'r1', name: 'n', data: [1], created_at: 't' }]);
    expect(created.n).toBe(1);
    expect(created.calls).toEqual([['from', ['ranges']], ['select', ['id,name,data,created_at']], ['order', ['created_at', { ascending: false }]]]);

    created.calls = []; created.result = { data: null, error: null };
    await db.saveRange('BTN', [0.5]);
    expect(created.calls).toEqual([['from', ['ranges']], ['insert', [{ name: 'BTN', data: [0.5] }]]]);

    created.calls = [];
    await db.deleteRange('r1');
    expect(created.calls).toEqual([['from', ['ranges']], ['delete', []], ['eq', ['id', 'r1']]]);

    created.calls = []; created.result = { data: { settings: { v: 1 } }, error: null };
    expect(await db.loadTournamentSettings('u1')).toEqual({ v: 1 });
    expect(created.calls).toEqual([['from', ['tournament_settings']], ['select', ['settings']], ['eq', ['user_id', 'u1']], ['maybeSingle', []]]);

    created.calls = []; created.result = { data: null, error: null };
    expect(await db.saveTournamentSettings('u1', { v: 2 })).toBe(true);
    expect(created.calls[0]).toEqual(['from', ['tournament_settings']]);
    expect(created.calls[1][0]).toBe('upsert');
    expect(created.calls[1][1][0]).toMatchObject({ user_id: 'u1', settings: { v: 2 } });
    expect(created.calls[1][1][1]).toEqual({ onConflict: 'user_id' });

    created.calls = []; created.result = { data: [{ id: 3 }], error: null };
    expect(await db.loadDrillDecisions(5)).toEqual([{ id: 3 }]);
    expect(created.calls.at(-1)).toEqual(['limit', [5]]);

    created.calls = []; created.result = { data: { id: 9, created_at: 'srv' }, error: null };
    const rec = { created_at: 'client', session_id: 's' } as never;
    expect(await db.saveDrillDecision('u1', rec)).toEqual({ id: 9, created_at: 'srv' });
    expect(created.calls[1]).toEqual(['insert', [{ session_id: 's', user_id: 'u1' }]]); // client time dropped

    created.result = { data: null, error: { code: 'PGRST303' } };
    await expect(db.saveDrillDecision('u1', rec)).rejects.toBeInstanceOf(db.SessionExpiredError);
    created.result = { data: null, error: { code: 'X', message: 'boom' } };
    await expect(db.listRanges()).rejects.toMatchObject({ message: 'boom' });
    expect(created.n).toBe(1); // one client for every call
  });
});

describe('db.ts: the supabase chunk fails to load (offline)', () => {
  afterEach(() => { vi.doUnmock('../src/lib/supabaseClient'); vi.unstubAllEnvs(); });
  it('rejects with SupabaseLoadError (data functions too) and the next call retries', async () => {
    let fail = true;
    vi.doMock('../src/lib/supabaseClient', () => {
      if (fail) throw new Error('Failed to fetch dynamically imported module');
      return { createClient: () => ({ ok: true }) };
    });
    const db = await freshDb(true);
    await expect(db.getSupabase()).rejects.toBeInstanceOf(db.SupabaseLoadError);
    await expect(db.listRanges()).rejects.toThrow(db.SUPABASE_LOAD_MSG);
    expect(db.loadedSupabase()).toBeNull();
    fail = false;
    await expect(db.getSupabase()).resolves.toEqual({ ok: true });
  });
});

describe('B-66a: supabase-js is only value-imported by the lazy chunk module', () => {
  const files = (d: string): string[] => readdirSync(d).flatMap((f) => {
    const p = join(d, f);
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) ? [p] : [];
  });
  it('every other src module imports supabase-js types only', () => {
    const offenders = files(join(ROOT, 'src')).filter((p) => {
      if (p.endsWith(join('lib', 'supabaseClient.ts'))) return false;
      const src = readFileSync(p, 'utf8');
      return /^(?!import type)(import|export)\b[^;]*from '@supabase\/supabase-js'/m.test(src) || /import\(\s*'@supabase\/supabase-js'\s*\)/.test(src);
    });
    expect(offenders).toEqual([]);
  });
  it('db.ts loads it with a dynamic import of ./supabaseClient', () => {
    expect(readFileSync(join(ROOT, 'src/lib/db.ts'), 'utf8')).toContain("import('./supabaseClient')");
  });
});
