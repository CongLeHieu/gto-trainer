// The plan step being played; its own module, so the drills can end it without loading the plan.
import { moduleStore } from './moduleStore';

/**
 * The plan step (or leak drill) being played, shown above the drills (set by planRun.ts); null: none. `of` 0: a leak drill
 * outside the plan, without a count. `uid`: the player it belongs to. `back`: the plan was opened from the bar.
 */
export const planBar = moduleStore({ step: null as { title: string; done: number; of: number; uid: string } | null, back: false });
/** The player left the step's drill: the bar goes, and planRun.ts stops counting. */
export const leaveStep = () => { if (planBar.get().step) planBar.set({ step: null }); };
