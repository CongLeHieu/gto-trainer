// The Trainer's views and the one shown (kept in localStorage); its own module, so the daily plan can open a drill.
import { browserStore } from '../lib/settingsStorage';
import { moduleStore } from './moduleStore';

export const VIEWS = [['pushfold', 'Push/fold ≤ 20bb'], ['preflop', 'Preflop 15–60bb'], ['run', 'Chơi cả giải'], ['plan', 'Kế hoạch luyện']] as const;
export type View = (typeof VIEWS)[number][0];
const VIEW_KEY = 'gto.trainerView';
const stored = browserStore.getItem(VIEW_KEY);
export const view = moduleStore({ v: (VIEWS.some(([x]) => x === stored) ? stored : 'pushfold') as View });
export const setView = (v: View) => { view.set({ v }); browserStore.setItem(VIEW_KEY, v); };

/** The daily plan step being played, shown above the drills (set by planRun.ts); null: none. */
export const planBar = moduleStore({ step: null as { title: string; done: number; of: number } | null });
