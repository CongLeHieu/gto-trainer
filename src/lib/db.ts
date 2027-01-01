import type { SupabaseClient } from '@supabase/supabase-js';
import type { DrillRecord } from './drill';
import type { PfdDecision } from './drillPreflopHistory';
import type { BotDecision } from './play/botHistory';
import type { RealDecision } from './realHands';
import { lazyClient } from './lazyClient';
import { googleEnabled } from './signIn';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** False when Supabase env vars are not configured: the app then runs local-only (no accounts). Sync and cheap. */
export const supabaseConfigured = !!(url && key);

/** The account module (supabase-js chunk) could not be loaded (offline, or a redeploy replaced the chunk). */
export const SUPABASE_LOAD_MSG = 'Không tải được module tài khoản (kiểm tra kết nối mạng hoặc tải lại trang)';
export class SupabaseLoadError extends Error {
  constructor() {
    super(SUPABASE_LOAD_MSG);
    this.name = 'SupabaseLoadError';
  }
}

// B-66a (docs/specs/B-66a.md): supabase-js is a lazy chunk, loaded at startup only for a stored session / auth callback
// URL (main.tsx), otherwise on demand (sign-in UI, any data call), so anonymous first paint does not download it.
// Data functions test the constant `supabaseConfigured` first, so a build without env drops their query code.
const client = lazyClient<SupabaseClient>(() =>
  import('./supabaseClient').then(
    (m) => {
      if (loadState.failures) setLoadState({ failures: 0 });
      return m.createClient(url!, key!);
    },
    () => {
      setLoadState({ failures: loadState.failures + 1, startup: loadState.startup === 'restoring' ? 'failed' : loadState.startup });
      throw new SupabaseLoadError();
    },
  ));

/**
 * Loading state of the account module (QA B-66a R-3 / R-4 / T-2), for the header:
 * - `startup`: 'restoring' from the startup load of a stored session / auth callback (restoreSession) until the first
 *   auth event (authStartupDone), 'failed' when that load failed, else 'idle';
 * - `failures`: consecutive failed loads (from any caller); after 2 the UI offers a page reload (a redeploy may have
 *   replaced the chunk, which a retry cannot fix).
 */
export interface AuthLoadState { startup: 'idle' | 'restoring' | 'failed'; failures: number }
let loadState: AuthLoadState = { startup: 'idle', failures: 0 };
const loadListeners = new Set<() => void>();
function setLoadState(p: Partial<AuthLoadState>) {
  loadState = { ...loadState, ...p };
  loadListeners.forEach((l) => l());
}
export const authLoadState = {
  get: (): AuthLoadState => loadState,
  subscribe(l: () => void): () => void { loadListeners.add(l); return () => { loadListeners.delete(l); }; },
};

/**
 * Loads the client to restore a session (startup with a stored session / auth callback URL, and the header "Thử lại"):
 * `startup` is 'restoring' until authStartupDone() or a failed load ('failed'). Never rejects; no-op once loaded.
 */
export function restoreSession(): void {
  if (!supabaseConfigured || client.current()) return;
  setLoadState({ startup: 'restoring' });
  client.get().catch(() => { /* state 'failed': the header offers a retry */ });
}

/** Callbacks waiting for the end of the startup restore (onRestored), in order. */
let restoreWaiters: ((userId: string | null) => Promise<void>)[] = [];

/**
 * Runs `cb` when the startup restore under way ends, with the restored account (null: no session). For a result made
 * meanwhile, when the user still looks signed out (B-66c). Never runs when no restore is under way; a failed load keeps
 * it waiting for "Thử lại". Callbacks run one after another (rows inserted in order) and must not reject.
 */
export function onRestored(cb: (userId: string | null) => Promise<void>): void {
  if (loadState.startup !== 'idle') restoreWaiters.push(cb);
}

/** The first auth event (INITIAL_SESSION) arrived: the startup restore is over (`userId`: signed in, null: not). */
export function authStartupDone(userId: string | null): void {
  if (loadState.startup === 'idle') return;
  setLoadState({ startup: 'idle' });
  const waiters = restoreWaiters;
  restoreWaiters = [];
  void (async () => { for (const cb of waiters) await cb(userId); })();
}

/** The Supabase client, loaded once (memoised); null when not configured. Rejects with SupabaseLoadError (retry: call again). */
export function getSupabase(): Promise<SupabaseClient | null> {
  return supabaseConfigured ? client.get() : Promise.resolve(null);
}

