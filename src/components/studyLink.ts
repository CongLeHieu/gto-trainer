// "Xem trong Study" (B-45b): a drill asks for a preflop spot in Study. App switches the tab, StudyTab the view and
// PreflopStudy (lazy) the spot: each reads the request when it loads and again on every new one. Kept free of poker
// code: this module is in the first-load bundle.
import { moduleStore } from './moduleStore';
import type { PreflopChoice } from '../lib/preflopStudy';

/** `cls`: the hand class to select. */
export interface StudySpot { choice: PreflopChoice; model: 'chipEV' | 'icm'; cls: number }
const link = moduleStore({ spot: null as StudySpot | null });

export const openInStudy = (spot: StudySpot) => link.set({ spot: { ...spot } });

/** Runs `f` with the requested spot: now, when there is one, and on each new request. Returns the unsubscribe. */
export function onStudySpot(f: (s: StudySpot) => void): () => void {
  const run = () => { const { spot } = link.get(); if (spot) f(spot); };
  run();
  return link.subscribe(run);
}
