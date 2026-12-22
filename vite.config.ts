import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { authPreloadScript } from './src/lib/authBoot';

/**
 * QA B-66a perf F-1: a returning signed-in user (stored session) or a sign-in link redirect loads the lazy supabase-js
 * chunk at startup (main.tsx). An inline <head> script preloads it, so it downloads in parallel with index.js instead
 * of after it; anonymous visitors do not request it. First in <head>: an inline script after a stylesheet waits for it
 * (measured +200 ms on Fast 3G). The script is ~0.5 KB, so <meta charset> stays within the first 1024 bytes. Build only, and only when the chunk exists: it is emitted only
 * when VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY are set (without them the account code is dropped).
 */
function authPreload(): Plugin {
  let base = '/';
  return {
    name: 'gto-auth-preload',
    apply: 'build',
    configResolved(c) { base = c.base; },
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        const chunk = Object.values(ctx.bundle ?? {}).find((c) => c.type === 'chunk' && c.name === 'supabaseClient');
        if (!chunk) return;
        return [{ tag: 'script', children: authPreloadScript(base + chunk.fileName), injectTo: 'head-prepend' }];
      },
    },
  };
}

export default defineConfig({
  plugins: [react(), authPreload()],
  worker: { format: 'es' },
});
