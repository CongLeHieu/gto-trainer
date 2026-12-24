import { Suspense } from 'react';
import type { User } from '@supabase/supabase-js';
import { LazySlot } from './ErrorBoundary';
import { lazyRetry } from './lazyRetry';
import { moduleStore } from './moduleStore';
import { browserStore } from '../lib/settingsStorage';
import { TabIntro } from './TabIntro';

// Tournament drill (B-6): own chunk (drill engine, table view, history).
const DrillTab = lazyRetry(() => import('./DrillTab').then((m) => ({ default: m.DrillTab })));
// Preflop drill 15–60bb (B-45): own chunk, loaded when its view is picked (prefetched on hover / focus).
const PreflopDrill = lazyRetry(() => import('./PreflopDrill').then((m) => ({ default: m.PreflopDrill })));

const VIEWS = [['pushfold', 'Push/fold ≤ 20bb'], ['preflop', 'Preflop 15–60bb']] as const;
type View = (typeof VIEWS)[number][0];
const VIEW_KEY = 'gto.trainerView';
const view = moduleStore({ v: (browserStore.getItem(VIEW_KEY) === 'preflop' ? 'preflop' : 'pushfold') as View });
const setView = (v: View) => { view.set({ v }); browserStore.setItem(VIEW_KEY, v); };

/** Trainer tab: the push/fold tournament drill or the preflop drill 15–60bb (B-45), switched at the top. */
export function TrainerTab({ user }: { user: User | null }) {
  const { v } = view.use();
  return (
    <div>
      <div className="row" role="group" aria-label="Chế độ drill">
        {VIEWS.map(([x, l]) => (
          <button key={x} className={v === x ? 'active' : ''} aria-pressed={v === x}
            onMouseEnter={x === 'preflop' ? PreflopDrill.preload : undefined} onFocus={x === 'preflop' ? PreflopDrill.preload : undefined}
            onClick={() => setView(x)}>{l}</button>
        ))}
      </div>
      {v === 'pushfold' && <TabIntro tab="trainer" />}
      {v === 'pushfold'
        ? <Suspense fallback={<p className="muted">Đang tải…</p>}><DrillTab user={user} /></Suspense>
        : <LazySlot fallback={<p className="muted">Đang tải…</p>}><PreflopDrill /></LazySlot>}
    </div>
  );
}
