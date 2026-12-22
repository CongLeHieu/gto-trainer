// QA B-66a reviewer repro: sign-out while a beginner-prefs updateUser is in flight (Auth.tsx signOut: flushBeginner() then
// auth.signOut()). Real supabase-js (installed version), fake fetch, in-memory storage. Not part of CI.
// Run: node qa/scripts/b66a-signout-race.mjs
import { createClient } from '@supabase/supabase-js';

const mem = new Map();
const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v), removeItem: (k) => void mem.delete(k) };
const KEY = 'sb-example-auth-token';
const user = { id: 'u1', aud: 'authenticated', role: 'authenticated', email: 'a@b.c', user_metadata: {}, app_metadata: {}, created_at: 'x' };
const now = Math.floor(Date.now() / 1000);
mem.set(KEY, JSON.stringify({ access_token: 'h.' + Buffer.from(JSON.stringify({ sub: 'u1', exp: now + 3600 })).toString('base64url') + '.s', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: now + 3600, user }));

// Server-side order: the PUT /user (sent first) is processed first, but its response arrives after the logout response.
const DELAY = { 'PUT /auth/v1/user': 150, 'POST /auth/v1/logout': 30 };
const fetch = async (input, init = {}) => {
  const u = new URL(typeof input === 'string' ? input : input.url);
  const id = `${init.method ?? 'GET'} ${u.pathname}`;
  await new Promise((r) => setTimeout(r, DELAY[id] ?? 0));
  if (id === 'PUT /auth/v1/user') return new Response(JSON.stringify({ ...user, user_metadata: JSON.parse(init.body).data }), { status: 200, headers: { 'content-type': 'application/json' } });
  if (id === 'POST /auth/v1/logout') return new Response(null, { status: 204 });
  return new Response('{}', { status: 404, headers: { 'content-type': 'application/json' } });
};

const c = createClient('https://example.supabase.co', 'dummy', { auth: { storage, autoRefreshToken: false }, global: { fetch } });
const events = [];
c.auth.onAuthStateChange((e, s) => events.push(`${e}:${s ? 'session' : 'null'}`));
await new Promise((r) => setTimeout(r, 20));

// Auth.tsx signOut(): flushBeginner() starts updateUser synchronously (not awaited), then signOut().
const write = c.auth.updateUser({ data: { gto_beginner: { seen: ['trainer'] } } });
const out = await c.auth.signOut();
console.log('signOut error:', out.error?.message ?? null);
await write;
await new Promise((r) => setTimeout(r, 20));
const { data } = await c.auth.getSession();
console.log('events (last = what useUser shows):', events.join(' -> '));
console.log('stored session after sign-out:', mem.has(KEY), '| getSession():', data.session ? 'SIGNED IN' : 'null');
process.exit(mem.has(KEY) ? 1 : 0);
