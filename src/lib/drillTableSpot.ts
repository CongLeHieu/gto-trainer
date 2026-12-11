// "Bàn của tôi" (B-58): the drill run's table spots, from the plan (drillTable.ts). DrillRun imports this module lazily
// (only for a table-mode run, perf B-58 F-3), so a random-table session never loads it or the plan chunk. Pure.
import { DrillConfig, DrillSetupError, DrillSpot, drillStageOf, shuffle } from './drill';
import { tablePlan, turnNodeCount } from './drillTable';
import { positionLabels } from './pushfoldMulti';
import { poolInBuyIns } from './study';
import type { TournamentSettings } from './tournament';

/**
 * A table spot at turn `turn` (throws DrillSetupError(plan error, no retry)). Both enabled node types are mixed: the
 * candidates are the plan's nodes in random order (the worker takes the first ones with a real decision).
 */
export function generateTableSpot(settings: TournamentSettings, config: DrillConfig, turn: number, rand: () => number = Math.random): DrillSpot {
  const plan = tablePlan(settings, config, turn);
  // Every plan without a game has an error.
  if (plan.errors.length) throw new DrillSetupError(plan.errors[0]);
  const { settings: s, game } = plan;
  const candidates = shuffle(plan.nodes.slice(), rand);
  return {
    settings: s, game: game!, stage: drillStageOf(s.stage), nodeType: candidates[0].action, candidates,
    labels: positionLabels(game!.stacks.length), pool: poolInBuyIns(s),
    table: { seats: plan.seats, stage: s.stage, avg: s.avgStackBb },
  };
}

/**
 * The next table spot from turn `turn` on (QA B-58 R-1): with `rotate`, turns without a node (e.g. the hero at UTG with
 * nothing to call) are skipped, at most one full rotation, counted from the stacks (one game built, the dealt turn's);
 * `turn` is the turn dealt. Throws like generateTableSpot when the fixed table, or every turn of the rotation, has no
 * node (or the table is invalid: its errors do not depend on the turn).
 */
export function nextTableSpot(settings: TournamentSettings, config: DrillConfig, turn: number, rand: () => number = Math.random): { spot: DrillSpot; turn: number } {
  const last = turn + (config.rotate ? (settings.stacks ?? []).length - 1 : 0);
  let t = turn;
  while (t < last && !turnNodeCount(settings, config.nodes, t)) t++;
  return { spot: generateTableSpot(settings, config, t, rand), turn: t };
}