/**
 * Is Google sign-in on in the Supabase project? Asked when the sign-in form opens, so the button appears once the owner
 * turns Google on, without a new build. False on any failure; asked again the next time.
 */
export async function googleSignInEnabled(): Promise<boolean> {
  if (!supabaseConfigured) return false;
  try {
    const r = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: key! } });
    return r.ok && googleEnabled(await r.json());
  } catch { return false; }
}

/** The client if it is already loaded, else null (sync: for writes that must start now, e.g. on pagehide). */
export const loadedSupabase = (): SupabaseClient | null => client.current() ?? null;

/** Runs `cb` once the client is loaded (at once when it is); never loads it. Returns an unsubscribe function. */
export const onSupabaseReady = (cb: (c: SupabaseClient) => void): (() => void) => (supabaseConfigured ? client.onReady(cb) : () => {});

export interface SavedRange {
  id: string;
  name: string;
  data: number[];
  created_at: string;
}

export async function listRanges(): Promise<SavedRange[]> {
  if (!supabaseConfigured) return [];
  const supabase = await client.get();
  const { data, error } = await supabase.from('ranges').select('id,name,data,created_at').order('created_at', { ascending: false });
  if (error) throw error;
  return data as SavedRange[];
}

export async function saveRange(name: string, data: number[]) {
  if (!supabaseConfigured) throw new Error('Supabase is not configured');
  const supabase = await client.get();
  const { error } = await supabase.from('ranges').insert({ name, data });
  if (error) throw error;
}

export async function deleteRange(id: string) {
  if (!supabaseConfigured) return;
  const supabase = await client.get();
  const { error } = await supabase.from('ranges').delete().eq('id', id);
  if (error) throw error;
}

/** Tournament settings row of user `userId` (raw jsonb; read it with readStoredSettings). null = none saved / no Supabase. */
export async function loadTournamentSettings(userId: string): Promise<unknown | null> {
  if (!supabaseConfigured) return null;
  const supabase = await client.get();
  const { data, error } = await supabase.from('tournament_settings').select('settings').eq('user_id', userId).maybeSingle();
  if (error) throw error;
  return data?.settings ?? null;
}

