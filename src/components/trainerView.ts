// The Trainer's views and the one shown (kept in localStorage); its own module, so the daily plan can open a drill.
import { browserStore } from '../lib/settingsStorage';
import { moduleStore } from './moduleStore';

export const VIEWS = [['pushfold', 'Push/fold ≤ 20bb'], ['preflop', 'Preflop 15–60bb'], ['run', 'Chơi cả giải'], ['bot', 'Đấu bot'], ['mini', 'Giải tay đôi'], ['plan', 'Kế hoạch luyện']] as const;
export type View = (typeof VIEWS)[number][0];
const VIEW_KEY = 'gto.trainerView';
const stored = browserStore.getItem(VIEW_KEY);
export const view = moduleStore({ v: (VIEWS.some(([x]) => x === stored) ? stored : 'pushfold') as View });
export const setView = (v: View) => { view.set({ v }); browserStore.setItem(VIEW_KEY, v); };

/**
 * The plan step (or leak drill) being played, shown above the drills (set by planRun.ts); null: none. `of` 0: a leak drill
 * outside the plan, without a count. `uid`: the player it belongs to. `back`: the plan was opened from the bar.
 */
export const planBar = moduleStore({ step: null as { title: string; done: number; of: number; uid: string } | null, back: false });
/** The player left the step's drill: the bar goes, and planRun.ts stops counting. */
export const leaveStep = () => { if (planBar.get().step) planBar.set({ step: null }); };
