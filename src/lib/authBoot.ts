// B-66a: should the Supabase client load at startup (before the first render) rather than on demand? Pure.

/** auth-js default storage key of a stored session: `sb-<project ref>-auth-token`. */
const SESSION_KEY = /^sb-.+-auth-token$/;
/**
 * URL params of an auth callback, as auth-js `_initialize` reads them (hash and query): implicit flow (our magic link)
 * `access_token` or an error, PKCE `code`.
 */
const CALLBACK_PARAMS = ['access_token', 'error', 'error_description', 'error_code', 'code'];

function urlParams(href: string): URLSearchParams[] {
  try {
    const u = new URL(href);
    return [u.searchParams, new URLSearchParams(u.hash.slice(1))];
  } catch {
    return [];
  }
}

/**
 * True when the user is likely signed in (a stored session key) or is returning from a sign-in link (callback params in
 * the URL hash or query): then the client must load at once, so the session is restored / read from the URL as before.
 */
export function shouldLoadAuthAtStartup(storageKeys: readonly string[], href: string): boolean {
  if (storageKeys.some((k) => SESSION_KEY.test(k))) return true;
  return urlParams(href).some((p) => CALLBACK_PARAMS.some((k) => p.has(k)));
}
