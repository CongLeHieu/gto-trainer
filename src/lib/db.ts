import { createClient, SupabaseClient } from '@supabase/supabase-js';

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

/** Saves one answer for the signed-in user. Returns false when there is nothing to save to; throws on DB errors. */
export async function saveDrill(r: DrillResult): Promise<boolean> {
  if (!supabase) return false;
  // getSession() reads the locally cached session (no Auth-server round-trip per answer).
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return false;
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

/** Tournament settings row for the signed-in user (raw jsonb; validate with deserializeSettings). null = none saved / not signed in. */
export async function loadTournamentSettings(): Promise<unknown | null> {
  if (!supabase) return null;
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return null;
  const { data, error } = await supabase.from('tournament_settings').select('settings').eq('user_id', session.user.id).maybeSingle();
  if (error) throw error;
  return data?.settings ?? null;
}

/** Upserts the signed-in user's tournament settings. Returns false when not signed in / no Supabase. */
export async function saveTournamentSettings(settings: unknown): Promise<boolean> {
  if (!supabase) return false;
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return false;
  const { error } = await supabase
    .from('tournament_settings')
    .upsert({ user_id: session.user.id, settings, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
  if (error) throw error;
  return true;
}
