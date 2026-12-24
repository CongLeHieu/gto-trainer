// "Bàn của tôi" (B-58): drill spots dealt from the tournament settings' own table — the per-seat stacks and bounties,
// the hero seat and the button, the settings' stage, players left, average stack and payouts. This module is the plan,
// shared by the lazy DrillTable panel (plan preview; DrillTab's summary: drillTableInfo.ts) and the lazy DrillRun engine
// (its spots: drillTableSpot.ts); not in the DrillTab chunk. Pure.
//
// The table is static: stacks never change between hands; with `rotate` only the button moves one seat per spot. Seats
// deeper than PUSH_FOLD_MAX_BB stay in the solve (their push/fold strategy shapes the reach and the callers behind) but
// are never drilled as the shover (drill.ts pushFoldSkip). Table hands are dealt and recorded as Tự chọn (level null).
import { DrillConfig, DrillNodeType, drillMode, drillStageOf, PushFoldSkip, pushFoldSkip } from './drill';
import { gameFromSettings, hasSeatStacks, MAX_STACK_BB, MultiGame, settingsSeatOrder } from './pushfoldMulti';
import type { StudyNode } from './study';
import { hasBounty, seatedNote, TournamentSettings } from './tournament';

/** A shover the plan does not drill (one per excluded shove): seat (1-based), position, stack, why (pushFoldSkip). */
export interface SkippedSeat { seat: number; pos: number; stack: number; reason: PushFoldSkip }

export interface TablePlan {
  /** The settings of this turn (rotation moves the button; everything else as the user's settings). */
  settings: TournamentSettings;
  /** The solver game; null when the settings have no per-seat stacks. */
  game: MultiGame | null;
  /** 1-based seat of each position, action order. */
  seats: number[];
  /** The hero's position (action order); -1 when unknown. */
  hero: number;
  /** Drillable nodes in action order: the hero's open node, then a call node per earlier shover. */
  nodes: StudyNode[];
  skipped: SkippedSeat[];
  /** Drillable nodes over a full rotation (every button position); 0 when the table is invalid. */
  rotation: number;
  /** The table is valid, but the hero has no push/fold node at this button position. */
  noNode: boolean;
  /** Vietnamese; non-empty = no spot can be dealt. */
  errors: string[];
}

export type PlanConfig = Pick<DrillConfig, 'model' | 'pko' | 'nodes' | 'rotate' | 'villain'>;

export const NO_SEAT_STACKS = 'Bàn của tôi cần stack từng ghế trong Thiết lập giải';
export const NO_NODE = 'Bàn này không có tình huống push/fold (người shove ≤ 20bb) cho ghế của bạn';

/** The table's PKO: the config's checkbox on a bounty event. */
export const tablePko = (c: Pick<DrillConfig, 'pko'>, s: Pick<TournamentSettings, 'eventType'>): boolean => c.pko && hasBounty(s.eventType);

/** The settings of turn `turn`: with `rotate`, the button `turn` seats after the settings' one. */
export function turnSettings(s: TournamentSettings, rotate: boolean, turn: number): TournamentSettings {
  const n = s.stacks?.length ?? 0;
  if (!rotate || !turn || n < 2 || !Number.isInteger(s.buttonSeat)) return s;
  return { ...s, buttonSeat: ((((s.buttonSeat - 1 + turn) % n) + n) % n) + 1 };
}

/** The hero's nodes of the enabled types at a table of n seats: his open node, then a call node per earlier shover. */
function nodesAt(n: number, hero: number, types: readonly DrillNodeType[]): StudyNode[] {
  const out: StudyNode[] = [];
  if (types.includes('open') && hero < n - 1) out.push({ action: 'open', hero, opener: hero });
  if (types.includes('call')) for (let k = 0; k < hero; k++) out.push({ action: 'call', hero, opener: k });
  return out;
}

/**
 * Drillable nodes (pushFoldSkip) at rotation turn `t` of a table with seat stacks, from the stacks alone
 * (gameFromSettings' seat order; no game built); 0 when the hero is not seated.
 */
