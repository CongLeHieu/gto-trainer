import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { lazyRetry, Loading } from './components/lazyRetry';
import { ErrorBoundary } from './components/ErrorBoundary';
import { takeSignInLinkError } from './components/signInLink';
import { shouldLoadAuthAtStartup } from './lib/authBoot';
import { restoreSession, supabaseConfigured } from './lib/db';
// Phudu (Dương Trần): a revival of the hand-painted lettering on old Saigon shop signs; brand name only
import '@fontsource/phudu/700.css';
import '@fontsource/be-vietnam-pro/400.css';
import '@fontsource/be-vietnam-pro/600.css';
import './styles.css';

// B-66a: supabase-js is a lazy chunk. A returning signed-in user (stored session key) or a sign-in link redirect (auth
// params in the URL, read by supabase-js before anything else touches the URL) loads it now, before the first render;
// everyone else loads it on demand (sign-in UI, data calls), so anonymous first paint never downloads it. Meanwhile the
// header shows "Đang khôi phục phiên…" (or the load error with "Thử lại"). index.html preloads the chunk in this case
// (vite.config.ts authPreload, QA B-66a perf F-1).
if (supabaseConfigured && shouldLoadAuthAtStartup(storageKeys(), location.href)) {
  restoreSession();
  // After the test above (the user needs the client to ask for a new link), before supabase-js reads the URL.
  takeSignInLinkError();
}

function storageKeys(): string[] {
  try { return Object.keys(localStorage); } catch { return []; }
}

// Vercel exposes VITE_VERCEL_ENV at build time on Vercel only; elsewhere the insights chunk is never loaded.
const VercelInsights = import.meta.env.PROD && import.meta.env.VITE_VERCEL_ENV ? React.lazy(() => import('./components/VercelInsights')) : null;

// Phase 4 prototype: /?lab=postflop opens the postflop solver page (a lazy chunk) instead of the app.
const PostflopLab = new URLSearchParams(location.search).get('lab') === 'postflop' ? lazyRetry(() => import('./postflop/LabPage')) : null;

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {PostflopLab ? (
      <ErrorBoundary>
        <Loading fallback={<p className="muted">Đang tải…</p>}>
          <PostflopLab />
        </Loading>
      </ErrorBoundary>
    ) : (
      <App />
    )}
    {VercelInsights && (
      <React.Suspense fallback={null}>
        <VercelInsights />
      </React.Suspense>
    )}
  </React.StrictMode>,
);
