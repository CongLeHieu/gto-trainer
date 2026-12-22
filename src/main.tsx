import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { shouldLoadAuthAtStartup } from './lib/authBoot';
import { getSupabase, supabaseConfigured } from './lib/db';
import './styles.css';

// B-66a: supabase-js is a lazy chunk. A returning signed-in user (stored session key) or a sign-in link redirect (auth
// params in the URL, read by supabase-js before anything else touches the URL) loads it now, before the first render;
// everyone else loads it on demand (sign-in UI, data calls), so anonymous first paint never downloads it.
if (supabaseConfigured && shouldLoadAuthAtStartup(storageKeys(), location.href)) getSupabase().catch(() => { /* Auth UI offers a retry */ });

function storageKeys(): string[] {
  try { return Object.keys(localStorage); } catch { return []; }
}

// Vercel exposes VITE_VERCEL_ENV at build time on Vercel only; elsewhere the insights chunk is never loaded.
const VercelInsights = import.meta.env.PROD && import.meta.env.VITE_VERCEL_ENV ? React.lazy(() => import('./components/VercelInsights')) : null;

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
    {VercelInsights && (
      <React.Suspense fallback={null}>
        <VercelInsights />
      </React.Suspense>
    )}
  </React.StrictMode>,
);
