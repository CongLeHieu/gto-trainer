import { Suspense } from 'react';
import type { User } from '@supabase/supabase-js';
import { LazySlot } from './ErrorBoundary';
import { lazyRetry } from './lazyRetry';
import { moduleStore } from './moduleStore';
import { sharedDrill } from './sharedDrill';
import { browserStore } from '../lib/settingsStorage';
import { TabIntro } from './TabIntro';

// Tournament drill (B-6): own chunk (drill engine, table view, history).
const DrillTab = lazyRetry(() => import('./DrillTab').then((m) => ({ default: m.DrillTab })));
// Preflop drill 15–60bb (B-45): own chunk, loaded when its view is picked (prefetched on hover / focus).
const PreflopDrill = lazyRetry(() => import('./PreflopDrill').then((m) => ({ default: m.PreflopDrill })));
// Tournament run mode (T-7): own chunk, loaded when its view is picked (prefetched on hover / focus).
const TourneyRun = lazyRetry(() => import('./TourneyRun').then((m) => ({ default: m.TourneyRun })));
const PRELOAD = { preflop: PreflopDrill.preload, run: TourneyRun.preload } as const;

const VIEWS = [['pushfold', 'Push/fold ≤ 20bb'], ['preflop', 'Preflop 15–60bb'], ['run', 'Chơi cả giải']] as const;
type View = (typeof VIEWS)[number][0];
const VIEW_KEY = 'gto.trainerView';
const stored = browserStore.getItem(VIEW_KEY);
const view = moduleStore({ v: (VIEWS.some(([x]) => x === stored) ? stored : 'pushfold') as View });
const setView = (v: View) => { view.set({ v }); browserStore.setItem(VIEW_KEY, v); };
/** An opened drill link (T-9) is a push/fold drill: its view shows it (the stored choice is kept). */
const onShared = () => { if (sharedDrill.get().hash) view.set({ v: 'pushfold' }); };
onShared();
sharedDrill.subscribe(onShared);

/** Trainer tab: the push/fold tournament drill, the preflop drill 15–60bb (B-45) or the tournament run (T-7), switched at the top. */
export function TrainerTab({ user }: { user: User | null }) {
  const { v } = view.use();
  return (
    <div>
      <div className="row" role="group" aria-label="Chế độ drill">
        {VIEWS.map(([x, l]) => (
          <button key={x} className={v === x ? 'active' : ''} aria-pressed={v === x}
            onMouseEnter={x === 'pushfold' ? undefined : PRELOAD[x]} onFocus={x === 'pushfold' ? undefined : PRELOAD[x]}
            onClick={() => setView(x)}>{l}</button>
        ))}
      </div>
      {v === 'pushfold' && <TabIntro tab="trainer" />}
      {v === 'pushfold' && <Suspense fallback={<p className="muted">Đang tải…</p>}><DrillTab user={user} /></Suspense>}
      {v === 'preflop' && <LazySlot fallback={<p className="muted">Đang tải…</p>}><PreflopDrill /></LazySlot>}
      {v === 'run' && <LazySlot fallback={<p className="muted">Đang tải…</p>}><TourneyRun /></LazySlot>}
    </div>
  );
}