export function turnNodeCount(settings: TournamentSettings, types: readonly DrillNodeType[], t: number): number {
  const s = turnSettings(settings, true, t);
  const order = settingsSeatOrder(s, s.stacks!.length);
  const stacks = order.map((i) => s.stacks![i]);
  const hero = order.indexOf(s.heroSeat - 1);
  return hero < 0 ? 0 : nodesAt(stacks.length, hero, types).filter((x) => !pushFoldSkip(stacks, x)).length;
}

/** The drill plan of the settings' table at turn `turn` (pure). */
export function tablePlan(settings: TournamentSettings, config: PlanConfig, turn = 0): TablePlan {
  const s = turnSettings(settings, config.rotate, turn);
  const empty: TablePlan = { settings: s, game: null, seats: [], hero: -1, nodes: [], skipped: [], rotation: 0, noNode: false, errors: [] };
  // A satellite where everyone left has a seat: every action has the same $EV (B-23).
  const seated = seatedNote(s);
  if (seated) return { ...empty, errors: [seated] };
  if (!hasSeatStacks(s)) return { ...empty, errors: [NO_SEAT_STACKS] };
  const deep = s.stacks!.findIndex((x) => x > MAX_STACK_BB);
  if (deep >= 0) return { ...empty, errors: [`Stack trên ${MAX_STACK_BB}bb (ghế ${deep + 1}): push/fold không mô hình hoá được`] };
  // EV model: auto = chipEV at the early stage, ICM from the mid stage on (B-59: drillStageOf('mid') is 'mid').
  const mode = drillMode({ model: config.model, stage: drillStageOf(s.stage) });
  const sg = gameFromSettings(s, { mode, stackSource: 'settings', uniformBb: s.stacks![0], pko: tablePko(config, s) });
  const g = sg.game;
  const hero = sg.seats.indexOf(s.heroSeat);
  const plan: TablePlan = { ...empty, game: g, seats: sg.seats, hero };
  if (sg.errors.length) return { ...plan, errors: sg.errors };
  if (hero < 0) return { ...plan, errors: [`Ghế của bạn (ghế ${s.heroSeat}) không có ở bàn`] };
  for (const node of nodesAt(g.stacks.length, hero, config.nodes)) {
    if (config.villain !== undefined && node.action === 'call' && node.opener !== config.villain) continue;
    let why = pushFoldSkip(g.stacks, node);
    // A shover picked in the spot builder (T-9, QA P-2): a deep BTN / SB is fine when the seats behind are short, since only
    // the effective stack is at risk (SB 40bb into a 10bb BB solves like SB 10bb).
    if (why === 'deep' && config.villain !== undefined && node.opener >= g.stacks.length - 3
      && !pushFoldSkip(g.stacks, { action: 'open', hero: node.opener, opener: node.opener })) why = null;
    if (why) plan.skipped.push({ seat: sg.seats[node.opener], pos: node.opener, stack: g.stacks[node.opener], reason: why });
    else plan.nodes.push(node);
  }
  // Every button position of the user's settings (the game's validity does not depend on the button).
  for (let t = 0; t < settings.stacks!.length; t++) plan.rotation += turnNodeCount(settings, config.nodes, t);
  // The rotate hint only when rotation helps: another button position has a node (QA B-58 T-3).
  plan.noNode = !plan.nodes.length;
  if (plan.noNode) plan.errors.push(!config.rotate && plan.rotation > 0 ? `${NO_NODE} — thử bật Xoay button` : NO_NODE);
  return plan;
}

/**
 * The errors that stop a run. With rotation, the current button having no node is not one while another turn has one
 * (QA B-58 R-2: the run starts at the first turn with a node, nextTableSpot).
 */
export const planErrors = (p: TablePlan, rotate: boolean): string[] => (p.noNode && rotate && p.rotation > 0 ? [] : p.errors);

/** Drillable nodes over a full rotation (every button position). */
export const rotationNodeCount = (settings: TournamentSettings, config: Pick<DrillConfig, 'model' | 'pko' | 'nodes'>): number =>
  tablePlan(settings, { ...config, rotate: true }).rotation;
