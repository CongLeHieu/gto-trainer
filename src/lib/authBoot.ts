// B-66a: should the Supabase client load at startup (before the first render) rather than on demand? Pure.

/** auth-js default storage key of a stored session: `sb-<project ref>-auth-token`. */
export const SESSION_KEY = /^sb-.+-auth-token$/;
/**
 * URL params of an auth callback, as auth-js `_initialize` reads them (hash and query): implicit flow (our magic link)
 * `access_token` or an error, PKCE `code`.
 */
export const CALLBACK_PARAMS = ['access_token', 'error', 'error_description', 'error_code', 'code'];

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

/**
 * Inline `<head>` script of the production index.html (vite.config.ts authPreload, QA B-66a perf F-1): the same test as
 * shouldLoadAuthAtStartup, built from the same constants, adds `<link rel="modulepreload" href>` for the supabase-js
 * chunk, so a returning signed-in user fetches it in parallel with index.js instead of after it. Plain ES5, no throw.
 */
export function authPreloadScript(href: string): string {
  return `(function(){try{var r=${SESSION_KEY.toString()},p=${JSON.stringify(CALLBACK_PARAMS)},k=[];` +
    `try{k=Object.keys(localStorage)}catch(e){}` +
    `var u=new URL(location.href),q=[u.searchParams,new URLSearchParams(u.hash.slice(1))];` +
    `if(k.some(function(x){return r.test(x)})||q.some(function(s){return p.some(function(n){return s.has(n)})})){` +
    `var l=document.createElement('link');l.rel='modulepreload';l.href=${JSON.stringify(href)};document.head.appendChild(l)}}catch(e){}})()`;
}
