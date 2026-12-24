// Level policy at run time (B-59 / B-32): the config of each spot a level generates and the filter of solved spots
// after a level change. Only the drill run uses them, so they stay in the lazy DrillRun chunk (not DrillTab, which has
// the policy table and the config checks: drillLevel.ts). Pure module.
import { DrillConfig, DrillNodeType, DrillSpot, isFtBubble, pick } from './drill';
import { DrillLevel, LEVEL_POLICY, levelStages, stageConfig } from './drillLevel';
import type { StudyNode } from './study';
import type { TournamentSettings } from './tournament';

/**
 * The config of one spot at a level (B-59): a stage drawn uniformly among levelStages, field stacks, ICM, PKO when the
 * event has a bounty, the level's hero stack range, node types, hard share, `ftBubble` / `heroSeats`. With no valid
 * stage, the policy's first one (its errors are what levelConfigErrors reports).
 */
export function levelSpotConfig(c: DrillConfig, level: DrillLevel, settings: TournamentSettings, rand: () => number = Math.random): DrillConfig {
  const stages = levelStages(c, level, settings);
  return stageConfig(c, level, settings, stages.length ? pick(stages, rand) : LEVEL_POLICY[level].stages[0]);
}

/** Hands of each node type a run's solves gave (B-87). */
export type NodeCounts = Record<DrillNodeType, number>;
/** Share of the spots drawn from the node type with fewer hands so far. */
export const LAGGING_SHARE = 0.75;

/**
 * The node type of the next spot (B-87). A call spot gives more hands per solve than an open spot (more extra
 * candidates), so 50/50 spots dealt about 60% calls. With both types on: the type behind in `given` with probability
 * LAGGING_SHARE, 50/50 when level, so the hands tend to 50/50 while one type yields less than 3× the other (not 1: a
 * type that gives no hands would stall the run). One type on: that type.
 */
export function balancedNodes(nodes: readonly DrillNodeType[], given: Readonly<NodeCounts>, rand: () => number = Math.random): DrillNodeType[] {
  if (nodes.length < 2) return [...nodes];
  const d = given.call - given.open;
  return [rand() < (d > 0 ? LAGGING_SHARE : d < 0 ? 1 - LAGGING_SHARE : 0.5) ? 'open' : 'call'];
}

/**
 * A solved spot still fits the level (B-32: after a level change, queued and pre-solved spots of the old level are
 * dropped). Kept: Tự chọn, replays and table spots; else the stage is one of the level's (a satellite-scenario spot:
 * the bubble, Cấp 2–4; the final-table bubble — more players left than seats, spotStageLabel — and the final table are
 * different policy stages, QA DRILL-1 T-2), the node type is the level's (Cấp 1: open) and at Cấp 1 the hero is the BTN
 * or the SB.
 */
export function policyAllows(
  level: DrillLevel | null,
  s: { spot: Pick<DrillSpot, 'stage' | 'table' | 'sat'> & { settings: Pick<TournamentSettings, 'playersLeft'> }; r: { node: StudyNode; stacks: readonly number[] }; replay?: unknown },
): boolean {
  if (level === null || s.replay || s.spot.table) return true;
  const p = LEVEL_POLICY[level];
  const ftBubble = isFtBubble(s.spot.stage, s.spot.settings.playersLeft, s.r.stacks.length);
  const stageOk = p.stages.some((x) => x.stage === s.spot.stage && !!x.ftBubble === ftBubble)
    || (s.spot.sat !== undefined && level >= 2 && s.spot.stage === 'bubble');
  if (!stageOk) return false;
  if (p.nodes === 'open' && s.r.node.action !== 'open') return false;
  return p.heroSeats !== 'btnSb' || s.r.node.hero >= s.r.stacks.length - 3;
}
