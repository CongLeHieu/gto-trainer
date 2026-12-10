// "Bàn của tôi" (B-58): drill spots dealt from the tournament settings' own table — the per-seat stacks and bounties,
// the hero seat and the button, the settings' stage, players left, average stack and payouts. Pure module, shared by
// the lazy DrillTable panel (plan preview) and the lazy DrillRun engine (spot generation); not in the DrillTab chunk.
//
// The table is static: stacks never change between hands; with `rotate` only the button moves one seat per spot. Seats
// deeper than PUSH_FOLD_MAX_BB stay in the solve (their push/fold strategy shapes the reach and the callers behind) but
// are never drilled as the shover (drill.ts pushFoldSkip). Table hands are dealt and recorded as Tự chọn (level null).
import {
  DrillConfig, DrillSetupError, DrillSpot, drillStageOf, PushFoldSkip, pushFoldSkip, shuffle,
} from './drill';
import { gameFromSettings, hasSeatStacks, MAX_STACK_BB, MultiGame, PfMode, positionLabels } from './pushfoldMulti';
import { poolInBuyIns, StudyNode } from './study';
import { hasBounty, TournamentSettings } from './tournament';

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
  /** Vietnamese; non-empty = no spot can be dealt. */
  errors: string[];
}

export const NO_SEAT_STACKS = 'Bàn của tôi cần stack từng ghế trong Thiết lập giải';
export const NO_NODE = 'Bàn này không có tình huống push/fold (người shove ≤ 20bb) cho ghế của bạn';

/** EV model of the table: config chipEV / ICM; auto = chipEV at the early / mid stage, ICM from near-bubble on. */
export const tableMode = (c: Pick<DrillConfig, 'model'>, s: Pick<TournamentSettings, 'stage'>): PfMode =>
  c.model !== 'auto' ? c.model : s.stage === 'early' || s.stage === 'mid' ? 'chipEV' : 'icm';

/** The table's PKO: the config's checkbox on a bounty event. */
export const tablePko = (c: Pick<DrillConfig, 'pko'>, s: Pick<TournamentSettings, 'eventType'>): boolean => c.pko && hasBounty(s.eventType);

/** The settings of turn `turn`: with `rotate`, the button `turn` seats after the settings' one. */
export function turnSettings(s: TournamentSettings, rotate: boolean, turn: number): TournamentSettings {
  const n = s.stacks?.length ?? 0;
  if (!rotate || !turn || n < 2 || !Number.isInteger(s.buttonSeat)) return s;
  return { ...s, buttonSeat: ((((s.buttonSeat - 1 + turn) % n) + n) % n) + 1 };
}

/** The drill plan of the settings' table at turn `turn` (pure). */
export function tablePlan(settings: TournamentSettings, config: Pick<DrillConfig, 'model' | 'pko' | 'nodes' | 'rotate'>, turn = 0): TablePlan {
  const s = turnSettings(settings, config.rotate, turn);
  const empty: TablePlan = { settings: s, game: null, seats: [], hero: -1, nodes: [], skipped: [], errors: [] };
  if (!hasSeatStacks(s)) return { ...empty, errors: [NO_SEAT_STACKS] };
  const deep = s.stacks!.findIndex((x) => x > MAX_STACK_BB);
  if (deep >= 0) return { ...empty, errors: [`Stack trên ${MAX_STACK_BB}bb (ghế ${deep + 1}): push/fold không mô hình hoá được`] };
  const sg = gameFromSettings(s, { mode: tableMode(config, s), stackSource: 'settings', uniformBb: s.stacks![0], pko: tablePko(config, s) });
  const g = sg.game;
  const hero = sg.seats.indexOf(s.heroSeat);
  const plan: TablePlan = { ...empty, game: g, seats: sg.seats, hero };
  if (sg.errors.length) return { ...plan, errors: sg.errors };
  if (hero < 0) return { ...plan, errors: [`Ghế của bạn (ghế ${s.heroSeat}) không có ở bàn`] };
  const n = g.stacks.length;
  const consider = (node: StudyNode, shover: number) => {
    const why = pushFoldSkip(g.stacks, node);
    if (why) plan.skipped.push({ seat: sg.seats[shover], pos: shover, stack: g.stacks[shover], reason: why });
    else plan.nodes.push(node);
  };
  if (config.nodes.includes('open') && hero < n - 1) consider({ action: 'open', hero, opener: hero }, hero);
  if (config.nodes.includes('call')) for (let k = 0; k < hero; k++) consider({ action: 'call', hero, opener: k }, k);
  // The rotate hint only when rotation helps: another button position has a node (QA B-58 T-3).
  if (!plan.nodes.length) plan.errors.push(!config.rotate && rotationNodeCount(settings, config) > 0 ? `${NO_NODE} — thử bật Xoay button` : NO_NODE);
  return plan;
}

/**
 * A table spot at turn `turn` (throws DrillSetupError(plan error, no retry)). Both enabled node types are mixed: the
 * candidates are the plan's nodes in random order (the worker takes the first ones with a real decision).
 */
export function generateTableSpot(settings: TournamentSettings, config: DrillConfig, turn: number, rand: () => number = Math.random): DrillSpot {
  const plan = tablePlan(settings, config, turn);
  if (plan.errors.length || !plan.game) throw new DrillSetupError(plan.errors[0] ?? NO_SEAT_STACKS, false);
  const s = plan.settings;
  const candidates = shuffle(plan.nodes.slice(), rand);
  return {
    settings: s, game: plan.game, stage: drillStageOf(s.stage), nodeType: candidates[0].action, candidates,
    labels: positionLabels(plan.game.stacks.length), pool: poolInBuyIns(s),
    table: { seats: plan.seats, stage: s.stage, avg: s.avgStackBb },
  };
}

/**
 * The next table spot from turn `turn` on (QA B-58 R-1): with `rotate`, turns whose plan has no node (e.g. the hero at
 * UTG with nothing to call) are skipped, at most one full rotation; `turn` is the turn dealt. Throws like
 * generateTableSpot when the fixed table, or every turn of the rotation, has no node (or the table is invalid).
 */
export function nextTableSpot(settings: TournamentSettings, config: DrillConfig, turn: number, rand: () => number = Math.random): { spot: DrillSpot; turn: number } {
  const last = turn + (config.rotate ? (settings.stacks ?? []).length - 1 : 0);
  let t = turn;
  while (t < last && !tablePlan(settings, config, t).nodes.length) t++;
  return { spot: generateTableSpot(settings, config, t, rand), turn: t };
}

/** Drillable nodes over a full rotation (every button position). */
export function rotationNodeCount(settings: TournamentSettings, config: Pick<DrillConfig, 'model' | 'pko' | 'nodes'>): number {
  let k = 0;
  for (let t = 0; t < (settings.stacks ?? []).length; t++) k += tablePlan(settings, { ...config, rotate: true }, t).nodes.length;
  return k;
}