/** Upserts the tournament settings of user `userId` (the signed-in user; RLS rejects others). Returns false without Supabase. */
export async function saveTournamentSettings(userId: string, settings: unknown): Promise<boolean> {
  if (!supabaseConfigured) return false;
  const supabase = await client.get();
  const { error } = await supabase
    .from('tournament_settings')
    .upsert({ user_id: userId, settings, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
  if (error) throw error;
  return true;
}

/** Inserts one decision row of either drill (saveDrillDecision has the contract). */
async function insertDecision(table: string, userId: string, r: { id?: number; created_at: string }): Promise<{ id: number; created_at: string } | null> {
  if (!supabaseConfigured) return null;
  const supabase = await client.get();
  const { created_at: _clientTime, id: _id, ...row } = r;
  const { data, error } = await supabase.from(table).insert({ ...row, user_id: userId }).select('id,created_at').single();
  if (error) throw requestError(error);
  return data as { id: number; created_at: string };
}

/**
 * Saves one tournament-drill decision (B-6) of user `userId` (the signed-in user; RLS rejects others): the row's id and
 * its server timestamp, or null without Supabase. `created_at` is left to the DB default (QA B-6 R-3: history order
 * must not depend on the device clock). An expired session throws a SessionExpiredError (QA B-6 R-4).
 */
export async function saveDrillDecision(userId: string, r: DrillRecord): Promise<{ id: number; created_at: string } | null> {
  return insertDecision('drill_decisions', userId, r);
}

/**
 * Error codes of a request without a valid session: 42501 = the anon role (no session) has no grant / RLS rejected the
 * row for another user id; PGRST301 / PGRST303 = the JWT is invalid or expired.
 */
const SESSION_ERRORS = new Set(['42501', 'PGRST301', 'PGRST303']);

/** The signed-in user's session is gone (expired / signed out elsewhere): the write was not saved. */
export class SessionExpiredError extends Error {
  constructor() {
    super('phiên đăng nhập đã hết hạn');
    this.name = 'SessionExpiredError';
  }
}

/** What to throw for a failed request: SessionExpiredError when there is no valid session. */
const requestError = (e: { code: string }) => (SESSION_ERRORS.has(e.code) ? new SessionExpiredError() : e);

/** Columns of drill_decisions read by the history summary (drill.ts historySummary); `id` only for rows from the DB. */
export type DrillHistoryRow = Pick<DrillRecord, 'session_id' | 'stage' | 'node' | 'grade' | 'ev_loss_bb' | 'stake_bb' | 'ev_loss_icm' | 'created_at'> & { id?: number };

/** The signed-in user's latest drill decisions (newest first, at most `limit`; RLS: own rows only). */
export async function loadDrillDecisions(limit = 1000): Promise<DrillHistoryRow[]> {
  if (!supabaseConfigured) return [];
  const supabase = await client.get();
  const { data, error } = await supabase
    .from('drill_decisions')
    .select('id,session_id,stage,node,grade,ev_loss_bb,stake_bb,ev_loss_icm,created_at')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []) as DrillHistoryRow[];
}

/** Most decisions loadDrillSession returns (the report says when a session has more, QA T-A R-5). */
export const DRILL_SESSION_MAX = 1000;

/**
 * Every decision of one drill session of the signed-in user (session report, T-4), oldest first, at most DRILL_SESSION_MAX. RLS:
 * own rows only. The spot jsonb is untrusted: every row goes through `read` = drill.ts readRecord (malformed rows
 * dropped; passed in so that drill.ts stays out of the main chunk).
 */
export async function loadDrillSession(sessionId: string, read: (x: unknown) => DrillRecord | null): Promise<DrillRecord[]> {
  if (!supabaseConfigured) return [];
  const supabase = await client.get();
  const { data, error } = await supabase
    .from('drill_decisions')
    .select(DRILL_COLUMNS)
    .eq('session_id', sessionId)
    .order('created_at', { ascending: true })
    .limit(DRILL_SESSION_MAX);
  if (error) throw error;
  return (data ?? []).map(read).filter((r): r is DrillRecord => r !== null);
}

const PFD_COLUMNS = 'id,session_id,node,stack_bb,model,hand,action,best,grade,ev_loss_bb,stake_bb,spot,created_at';

/** Saves one preflop-drill decision (B-45b) of user `userId`, as saveDrillDecision: the row's id and server timestamp. */
export async function savePreflopDecision(userId: string, r: PfdDecision): Promise<{ id: number; created_at: string } | null> {
  return insertDecision('preflop_decisions', userId, r);
}

/**
 * The signed-in user's latest preflop-drill decisions, newest first (RLS: own rows only), with their spots: the session
 * reports are read from them. Rows are untrusted: `read` = readPfdDecision (malformed rows dropped).
 */
export async function loadPreflopDecisions(limit: number, read: (x: unknown) => PfdDecision | null): Promise<PfdDecision[]> {
  if (!supabaseConfigured) return [];
  const supabase = await client.get();
  const { data, error } = await supabase.from('preflop_decisions').select(PFD_COLUMNS).order('created_at', { ascending: false }).limit(limit);
  if (error) throw requestError(error);
  return (data ?? []).map(read).filter((r): r is PfdDecision => r !== null);
}

/** Saves the graded decisions of one hand against a bot (T-11e) of user `userId`, in one request. */
export async function saveBotDecisions(userId: string, rows: readonly BotDecision[]): Promise<void> {
  if (!supabaseConfigured || !rows.length) return;
  const supabase = await client.get();
  const { error } = await supabase.from('bot_decisions').insert(rows.map(({ id: _id, created_at: _clientTime, ...row }) => ({ ...row, user_id: userId })));
  if (error) throw requestError(error);
}

/** The signed-in user's latest decisions against the bots, newest first (RLS: own rows only). Rows are untrusted: `read` = readBotHistory. */
export async function loadBotDecisions(limit: number, read: (x: unknown) => BotDecision[]): Promise<BotDecision[]> {
  if (!supabaseConfigured) return [];
  const supabase = await client.get();
  const { data, error } = await supabase.from('bot_decisions').select('id,hand_id,street,facing,bot,hand,action,best,grade,ev_loss_bb,pot_bb,spot,created_at')
    .order('created_at', { ascending: false }).limit(limit);
  if (error) throw requestError(error);
  return read(data);
}

/** Rows per request of an import of real hands. */
const REAL_CHUNK = 500;
/** Saves scored decisions of real hands (T-8b) of user `userId`; a decision imported before is replaced. */
export async function saveRealDecisions(userId: string, rows: readonly RealDecision[]): Promise<void> {
  if (!supabaseConfigured) return;
  const supabase = await client.get();
  for (let i = 0; i < rows.length; i += REAL_CHUNK) {
    const { error } = await supabase.from('hand_decisions').upsert(rows.slice(i, i + REAL_CHUNK).map((r) => ({ ...r, user_id: userId })), { onConflict: 'user_id,hand_no,seq' });
    if (error) throw requestError(error);
  }
}

/** The signed-in user's latest decisions in real hands (RLS: own rows only). Rows are untrusted: `read` = readRealHands. */
export async function loadRealDecisions(limit: number, read: (x: unknown) => RealDecision[]): Promise<RealDecision[]> {
  if (!supabaseConfigured) return [];
  const supabase = await client.get();
  const { data, error } = await supabase.from('hand_decisions').select('hand_no,seq,played_at,src,kind,band,hand,action,best,grade,ev_loss_bb,model,spot,created_at')
    .order('played_at', { ascending: false, nullsFirst: false }).limit(limit);
  if (error) throw requestError(error);
  return read(data);
}

/** Deletes every kept decision of the user's real hands. */
export async function deleteRealDecisions(userId: string): Promise<void> {
  if (!supabaseConfigured) return;
  const supabase = await client.get();
  const { error } = await supabase.from('hand_decisions').delete().eq('user_id', userId);
  if (error) throw requestError(error);
}

const DRILL_COLUMNS = 'id,session_id,stage,node,hand,action,grade,ev_loss_bb,stake_bb,ev_loss_icm,spot,created_at';

/** Decisions the training plan reads per drill: this many of the newest ones, and of the mistakes and their replays. */
export const TRAINING_ROWS = 1000;

/**
 * The signed-in user's history of one drill for the training plan (T-8; RLS: own rows only), newest first: `recent` = the
 * newest decisions; `review` = Mistakes, Blunders and every "Drill lại" answer, which reach further back. Rows are
 * untrusted: `read` drops malformed ones. `full`: older decisions than `recent` may exist.
 */
export async function loadTrainingRows<T>(drill: 'pushfold' | 'preflop', read: (x: unknown) => T | null): Promise<{ recent: T[]; review: T[]; full: boolean }> {
  if (!supabaseConfigured) return { recent: [], review: [], full: false };
  const supabase = await client.get();
  const query = () => (drill === 'pushfold' ? supabase.from('drill_decisions').select(DRILL_COLUMNS) : supabase.from('preflop_decisions').select(PFD_COLUMNS));
  const [a, b] = await Promise.all([
    query().order('created_at', { ascending: false }).limit(TRAINING_ROWS),
    query().or('grade.in.(mistake,blunder),spot->>replay.eq.true').order('created_at', { ascending: false }).limit(TRAINING_ROWS),
  ]);
  if (a.error) throw requestError(a.error);
  if (b.error) throw requestError(b.error);
  const rows = (data: unknown[] | null) => (data ?? []).map(read).filter((r): r is T => r !== null);
  return { recent: rows(a.data), review: rows(b.data), full: (a.data?.length ?? 0) >= TRAINING_ROWS };
}

/** A custom drill row (T-9); `data` is untrusted jsonb (customDrill.ts readSaved). */
export interface CustomDrillRow { id: string; data: unknown; updated_at: string }

/** The signed-in user's custom drills, newest first (RLS: own rows only). */
export async function listCustomDrills(limit: number): Promise<CustomDrillRow[]> {
  if (!supabaseConfigured) return [];
  const supabase = await client.get();
  const { data, error } = await supabase.from('custom_drills').select('id,data,updated_at').order('updated_at', { ascending: false }).limit(limit);
  if (error) throw requestError(error);
  return (data ?? []) as CustomDrillRow[];
}

/** Inserts or replaces custom drills of user `userId` (the signed-in user; RLS rejects others). */
export async function saveCustomDrills(userId: string, rows: readonly CustomDrillRow[]): Promise<void> {
  if (!supabaseConfigured) throw new Error('Supabase is not configured');
  const supabase = await client.get();
  const { error } = await supabase.from('custom_drills').upsert(rows.map((r) => ({ ...r, user_id: userId })), { onConflict: 'id' });
  if (error) throw requestError(error);
}

export async function deleteCustomDrill(id: string): Promise<void> {
  if (!supabaseConfigured) return;
  const supabase = await client.get();
  const { error } = await supabase.from('custom_drills').delete().eq('id', id);
  if (error) throw requestError(error);
}
