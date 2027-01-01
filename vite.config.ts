import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { authPreloadScript } from './src/lib/authBoot.ts';

/**
 * QA B-66a perf F-1: a returning signed-in user (stored session) or a sign-in link redirect loads the lazy supabase-js
 * chunk at startup (main.tsx). An inline <head> script preloads it, so it downloads in parallel with index.js instead
 * of after it; anonymous visitors do not request it. First in <head>: an inline script after a stylesheet waits for it
 * (measured +200 ms on Fast 3G). The script is ~0.5 KB, so <meta charset> stays within the first 1024 bytes. Build
 * only, and only when VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY are set (without them the account code is dropped, but
 * Rolldown still emits the chunk).
 */
function authPreload(): Plugin {
  let base = '/';
  let configured = false;
  return {
    name: 'gto-auth-preload',
    apply: 'build',
    configResolved(c) {
      base = c.base;
      configured = !!(c.env.VITE_SUPABASE_URL && c.env.VITE_SUPABASE_ANON_KEY);
    },
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        if (!configured) return;
        const chunk = Object.values(ctx.bundle ?? {}).find((c) => c.type === 'chunk' && c.name === 'supabaseClient');
        if (!chunk) return;
        return [{ tag: 'script', children: authPreloadScript(base + chunk.fileName), injectTo: 'head-prepend' }];
      },
    },
  };
}

export default defineConfig({
  plugins: [react(), authPreload()],
  // The browsers Vite 5 built for ('modules'); the Vite 8 default (Safari 16.4+) would drop older phones, e.g. it emits
  // `@media (width<=640px)`, which they ignore.
  build: {
    target: ['es2020', 'edge88', 'firefox78', 'chrome87', 'safari14'],
    // Small fonts stay files: inlined they grow the first CSS by 3 KB gzipped
    assetsInlineLimit: (file) => (file.endsWith('.woff2') ? false : undefined),
  },
  worker: { format: 'es' },
  // Many tests run full solves: 2-6 s here, up to twice that on a slow CI runner (the default limit is 5 s).
  test: { testTimeout: 30_000 },
});
