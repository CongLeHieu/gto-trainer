// B-66 beginner mode runtime (docs/specs/B-66.md §2): the prefs store (device copy in localStorage, account copy in the
// Supabase user metadata), the "Thuật ngữ" dialog and term popover state, and the lazy glossary chunk loader.
import { useEffect } from 'react';
import type { User } from '@supabase/supabase-js';
import { supabaseConfigured } from '../lib/db';
import { BEGINNER_KEY, BeginnerPrefs, defaultOn, IntroTab, mergePrefs, readPrefs, serializePrefs } from '../lib/beginner';
import type { GlossaryId } from '../lib/glossary';
import { memoImport } from './lazyRetry';
import { moduleStore } from './moduleStore';
import { browserStore } from '../lib/settingsStorage';

/** The Glossary chunk: dialog + glossary data (one lazy chunk, also the term popovers' definitions). */
export const loadGlossary = memoImport(() => import('./Glossary'));

function storageKeys(): string[] {
  try { return Object.keys(localStorage); } catch { return []; }
}

const store = moduleStore<BeginnerPrefs>(mergePrefs(readPrefs(browserStore.getItem(BEGINNER_KEY)), null, defaultOn(storageKeys())));

function persist(p: BeginnerPrefs) {
  store.set(p);
  browserStore.setItem(BEGINNER_KEY, serializePrefs(p));
}
// Device prefs are decided once: a device without a copy gets the default (defaultOn, not chosen) on the first load.
persist(store.get());

/** Account copy writer while signed in (beginnerSync chunk, loaded at sign-in only). */
let sync: { push(p: BeginnerPrefs): void; flush(): Promise<void> } | null = null;

/** A user change: kept `pending` on the device until the account holds it (it wins at the next sign-in). */
function save(p: BeginnerPrefs) {
  const q = { ...p, pending: true };
  persist(q);
  sync?.push(q);
}

/** The account holds `p`: drop the pending mark unless the prefs changed since. */
function synced(p: BeginnerPrefs) {
  const cur = store.get();
  if (cur.pending && serializePrefs({ ...cur, pending: false }) === serializePrefs({ ...p, pending: false })) persist({ ...cur, pending: false });
}

export const useBeginner = store.use;
export const setOn = (on: boolean) => save({ ...store.get(), on, chosen: true });
export const dismiss = (tab: IntroTab) => { const p = store.get(); if (!p.seen.includes(tab)) save({ ...p, seen: [...p.seen, tab] }); };
export const resetIntros = () => save({ ...store.get(), seen: [] });
/**
 * Writes an unsynced change now (before sign-out). Settles (never rejects) once it and any write still in flight have
 * settled: auth-js does not queue `updateUser` ahead of `signOut`, so the sign-out must wait for it (QA B-66a R-1).
 */
export const flushBeginner = (): Promise<void> => sync?.flush() ?? Promise.resolve();

/**
 * Account sync (App): at sign-in (a new user id) the account copy is merged into the device one and written back when
 * it differs (beginnerSync); later changes are written by save(), and flushed when the page is hidden. Signed out, the
 * device keeps its own copy (an unsynced change stays pending).
 */
export function useBeginnerSync(user: User | null) {
  const uid = user?.id;
  useEffect(() => {
    if (!uid || !user || !supabaseConfigured) return;
    let stop: (() => void) | undefined;
    let live = true;
    const onHide = () => { if (document.visibilityState === 'hidden') void sync?.flush(); };
    // `user` is read at sign-in only: a later user object (token refresh) must not undo an unsaved local change.
    import('./beginnerSync').then((m) => {
      if (!live) return;
      const s = m.startSync(user, store.get(), persist, synced);
      sync = s;
      stop = s.cancel;
      addEventListener('pagehide', s.flush);
      document.addEventListener('visibilitychange', onHide);
    }, () => { /* no account copy this session: the device copy holds */ });
    return () => {
      live = false;
      if (sync) { removeEventListener('pagehide', sync.flush); document.removeEventListener('visibilitychange', onHide); }
      sync = null;
      stop?.();
    };
  }, [uid]);
}

/** Starts loading the glossary chunk (hover / focus of the header button, idle prefetch); never rejects. */
export const prefetchGlossary = () => { loadGlossary().catch(() => {}); };

/** Prefetch of the glossary chunk on idle after first paint while beginner mode is on. */
export function useGlossaryPrefetch(on: boolean) {
  useEffect(() => {
    if (!on) return;
    if (typeof requestIdleCallback === 'function') {
      const h = requestIdleCallback(prefetchGlossary, { timeout: 5000 });
      return () => cancelIdleCallback(h);
    }
    const t = setTimeout(prefetchGlossary, 2000);
    return () => clearTimeout(t);
  }, [on]);
}

// ---- "Thuật ngữ" dialog and term popover state ----
export interface OpenTerm { key: string; id: GlossaryId; trigger: HTMLElement; label: string }
/** The open term popover (one at a time). */
export const termStore = moduleStore<{ open: OpenTerm | null }>({ open: null });
/** The dialog; focus goes back to `from` (else the header button) when it closes (Glossary). */
export const glossaryDialog = moduleStore<{ open: boolean; at: GlossaryId | null; from: HTMLElement | null }>({ open: false, at: null, from: null });

/** True while "Thuật ngữ" or a term popover is open (the drill clock pauses: reading must not cost a hand). */
export const isGlossaryOpen = () => glossaryDialog.get().open || !!termStore.get().open;
export function useGlossaryOpen(): boolean {
  const d = glossaryDialog.use().open;
  return termStore.use().open !== null || d;
}

/**
 * Opens "Thuật ngữ" (scrolled to `at`) once its chunk is loaded; resolves false when the load failed (left closed). A
 * slow load does not open it over what the user moved on to (focus went to another control meanwhile).
 */
export function openGlossary(at: GlossaryId | null, from: HTMLElement | null): Promise<boolean> {
  const before = document.activeElement;
  return loadGlossary().then(() => {
    const a = document.activeElement;
    if (a && a !== before && a !== document.body) return true;
    glossaryDialog.set({ open: true, at, from });
    return true;
  }, () => false);
}
