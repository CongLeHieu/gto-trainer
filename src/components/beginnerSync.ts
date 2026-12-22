// B-66 account copy of the beginner prefs (lazy, loaded at sign-in only): Supabase auth user_metadata.gto_beginner,
// written with auth.updateUser (GoTrue merges top-level metadata keys). The metadata is user-writable: read via readPrefs.
import type { User } from '@supabase/supabase-js';
import { loadedSupabase } from '../lib/db';
import { BeginnerPrefs, mergePrefs, META_KEY, readPrefs } from '../lib/beginner';
import { accountSync } from '../lib/beginnerAccount';

/**
 * Merges the account copy into the device prefs (mergePrefs: unsynced device changes first, then the account `on`;
 * union of `seen`), saves the result (`save` also pushes it, so it is written back when it differs from the account
 * copy) and returns the writer for later changes. `synced(p)` runs once the account holds `p`.
 */
export function startSync(user: User, device: BeginnerPrefs, save: (p: BeginnerPrefs) => void, synced: (p: BeginnerPrefs) => void = () => {}) {
  const account = readPrefs(user.user_metadata?.[META_KEY]);
  // Signed in, so the client is loaded: the write starts synchronously (pagehide flush). auth-js does not order it before
  // a later signOut(), so AuthBox awaits the flush before signing out (QA B-66a R-1).
  const sync = accountSync((p) => loadedSupabase()!.auth.updateUser({ data: { [META_KEY]: p } }), synced);
  sync.known(account);
  const merged = mergePrefs(device, account, device.on);
  save(merged);
  sync.push(merged);
  return sync;
}
