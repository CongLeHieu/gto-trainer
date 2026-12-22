// Level policy at run time (B-59 / B-32): the config of each spot a level generates and the filter of solved spots
// after a level change. Only the drill run uses them, so they stay in the lazy DrillRun chunk (not DrillTab, which has
// the policy table and the config checks: drillLevel.ts). Pure module.
import { DrillConfig, DrillSpot, isFtBubble, pick } from './drill';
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
