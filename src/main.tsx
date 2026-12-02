import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles.css';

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
