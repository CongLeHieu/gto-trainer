// B-66a: should the Supabase client load at startup (before the first render) rather than on demand? Pure.

/** auth-js default storage key of a stored session: `sb-<project ref>-auth-token`. */
export const SESSION_KEY = /^sb-.+-auth-token$/;
/** URL params of a failed auth callback. */
const ERROR_PARAMS = ['error', 'error_description', 'error_code'];
/**
 * URL params of an auth callback, as auth-js `_initialize` reads them (hash and query): implicit flow (our magic link)
 * `access_token` or an error, PKCE `code`.
 */
export const CALLBACK_PARAMS = ['access_token', ...ERROR_PARAMS, 'code'];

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
 * The error of a sign-in link redirect (B-66e; hash or query, e.g. an expired or used magic link), or null: a message in
 * Vietnamese, and the URL without it (path + remaining query; the hash, which holds only auth params then, is dropped).
 * The text of the URL is never shown: anyone can write a link with their own `error_description`.
 */
export function signInLinkError(href: string): { message: string; url: string } | null {
  const [query, hash] = urlParams(href);
  if (!query) return null;
  const has = (p: URLSearchParams) => ERROR_PARAMS.some((k) => p.has(k));
  const inHash = has(hash);
  if (!inHash && !has(query)) return null;
  const expired = [query, hash].some((p) => p.get('error_code') === 'otp_expired');
  const u = new URL(href);
  for (const k of ERROR_PARAMS) u.searchParams.delete(k);
  return {
    message: expired
      ? 'Link đăng nhập đã hết hạn hoặc đã được dùng. Nhập email để nhận link mới.'
      : 'Không đăng nhập được bằng link này. Nhập email để nhận link mới.',
    url: u.pathname + u.search + (inHash ? '' : u.hash),
  };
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
