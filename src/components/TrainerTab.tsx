import type { User } from '@supabase/supabase-js';
import { LazySlot } from './ErrorBoundary';
import { lazyRetry, Loading } from './lazyRetry';
import { onSharedDrill } from './sharedDrill';
import { TabIntro } from './TabIntro';
import { planBar, setView, view, VIEWS } from './trainerView';

// Tournament drill (B-6): own chunk (drill engine, table view, history).
const DrillTab = lazyRetry(() => import('./DrillTab').then((m) => ({ default: m.DrillTab })));
// Preflop drill 15–60bb (B-45): own chunk, loaded when its view is picked (prefetched on hover / focus).
const PreflopDrill = lazyRetry(() => import('./PreflopDrill').then((m) => ({ default: m.PreflopDrill })));
// Tournament run mode (T-7): own chunk, loaded when its view is picked (prefetched on hover / focus).
const TourneyRun = lazyRetry(() => import('./TourneyRun').then((m) => ({ default: m.TourneyRun })));
// Hands against the GTO bot (T-11a): own chunk.
const PlayBot = lazyRetry(() => import('./PlayBot').then((m) => ({ default: m.PlayBot })));
// The mini-tournament against the bots (T-11d): own chunk.
const PlayMini = lazyRetry(() => import('./PlayMini').then((m) => ({ default: m.PlayMini })));
// Leak profile, hands to review and the daily plan (T-8): own chunk.
const TrainingPlan = lazyRetry(() => import('./TrainingPlan').then((m) => ({ default: m.TrainingPlan })));
const PRELOAD = { preflop: PreflopDrill.preload, run: TourneyRun.preload, bot: PlayBot.preload, mini: PlayMini.preload, plan: TrainingPlan.preload } as const;

/** An opened drill link (T-9) is a push/fold drill: its view shows it (the stored choice is kept). */
onSharedDrill(() => view.set({ v: 'pushfold' }));

/** Trainer tab: the push/fold tournament drill, the preflop drill 15–60bb (B-45), the tournament run (T-7), hands against the bot (T-11a), the mini-tournament (T-11d) or the training plan (T-8), switched at the top. */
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
      {(v === 'pushfold' || v === 'preflop') && <PlanBar uid={user?.id ?? ''} />}
      {v === 'pushfold' && <TabIntro tab="trainer" />}
      {v === 'pushfold' && <Loading fallback={<p className="muted">Đang tải…</p>}><DrillTab user={user} /></Loading>}
      {v === 'preflop' && <LazySlot fallback={<p className="muted">Đang tải…</p>}><PreflopDrill uid={user?.id} /></LazySlot>}
      {v === 'run' && <LazySlot fallback={<p className="muted">Đang tải…</p>}><TourneyRun /></LazySlot>}
      {v === 'bot' && <LazySlot fallback={<p className="muted">Đang tải…</p>}><PlayBot /></LazySlot>}
      {v === 'mini' && <LazySlot fallback={<p className="muted">Đang tải…</p>}><PlayMini /></LazySlot>}
      {v === 'plan' && <LazySlot fallback={<p className="muted">Đang tải…</p>}><TrainingPlan uid={user?.id} /></LazySlot>}
    </div>
  );
}

/** The plan step being played: its progress and the way back to the plan. */
function PlanBar({ uid }: { uid: string }) {
  const { step } = planBar.use();
  if (!step || step.uid !== uid) return null;
  const over = step.of > 0 && step.done >= step.of;
  return (
    <div className="row small tp-bar">
      <span>{over && 'Xong: '}{step.title}{step.of > 0 && <> · <b>{step.done}/{step.of}</b></>}</span>
      <button className={over ? 'primary' : ''} onClick={() => { planBar.set({ back: true }); setView('plan'); }}>Về kế hoạch</button>
      <span className="sr-only" role="status">{over && 'Xong bước này của kế hoạch'}</span>
    </div>
  );
}
