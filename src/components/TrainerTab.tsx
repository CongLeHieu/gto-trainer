import { Suspense } from 'react';
import type { User } from '@supabase/supabase-js';
import { lazyRetry } from './lazyRetry';

// Tournament drill (B-6): own chunk (drill engine, table view, history).
const DrillTab = lazyRetry(() => import('./DrillTab').then((m) => ({ default: m.DrillTab })));

/** Trainer tab: the tournament drill (the old cash RFI drill was removed, B-67). */
export function TrainerTab({ user }: { user: User | null }) {
  return <Suspense fallback={<p className="muted">Đang tải…</p>}><DrillTab user={user} /></Suspense>;
}
