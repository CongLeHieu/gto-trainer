// QA B-66a R-1: sign-out that cannot be undone by an account write in flight. auth-js (lockless by default) runs
// `updateUser` and `signOut` concurrently; an `updateUser` answered after the sign-out saves the old session back to
// storage and emits USER_UPDATED, so the user is signed in again (until the revoked token expires).
import type { SupabaseClient } from '@supabase/supabase-js';

type Auth = Pick<SupabaseClient['auth'], 'getSession' | 'signOut'>;

/** Longest wait for the account writes before signing out anyway (the backstop below still covers a later write). */
export const SIGN_OUT_WAIT_MS = 3000;

/**
 * Signs out once `writes` (the pending / in-flight account writes, never rejecting) have settled, waiting at most
 * `waitMs`. Backstop: if a session of the same user is back after the sign-out (now, or once `writes` settle), it is
 * removed from this device (`scope: 'local'`). Resolves with the sign-out error message, or null when signed out.
 */
export async function signOutAfter(auth: Auth, writes: Promise<void>, waitMs = SIGN_OUT_WAIT_MS): Promise<string | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([writes, new Promise<void>((r) => { timer = setTimeout(r, waitMs); })]);
  clearTimeout(timer);
  const uid = (await auth.getSession()).data.session?.user.id;
  const { error } = await auth.signOut();
  if (error) return error.message; // still signed in (e.g. offline): the session is kept, as before
  const backstop = async () => {
    const s = (await auth.getSession()).data.session;
    if (s && s.user.id === uid) await auth.signOut({ scope: 'local' });
  };
  await backstop();
  writes.then(backstop).catch(() => {}); // a write that outlived the wait
  return null;
}
