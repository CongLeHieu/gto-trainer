// The spot-level inputs of the bounded own-average unit (B-60; QA B-58 P-2): only the drill run attaches them, so this
// stays in the lazy DrillRun chunk (not DrillTab, whose lib/drill.ts is shared with the panels). Pure module.
import type { DrillSpot } from './drill';
import type { MultiGame } from './pushfoldMulti';

/**
 * ICM payout every player left is already guaranteed (payoff units): the prize of the last place among the players left
 * (0 before the money). Satellite bubble: 0.
 */
export function icmFloor(g: Pick<MultiGame, 'mode' | 'payouts' | 'stacks' | 'field'>): number {
  if (g.mode !== 'icm' || !g.payouts) return 0;
  const left = g.stacks.length + (g.field?.reduce((a, f) => a + f.count, 0) ?? 0);
  const p = g.payouts[left - 1];
  return Number.isFinite(p) && p > 0 ? p : 0;
}

/** A report with the spot's unit inputs: the ICM floor and the satellite seat count (drill.ts ownAvg). */
export type WithUnits<R> = R & { floor: number; sat?: number };

/** A drill report with the spot's satellite seat count and ICM floor (the inputs of drill.ts ownAvg; DrillRun, tests). */
export function withSpotUnits<R extends object>(r: R, spot: Pick<DrillSpot, 'game' | 'sat'>): WithUnits<R> {
  return { ...r, floor: icmFloor(spot.game), ...(spot.sat === undefined ? {} : { sat: spot.sat }) };
}
