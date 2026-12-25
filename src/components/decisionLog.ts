// Every drill decision answered in this page load, in order (T-8): the daily plan counts its steps from it without
// waiting for the account, and hears of the cards a "Drill lại" run had to skip. Tiny and shared by both drill engines.
import type { DrillRecord } from '../lib/drill';
import type { PfdDecision } from '../lib/drillPreflopHistory';
import { moduleStore } from './moduleStore';

/** `uid`: who answered ('' signed out). */
export type Logged = { uid: string } & ({ src: 'pushfold'; rec: DrillRecord } | { src: 'preflop'; rec: PfdDecision });

export const decisionLog = moduleStore({ rows: [] as Logged[], skipped: [] as string[] });
export const logDecision = (x: Logged) => decisionLog.set({ rows: [...decisionLog.get().rows, x] });
/** A replayed card with no decision left on the current settings. */
export const logSkipped = (card: string | undefined) => { if (card) decisionLog.set({ skipped: [...decisionLog.get().skipped, card] }); };
