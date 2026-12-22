// B-66 beginner mode runtime (docs/specs/B-66.md §2): the prefs store (device copy in localStorage, account copy in the
// Supabase user metadata), the "Thuật ngữ" dialog state, and the lazy glossary chunk loader.
import { useEffect } from 'react';
import type { User } from '@supabase/supabase-js';
import { supabase } from '../lib/db';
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

/** Device prefs, decided once: a device without a copy gets the default (defaultOn) written on the first load. */
function initial(): BeginnerPrefs {
  const device = readPrefs(browserStore.getItem(BEGINNER_KEY));
  const p = mergePrefs(device, null, defaultOn(storageKeys()));
  browserStore.setItem(BEGINNER_KEY, serializePrefs(p));
  return p;
}

const store = moduleStore<BeginnerPrefs>(initial());

/** Account copy writer while signed in (beginnerSync chunk, loaded at sign-in only). */
let push: ((p: BeginnerPrefs) => void) | null = null;

function save(p: BeginnerPrefs) {
  store.set(p);
  browserStore.setItem(BEGINNER_KEY, serializePrefs(p));
  push?.(p);
}

export const useBeginner = store.use;
export const setOn = (on: boolean) => save({ ...store.get(), on });
export const dismiss = (tab: IntroTab) => { const p = store.get(); if (!p.seen.includes(tab)) save({ ...p, seen: [...p.seen, tab] }); };
export const resetIntros = () => save({ ...store.get(), seen: [] });

/**
 * Account sync (App): at sign-in (a new user id) the account copy is merged into the device one and written back when
 * it differs (beginnerSync); later changes are written by save(). Signed out, the device keeps its own copy.
 */
export function useBeginnerSync(user: User | null) {
  const uid = user?.id;
  useEffect(() => {
    if (!uid || !user || !supabase) return;
    let stop: (() => void) | undefined;
    let live = true;
    // `user` is read at sign-in only: a later user object (token refresh) must not undo an unsaved local change.
    import('./beginnerSync').then((m) => {
      if (!live) return;
      const s = m.startSync(user, store.get(), save);
      push = s.push;
      stop = s.cancel;
    }, () => { /* no account copy this session: the device copy holds */ });
    return () => { live = false; push = null; stop?.(); };
  }, [uid]);
}

/** Prefetch of the glossary chunk on idle after first paint while beginner mode is on (never rejects). */
export function useGlossaryPrefetch(on: boolean) {
  useEffect(() => {
    if (!on) return;
    const go = () => { loadGlossary().catch(() => {}); };
    if (typeof requestIdleCallback === 'function') {
      const h = requestIdleCallback(go, { timeout: 5000 });
      return () => cancelIdleCallback(h);
    }
    const t = setTimeout(go, 2000);
    return () => clearTimeout(t);
  }, [on]);
}

// ---- "Thuật ngữ" dialog state ----
const dialog = moduleStore<{ open: boolean; at: GlossaryId | null }>({ open: false, at: null });
let opener: HTMLElement | null = null;

export const useGlossaryDialog = dialog.use;
/**
 * Opens "Thuật ngữ" (scrolled to `at`) once its chunk is loaded (a failed load leaves it closed); focus goes back to
 * `from` (else the header button) when it closes.
 */
export function openGlossary(at: GlossaryId | null, from: HTMLElement | null) {
  loadGlossary().then(() => {
    opener = from;
    dialog.set({ open: true, at });
  }, () => {});
}
export function closeGlossary() {
  dialog.set({ open: false, at: null });
  const back = opener?.isConnected ? opener : document.querySelector<HTMLElement>('.hdr-help');
  opener = null;
  back?.focus();
}
