// Local (browser) copies of the tournament settings, one per owner: `gto.tournamentSettings:<user id>` for each
// account that signed in on this device and `gto.tournamentSettings:anon` for edits made while signed out.
// Keeping copies apart by key means one account's settings can never be shown to, or pushed into, another account.
// The storage is injected (browserStore in the app, a Map in tests).
import { readStoredSettings, StoredSettings } from './tournament';

export type KeyValueStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** localStorage that never throws (storage missing, disabled or full: reads give null, writes are dropped). */
export const browserStore: KeyValueStore = {
  getItem: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  setItem: (k, v) => { try { localStorage.setItem(k, v); } catch { /* keep in memory */ } },
  removeItem: (k) => { try { localStorage.removeItem(k); } catch { /* ignore */ } },
};

/** Parsed JSON of a browser copy (untrusted); null when missing or damaged. */
export const readJson = (key: string): unknown => { try { return JSON.parse(browserStore.getItem(key) ?? 'null'); } catch { return null; } };

/** Single unkeyed copy written by earlier builds (envelope with an optional `ownerId`). */
export const LEGACY_KEY = 'gto.tournamentSettings';
export const storageKey = (owner: string | null) => `${LEGACY_KEY}:${owner ?? 'anon'}`;

/**
 * Moves the legacy unkeyed copy to its owner's key (the signed-out key when it has no `ownerId`), unless that key
 * already holds a copy. Runs once: the legacy key is removed afterwards.
 */
export function migrateLegacyCopy(store: KeyValueStore): void {
  const raw = store.getItem(LEGACY_KEY);
  if (raw === null) return;
  let owner: string | null = null;
  try {
    const o: unknown = JSON.parse(raw);
    const id = o && typeof o === 'object' ? (o as { ownerId?: unknown }).ownerId : undefined;
    if (typeof id === 'string' && id) owner = id;
  } catch { /* unreadable: treated as a signed-out copy (and read as invalid) */ }
  if (store.getItem(storageKey(owner)) === null) store.setItem(storageKey(owner), raw);
  store.removeItem(LEGACY_KEY);
}

export function readLocalCopy(store: KeyValueStore, owner: string | null): StoredSettings {
  return readStoredSettings(store.getItem(storageKey(owner)));
}

/**
 * The local copy of account `userId`. On the first sign-in on this device (no copy under its key yet) the signed-out
 * copy is adopted: moved to the account's key, so a later account never receives it.
 */
export function loadAccountCopy(store: KeyValueStore, userId: string): StoredSettings {
  const own = readLocalCopy(store, userId);
  if (own.kind !== 'none') return own;
  const anon = readLocalCopy(store, null);
  if (anon.kind !== 'ok') return own;
  store.setItem(storageKey(userId), store.getItem(storageKey(null))!);
  store.removeItem(storageKey(null));
  return anon;
}
