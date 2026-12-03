import { createClient, SupabaseClient } from '@supabase/supabase-js';
import type { DrillRecord } from './drill';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** null when Supabase env vars are not configured: the app then runs local-only. */
export const supabase: SupabaseClient | null = url && key ? createClient(url, key) : null;

export interface SavedRange {
  id: string;
  name: string;
  data: number[];
  created_at: string;
}

export async function listRanges(): Promise<SavedRange[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.from('ranges').select('id,name,data,created_at').order('created_at', { ascending: false });
  if (error) throw error;
  return data as SavedRange[];
}

export async function saveRange(name: string, data: number[]) {
  if (!supabase) throw new Error('Supabase is not configured');
  const { error } = await supabase.from('ranges').insert({ name, data });
  if (error) throw error;
}

export async function deleteRange(id: string) {
  if (!supabase) return;
  const { error } = await supabase.from('ranges').delete().eq('id', id);
  if (error) throw error;
}

export interface DrillResult {
  position: string;
  hand: string;
  action: string;
  correct_freq: number;
  correct: boolean;
}

/** Id of the signed-in user, or null (no Supabase / signed out). getSession() reads the locally cached session (no Auth-server round-trip). */
export async function currentUserId(): Promise<string | null> {
  if (!supabase) return null;
  const { data: { session } } = await supabase.auth.getSession();
  return session?.user.id ?? null;
}

/** Saves one answer for the signed-in user. Returns false when there is nothing to save to; throws on DB errors. */
export async function saveDrill(r: DrillResult): Promise<boolean> {
  if (!supabase || !(await currentUserId())) return false;
  const { error } = await supabase.from('drill_results').insert(r);
  if (error) throw error;
  return true;
}

export async function drillStats(): Promise<{ position: string; total: number; correct: number }[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.from('drill_stats').select('position,total,correct');
  if (error) throw error;
  return data ?? [];
}

/** Tournament settings row of user `userId` (raw jsonb; read it with readStoredSettings). null = none saved / no Supabase. */
export async function loadTournamentSettings(userId: string): Promise<unknown | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.from('tournament_settings').select('settings').eq('user_id', userId).maybeSingle();
  if (error) throw error;
  return data?.settings ?? null;
}

/** Upserts the tournament settings of user `userId` (the signed-in user; RLS rejects others). Returns false without Supabase. */
export async function saveTournamentSettings(userId: string, settings: unknown): Promise<boolean> {
  if (!supabase) return false;
  const { error } = await supabase
    .from('tournament_settings')
    .upsert({ user_id: userId, settings, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
  if (error) throw error;
  return true;
}

/**
 * Saves one tournament-drill decision (B-6) of user `userId` (the signed-in user; RLS rejects others): the row's id and
 * its server timestamp, or null without Supabase. `created_at` is left to the DB default (QA B-6 R-3: history order
 * must not depend on the device clock). An expired session throws a SessionExpiredError (QA B-6 R-4).
 */
export async function saveDrillDecision(userId: string, r: DrillRecord): Promise<{ id: number; created_at: string } | null> {
  if (!supabase) return null;
  const { created_at: _clientTime, ...row } = r;
  const { data, error } = await supabase.from('drill_decisions').insert({ ...row, user_id: userId }).select('id,created_at').single();
  if (error) throw SESSION_ERRORS.has(error.code) ? new SessionExpiredError() : error;
  return data as { id: number; created_at: string };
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

/** Columns of drill_decisions read by the history summary (drill.ts historySummary); `id` only for rows from the DB. */
export type DrillHistoryRow = Pick<DrillRecord, 'session_id' | 'stage' | 'node' | 'grade' | 'ev_loss_bb' | 'stake_bb' | 'ev_loss_icm' | 'created_at'> & { id?: number };

/** The signed-in user's latest drill decisions (newest first, at most `limit`; RLS: own rows only). */
export async function loadDrillDecisions(limit = 1000): Promise<DrillHistoryRow[]> {
  if (!supabase) return [];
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
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('drill_decisions')
    .select('id,session_id,stage,node,hand,action,grade,ev_loss_bb,stake_bb,ev_loss_icm,spot,created_at')
    .eq('session_id', sessionId)
    .order('created_at', { ascending: true })
    .limit(DRILL_SESSION_MAX);
  if (error) throw error;
  return (data ?? []).map(read).filter((r): r is DrillRecord => r !== null);
}
