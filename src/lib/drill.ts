// Tournament drills (B-6 / T-1): one short-stack push/fold decision per hand, generated from the tournament settings
// and a drill config, scored by EV loss against the solved spot.
//
// Flow: generateSpot (settings + config + PRNG → a game and candidate nodes) → the worker solves the game on the Study
// path (same solver options, `drill` request; random-stack spots skip the cache) and returns the reports of the first
// handsPerSolve candidate nodes with a real decision (pickDrillNodes) → dealHand per report (hero cards, weighted
// toward non-trivial hands) → the user answers →
// scoreDecision (EV loss, grade) → sessionStats / historySummary.
//
// Grades (EV loss in bb; ICM: bb of the hero's own stack, i.e. the $EV loss divided by the hero's marginal chip value
// — QA B-6 P-1: the table's average chip value includes prize money already locked up and halved the real loss):
//   Best        the chosen action has the higher EV (or both are equal)
//   Correct     loss < EV_TIE_BB (0.05bb: the EV-neutral band, solver noise) — or the solver plays the chosen action
//               ≥ MIXED_FREQ of the time (mixed hand) and the loss is below the Inaccuracy limit
//   Inaccuracy  loss < 0.30bb
//   Mistake     loss < 1.00bb
//   Blunder     loss ≥ 1.00bb
// The limits are the same at every stage: in ICM the hero's chip value already prices the bubble (no extra halving).
//
// Session accuracy (0–100) is EV-weighted: 100 × (1 − Σ EV lost / Σ EV at stake), where the stake of a decision is
// |EV(play) − EV(fold)| (what the worst answer would lose). Trivial hands (big stake, answered right) count fully,
// coin-flip hands (tiny stake) barely count, so the score is not "% right".
// Pure module (no UI imports). Not loaded by the worker (pickDrillNodes is in study.ts, perf T-A F-1).
import { HAND_BY_LABEL, HAND_CLASSES, rangeWeight } from './hands';
import { isNum, isObject } from './num';
import { bountyPayoff, gameFromSettings, hasSeatStacks, MultiGame, PfMode, positionLabels, seatOrder } from './pushfoldMulti';
import { effectiveStack, EV_TIE_BB, plays, poolInBuyIns, StudyNode, StudyReport } from './study';
import {
  bountyMean, hasBounty, paidCount, Stage, storedPayout, TABLE_SIZES, TableSize, TournamentSettings, withEventType, withStage, withTableSize,
} from './tournament';
import { Dealt, dealWeighted, isNearBoundary } from './trainer';
import type { DrillLevel } from './drillLevel';
import type { RngInfo } from './drillRng';

const N = 169;

// ---------------------------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------------------------

/** Drill stages: each maps to the settings' stage preset (players left, average stack). */
export type DrillStage = 'early' | 'bubble' | 'itm' | 'finalTable';
export const DRILL_STAGES: DrillStage[] = ['early', 'bubble', 'itm', 'finalTable'];
export const DRILL_STAGE_LABELS: Record<DrillStage, string> = {
  early: 'Đầu giải (early)', bubble: 'Bubble', itm: 'ITM (vừa vào tiền)', finalTable: 'Bàn cuối (final table)',
};
export type DrillNodeType = 'open' | 'call';
export const NODE_LABELS: Record<DrillNodeType, string> = { open: 'Open shove (được fold tới)', call: 'Call vs shove' };
/** EV model: auto = chipEV early, ICM from the bubble on. */
export type DrillModel = 'auto' | 'chipEV' | 'icm';
/** Stacks: everyone the same random depth, or a random depth per seat. */
export type StackDist = 'equal' | 'random';

export interface DrillConfig {
  stage: DrillStage;
  tableSize: TableSize;
  /** Stack range in bb (each seat, or the common depth), MIN_BB..MAX_BB. */
  minBb: number;
  maxBb: number;
  stacks: StackDist;
  nodes: DrillNodeType[];
  /** PKO bounties (only with per-seat stacks: with equal stacks everyone covers everyone, QA B-3 P-2). */
  pko: boolean;
  model: DrillModel;
  /** Share of deals drawn from the non-trivial hands (0..1); the rest are uniformly random cards. */
  hardShare: number;
  /**
   * Where the table comes from (B-58): 'random' = drawn from this config; 'table' = "Bàn của tôi", the settings' own
   * table (per-seat stacks, bounties, hero seat, button; drillTable.ts), dealt as Tự chọn.
   */
  source: 'random' | 'table';
  /** Table mode: the button moves one seat per generated spot (stacks unchanged). */
  rotate: boolean;
}

export const MIN_BB = 2;
export const MAX_BB = 20;
export const DEFAULT_HARD_SHARE = 0.6;

/**
 * Drill stage of a settings stage (mid → early, near bubble → bubble, FT bubble → final table: one table left, not the
 * money bubble; QA B-6 P-7).
 */
export function drillStageOf(s: Stage): DrillStage {
  if (s === 'nearBubble' || s === 'bubble') return 'bubble';
  if (s === 'itm') return 'itm';
  if (s === 'finalTable' || s === 'ftBubble') return 'finalTable';
  return 'early';
}

/**
 * How the drill stage relates to the settings stage (UX-1 B-56): null = the same stage; 'nearest' = the settings stage
 * has no drill stage and the drill uses its mapping (drillStageOf); 'override' = the user picked another stage.
 */
export type DrillStageNote = 'nearest' | 'override' | null;
export function drillStageNote(settingsStage: Stage, drillStage: DrillStage): DrillStageNote {
  if (drillStage !== drillStageOf(settingsStage)) return 'override';
  return (settingsStage as string) === drillStage ? null : 'nearest';
}

/**
 * Default config from the tournament settings (table size, stage, bounty event; B-58: "Bàn của tôi" when the settings
 * hold per-seat stacks). PKO starts off in the early stage of a random table: there a starting bounty is worth tens of
 * bb next to a 5–15bb stack and nearly every hand shoves / calls (see EARLY_PKO_NOTE), which makes poor drills. With the
 * settings' real stacks that problem does not apply: table mode starts with PKO on for a bounty event at every stage.
 */
export function defaultDrillConfig(s: TournamentSettings): DrillConfig {
  const stage = drillStageOf(s.stage);
  const source = hasSeatStacks(s) ? 'table' : 'random';
  return {
    stage, tableSize: TABLE_SIZES.includes(s.tableSize) ? s.tableSize : 8, minBb: 5, maxBb: 15,
    stacks: 'random', nodes: ['open', 'call'], pko: defaultPko(s, source), model: 'auto', hardShare: DEFAULT_HARD_SHARE,
    source, rotate: false,
  };
}

/** Default PKO of a config source (defaultDrillConfig; also when the "Bàn" select switches source). */
export const defaultPko = (s: TournamentSettings, source: DrillConfig['source']): boolean =>
  hasBounty(s.eventType) && (source === 'table' || drillStageOf(s.stage) !== 'early');

export const EARLY_PKO_NOTE = 'Đầu giải PKO: một bounty khởi điểm đáng hàng chục bb so với stack 5–15bb, nên gần như mọi tay đều shove / call — ít quyết định khó.';

/**
 * A drill set-up problem (invalid config / settings, or no spot with a real decision): shown as is, not as a solver
 * error (QA B-6 T-2). `retry`: another attempt can succeed (random spots), so the UI offers "Thử lại".
 */
export class DrillSetupError extends Error {
  constructor(message: string, readonly retry = false) {
    super(message);
    this.name = 'DrillSetupError';
  }
}

/**
 * Vietnamese validation messages; empty = valid. With the tournament settings, also the errors of the game they give
 * (QA B-6 R-1: checked up front, so the start button is disabled instead of every solve failing).
 */
export function drillConfigErrors(c: DrillConfig, settings?: TournamentSettings): string[] {
  const err: string[] = [];
  if (!DRILL_STAGES.includes(c.stage)) err.push('Giai đoạn không hợp lệ');
  if (!TABLE_SIZES.includes(c.tableSize)) err.push('Số ghế không hợp lệ');
  const okBb = (x: number) => Number.isFinite(x) && x >= MIN_BB && x <= MAX_BB;
  if (!okBb(c.minBb) || !okBb(c.maxBb)) err.push(`Stack phải trong khoảng ${MIN_BB}–${MAX_BB}bb`);
  else if (c.minBb > c.maxBb) err.push('Stack nhỏ nhất phải ≤ stack lớn nhất');
  err.push(...tableConfigErrors(c));
  if (!err.length && settings) {
    const s = drillStageSettings(settings, c);
    const stacks = new Array<number>(drillSeats(s.playersLeft, c)).fill(c.minBb);
    const sg = gameFromSettings(drillSettings(settings, c, stacks), { mode: drillMode(c), stackSource: 'settings', uniformBb: c.minBb, pko: drillPko(c) });
    err.push(...sg.errors);
  }
  return err;
}

/**
 * The config errors that also apply to "Bàn của tôi" (B-58): node types and the hard-hand share. Its stage, table size
 * and stacks come from the settings (drillTable.ts tablePlan has those errors).
 */
export function tableConfigErrors(c: Pick<DrillConfig, 'nodes' | 'hardShare'>): string[] {
  const err: string[] = [];
  if (!c.nodes.length || !c.nodes.every((x) => x === 'open' || x === 'call')) err.push('Chọn ít nhất một loại tình huống');
  if (!(c.hardShare >= 0 && c.hardShare <= 1)) err.push('Tỉ lệ tay khó phải từ 0 đến 100%');
  return err;
}

/** EV model actually used. */
export const drillMode = (c: Pick<DrillConfig, 'model' | 'stage'>): PfMode => (c.model === 'auto' ? (c.stage === 'early' ? 'chipEV' : 'icm') : c.model);
/** PKO actually used: needs per-seat stacks. */
export const drillPko = (c: Pick<DrillConfig, 'pko' | 'stacks'>): boolean => c.pko && c.stacks === 'random';

// ---------------------------------------------------------------------------------------------
// Spot generation
// ---------------------------------------------------------------------------------------------

// bountyMean moved to tournament.ts (B-61: also the default per-seat bounty of gameFromSettings); re-exported.
export { bountyMean };

/** Log-normal spread of the drawn bounties (at mean ≥ 2; less below) and the cap (× the mean). */
export const BOUNTY_SIGMA = 0.6;
export const BOUNTY_CAP = 4;

/** A standard normal draw (Box–Muller). */
function normal(rand: () => number): number {
  return Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
}

/**
 * Per-seat bounties (0.25 steps, ≥ 1: a head bounty never shrinks): log-normal around `mean` (skewed: a few big
 * bounties), scaled by √(stack / table average) — big stacks have collected the KOs (QA B-6 P-3).
 */
export function drawBounties(stacks: readonly number[], mean: number, rand: () => number): number[] {
  if (!(mean > 1)) return stacks.map(() => 1);
  const sigma = BOUNTY_SIGMA * Math.min(1, Math.log(mean) / Math.LN2);
  const avg = stacks.reduce((x, y) => x + y, 0) / stacks.length;
  return stacks.map((st) => {
    const v = mean * Math.exp(sigma * normal(rand) - (sigma * sigma) / 2) * Math.sqrt(st / avg);
    return Math.min(roundTo(BOUNTY_CAP * mean, 0.25), Math.max(1, roundTo(v, 0.25)));
  });
}

export interface DrillSpot {
  /** Settings the spot was built from (stage preset, table size, per-seat stacks / bounties). */
  settings: TournamentSettings;
  game: MultiGame;
  stage: DrillStage;
  nodeType: DrillNodeType;
  /** Candidate nodes in random order; the worker takes the first ones with a real decision (pickDrillNodes). */
  candidates: StudyNode[];
  labels: string[];
  /** Prize pool in buy-ins (ICM units → buy-ins). */
  pool: number;
  /**
   * "Bàn của tôi" (B-58): the 1-based seat of each position (action order), the settings stage and average stack. A
   * table spot is recorded with them (record `spot.table`) and replayed on the same seats.
   */
  table?: TableInfo;
  /** Satellite scenario (B-60): the number of seats; feedback in "% ghế", bounded hero unit. */
  sat?: number;
}

/** The table of a "Bàn của tôi" spot / record (B-58). */
export interface TableInfo { stage: Stage; avg: number; seats: number[] }

const pick = <T>(a: readonly T[], rand: () => number): T => a[Math.min(a.length - 1, Math.floor(rand() * a.length))];
const roundTo = (x: number, step: number) => Math.round(x / step) * step;
/** Fisher–Yates in place (also drillTable.ts). */
export function shuffle<T>(a: T[], rand: () => number): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Stacks per seat in bb. Equal: one depth, a whole bb in [min, max] (few distinct games → worker cache hits). Random:
 * each seat uniform in [min, max], rounded to 0.5bb.
 */
export function drawStacks(c: Pick<DrillConfig, 'minBb' | 'maxBb' | 'stacks'> & { tableSize: number }, rand: () => number): number[] {
  if (c.stacks === 'equal') {
    const lo = Math.ceil(c.minBb), hi = Math.floor(c.maxBb);
    const v = hi >= lo ? lo + Math.floor(rand() * (hi - lo + 1)) : c.minBb;
    return new Array<number>(c.tableSize).fill(v);
  }
  return Array.from({ length: c.tableSize }, () => Math.min(c.maxBb, Math.max(c.minBb, roundTo(c.minBb + rand() * (c.maxBb - c.minBb), 0.5))));
}

/** Every node of a type for n seats: open = UTG..SB; call = every (opener, hero) with the opener first. */
export function nodesOf(n: number, type: DrillNodeType): StudyNode[] {
  if (type === 'open') return Array.from({ length: n - 1 }, (_, h) => ({ action: 'open', hero: h, opener: h }));
  const out: StudyNode[] = [];
  for (let hero = 1; hero < n; hero++) for (let k = 0; k < hero; k++) out.push({ action: 'call', hero, opener: k });
  return out;
}

/** Settings of the drill's stage before the stacks: table size, bounty event (PKO on), stage preset (players left). */
export function drillStageSettings(base: TournamentSettings, c: Pick<DrillConfig, 'tableSize' | 'stage' | 'pko' | 'stacks'>): TournamentSettings {
  let s = withTableSize(base, c.tableSize);
  if (drillPko(c) && !hasBounty(s.eventType)) s = withEventType(s, 'pko');
  return withStage(s, c.stage);
}

/**
 * Seats at the drill table: the table size, or fewer when fewer players are left (QA B-6 R-1: a Sit & Go bubble with
 * 4 left plays 4-handed; before, the game was rejected and every attempt failed).
 */
export const drillSeats = (playersLeft: number, c: Pick<DrillConfig, 'tableSize'>): number => Math.max(2, Math.min(c.tableSize, playersLeft));

/**
 * Players left for a spot. Bubble: from the stone bubble (paid + 1, the stage preset) up to ≈ 10% above the money, so
 * the drill also shows near-bubble pressure (QA B-6 P-5). Other stages: the preset. Satellite scenario (`sat`, B-60):
 * S seats → S + 1 half of the time, else uniform on S + 2 … S + max(2, round(0.3·S)), clamped to the field.
 */
export function drawPlayersLeft(s: TournamentSettings, stage: DrillStage, rand: () => number, sat = false): number {
  const lo = s.playersLeft;
  if (stage !== 'bubble') return lo;
  if (sat) {
    const S = paidCount(s);
    if (rand() < 0.5) return Math.min(s.fieldSize, S + 1);
    const hi = Math.min(s.fieldSize, S + Math.max(2, Math.round(0.3 * S)));
    return Math.min(hi, S + 2 + Math.floor(rand() * (hi - S - 1)));
  }
  const hi = Math.min(s.fieldSize, Math.max(lo, Math.round(1.1 * (lo - 1))));
  return lo + Math.floor(rand() * (hi - lo + 1));
}

// ---------------------------------------------------------------------------------------------
// Satellite scenario (B-60): random-stack bubble spots of a satellite event, built around the hero's situation
// ---------------------------------------------------------------------------------------------

/** The satellite scenario applies: satellite event, bubble drill stage, random per-seat stacks (a random table). */
export const satelliteScenario = (s: Pick<TournamentSettings, 'eventType'>, c: Pick<DrillConfig, 'stage' | 'stacks'>): boolean =>
  s.eventType === 'satellite' && c.stage === 'bubble' && c.stacks === 'random';

/** Deepest seat of a satellite table (bb). */
export const SAT_MAX_BB = 80;

/**
 * Field stacks around `avg`: log-normal (σ 0.6, mean-preserving), clamped to [lo, hi], rounded to 0.5bb (satellite
 * tables; B-59 reuses it).
 */
export function drawFieldStacks(n: number, avg: number, rand: () => number, lo = MIN_BB, hi = SAT_MAX_BB): number[] {
  const sigma = 0.6;
  return Array.from({ length: n }, () => Math.min(hi, Math.max(lo, roundTo(avg * Math.exp(sigma * normal(rand) - (sigma * sigma) / 2), 0.5))));
}

export type SatBucket = 'safe' | 'avg' | 'short';
/** Hero buckets: weight and stack range (× the stage average A; safe capped at SAT_MAX_BB, short at least MIN_BB). */
export const SAT_BUCKETS: Record<SatBucket, { w: number; lo: number; hi: number }> = {
  safe: { w: 0.35, lo: 1.3, hi: 3 }, avg: { w: 0.35, lo: 0.7, hi: 1.3 }, short: { w: 0.3, lo: 0.15, hi: 0.5 },
};
/** The stack range (bb) of a bucket at stage average A. */
export function satRange(b: SatBucket, A: number): [number, number] {
  const r = SAT_BUCKETS[b];
  return [Math.max(MIN_BB, r.lo * A), Math.min(SAT_MAX_BB, r.hi * A)];
}
const uniform = (lo: number, hi: number, rand: () => number) => lo + rand() * (hi - lo);

/** One satellite table: the hero's bucket, the stacks (action order) and the designated node. */
export interface SatDraw { bucket: SatBucket; stacks: number[]; node: StudyNode }

/** Tries per bucket before the short-bucket fallback. */
const SAT_TRIES = 50;

/**
 * A satellite table of n seats at stage average A (B-60 AC 2–3): the hero bucket (safe 35% / average 35% / short 30%),
 * the node type among `types`, the hero position (open: UTG..SB, safe: BTN / SB only; call: after the first), the other
 * seats from drawFieldStacks, and for a call a designated earlier shover (safe hero: 50% medium 0.5·A..20, 50% tiny
 * MIN_BB..0.3·A; else MIN_BB..20). A safe table has at least 2 seats ≤ 0.35·A; an open by a hero over 20bb has every seat
 * behind ≤ 20bb. A draw the node rule (pushFoldNodeOk) rejects is redrawn in the same bucket (≤ SAT_TRIES), then the
 * short bucket with an open hero at UTG–CO capped at OPEN_SHOVE_MAX_BB, which always passes.
 */
export function satelliteDraw(n: number, A: number, types: readonly DrillNodeType[], rand: () => number): SatDraw {
  const x = rand();
  const drawn: SatBucket = x < SAT_BUCKETS.safe.w ? 'safe' : x < SAT_BUCKETS.safe.w + SAT_BUCKETS.avg.w ? 'avg' : 'short';
  const type = pick(types, rand);
  for (let t = 0; t <= SAT_TRIES; t++) {
    const last = t === SAT_TRIES;
    const bucket: SatBucket = last ? 'short' : drawn;
    const safe = bucket === 'safe';
    let hs = roundTo(uniform(...satRange(bucket, A), rand), 0.5);
    let hero: number;
    if (type === 'open') hero = safe ? (n === 2 ? 0 : pick([n - 3, n - 2], rand)) : Math.floor(rand() * (n - 1));
    else hero = 1 + Math.floor(rand() * (n - 1));
    if (last && type === 'open' && hero < n - 3) hs = Math.min(hs, OPEN_SHOVE_MAX_BB);
    const others = drawFieldStacks(n - 1, A, rand);
    const stacks = [...others.slice(0, hero), hs, ...others.slice(hero)];
    let node: StudyNode = { action: 'open', hero, opener: hero };
    if (type === 'call') {
      const k = Math.floor(rand() * hero);
      const tiny = safe && rand() < 0.5;
      stacks[k] = roundTo(safe ? (tiny ? uniform(MIN_BB, 0.3 * A, rand) : uniform(Math.min(0.5 * A, PUSH_FOLD_MAX_BB), PUSH_FOLD_MAX_BB, rand)) : uniform(MIN_BB, PUSH_FOLD_MAX_BB, rand), 0.5);
      node = { action: 'call', hero, opener: k };
    }
    if (safe) {
      // At least 2 short stacks at the table (≤ 0.35·A): the other seats are made short until there are 2.
      const short = (v: number) => v <= 0.35 * A;
      const free = shuffle(stacks.map((_, i) => i).filter((i) => i !== hero && i !== node.opener), rand);
      let have = stacks.filter((v, i) => i !== hero && short(v)).length;
      for (const i of free) {
        if (have >= 2) break;
        // Rounded down to 0.5bb so it stays ≤ 0.35·A.
        if (!short(stacks[i])) { stacks[i] = Math.max(MIN_BB, Math.floor(uniform(MIN_BB, 0.35 * A, rand) * 2) / 2); have++; }
      }
    }
    if (type === 'open' && hs > PUSH_FOLD_MAX_BB) {
      for (let i = hero + 1; i < n; i++) if (stacks[i] > PUSH_FOLD_MAX_BB) stacks[i] = roundTo(uniform(MIN_BB, PUSH_FOLD_MAX_BB, rand), 0.5);
    }
    if (pushFoldNodeOk(stacks, node)) return { bucket, stacks, node };
  }
  throw new Error('satelliteDraw: unreachable'); // the last (short) try always passes
}

/** The satellite scenario's spot (generateSpot): satelliteDraw on the drill table, designated node first. */
function satelliteSpot(base: TournamentSettings, c: DrillConfig, stage: TournamentSettings, rand: () => number): DrillSpot {
  const left = drawPlayersLeft(stage, c.stage, rand, true);
  const n = drillSeats(left, c);
  const { stacks, node } = satelliteDraw(n, stage.avgStackBb, c.nodes, rand);
  // drillSettings takes the stacks by seat (button = seat 1).
  const bySeat = new Array<number>(n);
  seatOrder(n, 0).forEach((seat, p) => { bySeat[seat] = stacks[p]; });
  const settings = drillSettings(base, c, bySeat, undefined, left);
  const sg = gameFromSettings(settings, { mode: drillMode(c), stackSource: 'settings', uniformBb: stacks[0], pko: false });
  if (sg.errors.length) throw new DrillSetupError(sg.errors[0]);
  const same = (x: StudyNode) => x.action === node.action && x.opener === node.opener;
  const rest = c.nodes.flatMap((t) => nodesOf(n, t)).filter((x) => x.hero === node.hero && !same(x) && pushFoldNodeOk(stacks, x));
  return {
    settings, game: sg.game, stage: c.stage, nodeType: node.action, candidates: [node, ...shuffle(rest, rand)],
    labels: positionLabels(n), pool: poolInBuyIns(settings), sat: paidCount(settings),
  };
}

/**
 * Settings of a drill spot: stage settings (drillStageSettings), players left (default: the stage preset), then the
 * drawn stacks / bounties (button = seat 1). When the table is the whole field (final table), the average stack is the
 * table's, so the chips in play — and a bounty's chip value in chipEV — are the table's stacks (QA B-6 P-6).
 */
export function drillSettings(base: TournamentSettings, c: DrillConfig, stacks: number[], bounties?: number[], playersLeft?: number): TournamentSettings {
  const s = drillStageSettings(base, c);
  const left = playersLeft ?? s.playersLeft;
  const out: TournamentSettings = { ...s, playersLeft: left, stacks, buttonSeat: 1, heroSeat: 1 };
  if (left <= stacks.length) out.avgStackBb = stacks.reduce((x, y) => x + y, 0) / stacks.length;
  if (bounties && hasBounty(out.eventType)) out.bounties = bounties;
  else delete out.bounties;
  return out;
}

/**
 * Open shoves deeper than this (effective bb) are not drilled from UTG..CO: there the standard line is min-raise /
 * fold, not a shove, so pure push/fold teaches a non-standard play (QA B-6 P-9). BTN / SB keep every depth.
 */
export const OPEN_SHOVE_MAX_BB = 12;

/** An open node worth drilling at these stacks (action order): BTN / SB, or an effective stack ≤ OPEN_SHOVE_MAX_BB. */
export function openShoveOk(stacks: number[], hero: number): boolean {
  return hero >= stacks.length - 3 || effectiveStack(stacks, { action: 'open', hero, opener: hero }) <= OPEN_SHOVE_MAX_BB;
}

/**
 * Deepest shover (bb) a push/fold node is drilled for (B-58). Equal to MAX_BB today, but separate: B-59 may change
 * MAX_BB, not this.
 */
export const PUSH_FOLD_MAX_BB = 20;

/**
 * Why a node is not a push/fold node to drill (B-58), or null when it is. Stacks in action order.
 *  - call: 'deep' when the shover is deeper than PUSH_FOLD_MAX_BB (the effective stack is then ≤ 20 too; the hero may
 *    be deeper, e.g. a safe 45bb stack facing a 12bb shove);
 *  - open: 'heroDeep' when the effective stack is > 20bb, or the hero is > 20bb at UTG–CO (BTN / SB may be deeper: the
 *    shove risks only the effective stack against one or two short blinds); 'openDepth' at UTG–CO with an effective
 *    stack > OPEN_SHOVE_MAX_BB.
 * With every stack ≤ 20bb it gives openShoveOk's answer, so the random drill is unchanged.
 */
export type PushFoldSkip = 'deep' | 'heroDeep' | 'openDepth';
export function pushFoldSkip(stacks: readonly number[], node: StudyNode): PushFoldSkip | null {
  if (node.action === 'call') return stacks[node.opener] <= PUSH_FOLD_MAX_BB ? null : 'deep';
  const eff = effectiveStack(stacks as number[], node);
  const early = node.hero < stacks.length - 3; // UTG–CO (HU: the SB is never early)
  if (eff > PUSH_FOLD_MAX_BB || (early && stacks[node.hero] > PUSH_FOLD_MAX_BB)) return 'heroDeep';
  return early && eff > OPEN_SHOVE_MAX_BB ? 'openDepth' : null;
}

/** A node worth drilling as push/fold at these stacks (pushFoldSkip gives no reason). Replaces openShoveOk's call sites. */
export const pushFoldNodeOk = (stacks: readonly number[], node: StudyNode): boolean => pushFoldSkip(stacks, node) === null;

/**
 * A drill spot from the settings and the config (throws a DrillSetupError for an invalid config / game). The node
 * type is drawn among the enabled ones; candidates are every node of that type in random order (those pushFoldNodeOk
 * allows).
 */
export function generateSpot(base: TournamentSettings, c: DrillConfig, rand: () => number = Math.random): DrillSpot {
  const errs = drillConfigErrors(c);
  if (errs.length) throw new DrillSetupError(errs[0]);
  const stage = drillStageSettings(base, c);
  if (satelliteScenario(stage, c)) return satelliteSpot(base, c, stage, rand);
  const left = drawPlayersLeft(stage, c.stage, rand);
  const stacks = drawStacks({ ...c, tableSize: drillSeats(left, c) }, rand);
  const pko = drillPko(c);
  const bounties = pko ? drawBounties(stacks, bountyMean(stage.fieldSize, left, stage.bounty?.progressive ?? 0), rand) : undefined;
  const settings = drillSettings(base, c, stacks, bounties, left);
  const mode = drillMode(c);
  const sg = gameFromSettings(settings, { mode, stackSource: 'settings', uniformBb: stacks[0], pko });
  if (sg.errors.length) throw new DrillSetupError(sg.errors[0]);
  const g = sg.game;
  const n = g.stacks.length;
  const nodeType = pick(c.nodes, rand);
  const nodes = nodesOf(n, nodeType).filter((x) => pushFoldNodeOk(g.stacks, x));
  return {
    settings, game: g, stage: c.stage, nodeType, candidates: shuffle(nodes, rand),
    labels: positionLabels(n), pool: poolInBuyIns(settings),
  };
}

/** Hands dealt from one solved spot (different nodes): ICM solves take seconds, so they are amortised (perf B-6 F-1). */
export const handsPerSolve = (mode: PfMode): number => (mode === 'icm' ? 3 : 1);

// pickDrillNodes lives in study.ts (the worker's `drill` request only loads study.ts; perf T-A F-1) and is re-exported here.
export { pickDrillNodes } from './study';

// ---------------------------------------------------------------------------------------------
// Dealing
// ---------------------------------------------------------------------------------------------

/**
 * The chip values a report gives (ICM: the table's average and the hero's own); absent → bb as given. With the node,
 * stacks and fold EVs (and `sat`: a satellite scenario spot), the bounded own-average unit applies (B-60, ownAvg).
 */
type ChipUnits = Partial<Pick<StudyReport, 'chipValue' | 'heroChipValue' | 'mode' | 'evFold' | 'stacks' | 'node'>> & { sat?: number };

/**
 * Payoff units per bb of the hero's own stack: ICM his marginal chip value (QA B-6 P-1; the table's average chip value
 * when it is absent — study.ts heroChipValue gives NaN for invalid input and rounding noise), chipEV the table's (1).
 */
export function heroUnit(r: Pick<StudyReport, 'chipValue'> & ChipUnits): number {
  const hc = r.heroChipValue ?? NaN;
  return r.mode === 'icm' && Number.isFinite(hc) && hc > 0 ? hc : r.chipValue;
}

/** Below this marginal / own-average chip value ratio an ICM stack is near-locked and uses the own-average unit (B-60). */
export const BOUNDED_RATIO = 0.3;

/**
 * The hero's own average chip value for class h (B-60): EV(fold)[h] ÷ his stack, used as the unit instead of the
 * marginal chip value in satellite scenario spots (`sat`) and in ICM spots where heroChipValue ÷ ownAvg <
 * BOUNDED_RATIO (or the marginal value is absent: rounding noise of a locked stack). Chips beyond a seat are worth
 * about 0, so the marginal unit turned a 1.8 table-bb loss into 30+ "bb"; this one keeps a loss ≤ the hero's stack
 * (EV(call) ≥ 0). null when it does not apply.
 */
export function ownAvg(r: Pick<StudyReport, 'chipValue'> & ChipUnits, h: number): number | null {
  if (r.mode !== 'icm' || !r.evFold || !r.stacks || !r.node) return null;
  const own = r.evFold[h] / r.stacks[r.node.hero];
  if (!(Number.isFinite(own) && own > 0)) return null;
  const hc = r.heroChipValue ?? NaN;
  return r.sat !== undefined || !(Number.isFinite(hc) && hc > 0) || hc / own < BOUNDED_RATIO ? own : null;
}

/** The unit of class h: ownAvg when it applies, else heroUnit. */
export const heroUnitAt = (r: Pick<StudyReport, 'chipValue'> & ChipUnits, h: number): number => ownAvg(r, h) ?? heroUnit(r);

/** Factor from diffBb (bb at the table's average chip value) to bb of the hero's own stack for class h. */
const heroScale = (r: ChipUnits, h: number): number => (r.chipValue === undefined ? 1 : r.chipValue / heroUnitAt({ ...r, chipValue: r.chipValue }, h));

/** EV(play) − EV(fold) of class h in bb of the hero's own stack (diffBb is at the table's average chip value). */
export function heroDiffBb(r: Pick<StudyReport, 'diffBb'> & ChipUnits, h: number): number {
  return r.diffBb[h] * heroScale(r, h);
}

/** |EV(play) − EV(fold)| up to this (bb of the hero's stack) = a non-trivial hand. */
export const HARD_BB = 0.5;
/** Boundary hands (a grid neighbour takes the other action) count as hard only up to this |difference| (QA B-6 P-4). */
export const HARD_EDGE_BB = 1;

/**
 * Non-trivial classes: near the EV-neutral line (|diff| ≤ HARD_BB), or on the boundary of the shown strategy (a grid
 * neighbour takes the other action) and within HARD_EDGE_BB of indifference — a boundary hand 3bb from the line (QQ
 * next to a folded cell) is not a hard decision (QA B-6 P-4). Differences in bb of the hero's stack (heroDiffBb).
 */
export function hardClasses(r: Pick<StudyReport, 'diffBb' | 'shown'> & ChipUnits): number[] {
  // Shown action per class as 0 / 1 (ties: their solver majority), for the grid-neighbour test.
  const shown = r.shown.map((f) => (plays(f) ? 1 : 0));
  const out: number[] = [];
  for (let h = 0; h < N; h++) {
    const d = Math.abs(heroDiffBb(r, h));
    if (d <= HARD_BB || ((!Number.isFinite(d) || d <= HARD_EDGE_BB) && isNearBoundary(shown, h))) out.push(h);
  }
  return out;
}

/**
 * Premium dealing (B-60, also "Bàn của tôi"): at an ICM node where the hero plays at most PREMIUM_MAX_PLAY of the hands
 * (combo-weighted, rangeSummary.pct / 100), a hand is dealt from PREMIUM with probability PREMIUM_SHARE — "fold AA on
 * the bubble" is the decision such a node trains; random cards would almost always be a trivial fold. Only WHICH hands
 * are dealt changes, never the grading.
 */
export const PREMIUM: readonly number[] = ['AA', 'KK', 'QQ', 'JJ', 'TT', 'AKs', 'AKo', 'AQs'].map((l) => HAND_BY_LABEL.get(l)!.index);
export const PREMIUM_SHARE = 0.5;
export const PREMIUM_MAX_PLAY = 0.05;
/** Combo-weighted play frequency of the node. */
export const playShare = (r: Pick<StudyReport, 'freq'>): number => rangeWeight(r.freq);
/** The node deals premium hands (ICM, plays ≤ PREMIUM_MAX_PLAY). */
export const premiumNode = (r: Partial<Pick<StudyReport, 'freq' | 'mode'>>): boolean => r.mode === 'icm' && !!r.freq && playShare(r as Pick<StudyReport, 'freq'>) <= PREMIUM_MAX_PLAY;

/**
 * `deal()` or, at a premium node, with probability PREMIUM_SHARE a premium hand (hard, prem). No PRNG draw at other
 * nodes, so their dealing is unchanged.
 */
export function dealPremium(r: Partial<Pick<StudyReport, 'freq' | 'mode'>>, deal: () => DealtHand, rand: () => number = Math.random): DealtHand {
  if (premiumNode(r) && rand() < PREMIUM_SHARE) return { ...dealWeighted(PREMIUM, 1, rand), hard: true, prem: true };
  return deal();
}

/** Hero cards and their class; `hard`: drawn from the non-trivial classes. */
export type DealtHand = Dealt;

/**
 * Hero cards: with probability `share` a class from hardClasses (weighted by combos) and one of its combos, else two
 * uniformly random cards.
 */
export function dealHand(r: Pick<StudyReport, 'diffBb' | 'shown'> & ChipUnits, share: number, rand: () => number = Math.random): DealtHand {
  return dealWeighted(hardClasses(r), share, rand);
}

// ---------------------------------------------------------------------------------------------
// Scoring
// ---------------------------------------------------------------------------------------------

export type DrillAction = 'play' | 'fold';
export type DrillGrade = 'best' | 'correct' | 'inaccuracy' | 'mistake' | 'blunder';
export const GRADES: DrillGrade[] = ['best', 'correct', 'inaccuracy', 'mistake', 'blunder'];
/** Best or Correct: the "good" answers of the Best/Correct % (QA B-6 P-8). */
export const isGood = (g: DrillGrade): boolean => g === 'best' || g === 'correct';
export const GRADE_LABELS: Record<DrillGrade, string> = {
  best: 'Best', correct: 'Correct', inaccuracy: 'Inaccuracy', mistake: 'Mistake', blunder: 'Blunder',
};
/** Upper EV-loss limits (bb of the hero's stack) of Correct, Inaccuracy and Mistake; Blunder above. Same at every stage (P-1). */
export const GRADE_LIMITS = { correct: EV_TIE_BB, inaccuracy: 0.3, mistake: 1 } as const;
/** A mixed hand: the solver plays the chosen action at least this often. */
export const MIXED_FREQ = 0.25;

export interface DrillScore {
  action: DrillAction;
  best: DrillAction;
  /** EV of each action (payoff units: chipEV final stack in bb; ICM share of the prize pool). */
  evPlay: number;
  evFold: number;
  /** Frequency of the chosen action in the solver's strategy. */
  freqChosen: number;
  /** EV loss in bb (ICM: bb of the hero's stack, heroUnit) and the EV at stake |EV(play) − EV(fold)|. */
  lossBb: number;
  stakeBb: number;
  /** ICM: EV loss as share of the prize pool (0..1; × 100 = % pool, × pool = buy-ins); null in chipEV. */
  lossShare: number | null;
  grade: DrillGrade;
}

/** Grade of an EV loss (bb), `freqChosen` = how often the solver takes the chosen action. */
export function gradeOf(lossBb: number, freqChosen: number): DrillGrade {
  const lim = GRADE_LIMITS;
  if (!(lossBb > 1e-9)) return 'best';
  if (lossBb < lim.correct || (freqChosen >= MIXED_FREQ && lossBb < lim.inaccuracy)) return 'correct';
  if (lossBb < lim.inaccuracy) return 'inaccuracy';
  if (lossBb < lim.mistake) return 'mistake';
  return 'blunder';
}

/** Scores an answer for class `cls` at the report's node (the limits are the same at every stage, QA B-6 P-1). */
export function scoreDecision(
  r: Pick<StudyReport, 'evAction' | 'evFold' | 'freq' | 'chipValue' | 'mode'> & ChipUnits, cls: number, action: DrillAction,
): DrillScore {
  const evPlay = r.evAction[cls], evFold = r.evFold[cls];
  if (!Number.isFinite(evPlay) || !Number.isFinite(evFold)) throw new Error('Tình huống không có EV cho tay này');
  const best: DrillAction = evPlay >= evFold ? 'play' : 'fold';
  const loss = Math.max(0, best === action ? 0 : Math.abs(evPlay - evFold));
  // Bounded own-average unit (B-60): the loss and the stake are capped at the hero's stack.
  const own = ownAvg(r, cls);
  const cap = own === null ? Infinity : r.stacks![r.node!.hero];
  const unit = own ?? heroUnit(r);
  const lossBb = Math.min(cap, loss / unit);
  const stakeBb = Math.min(cap, Math.abs(evPlay - evFold) / unit);
  const freqChosen = action === 'play' ? r.freq[cls] : 1 - r.freq[cls];
  return {
    action, best, evPlay, evFold, freqChosen, lossBb, stakeBb, lossShare: r.mode === 'icm' ? loss : null, grade: gradeOf(lossBb, freqChosen),
  };
}

// ---------------------------------------------------------------------------------------------
// Records, session and history aggregates
// ---------------------------------------------------------------------------------------------

/** Compact spot summary stored with each decision (jsonb). Positions in action order. */
export interface DrillSpotSummary {
  n: number;
  stacks: number[];
  hero: number;
  opener: number;
  mode: PfMode;
  ante: MultiGame['ante'];
  bounties?: number[];
  playersLeft: number;
  fieldSize: number;
  /** The hand was dealt from the non-trivial classes (dealHand); for the hard-hand accuracy (QA B-6 P-8). */
  hard?: boolean;
  /**
   * Difficulty level the hand was dealt at (T-2; levels 3–4 since T-B), null = Tự chọn (the user's own config). Absent
   * in records older than T-2 (shown as "Không rõ"). Not set on replays.
   */
  level?: DrillLevel | null;
  /** A "Drill lại" replay of an earlier mistake (T-4): excluded from the adaptive level window. */
  replay?: true;
  /**
   * Fingerprint of the tournament structure the spot was played with (tourneyPrint: event type, paid places, payouts
   * and bounty structure; QA T-A P-4). A replay rebuilds the spot on the current settings and warns when it differs.
   * Absent in records older than the T-A fix.
   */
  tourney?: string;
  /** RNG mode (T-5): the roll, threshold, whether the hand was mixed and whether the answer followed (drillRng.ts). */
  rng?: RngInfo;
  /** Timebank ran out (T-3): the recorded action is the worse-EV one. */
  timeout?: true;
  /** Timebank of the hand in seconds (speed mode / Cấp 4); absent without one. */
  tb?: number;
  /** Decision time in whole ms (T-3: every answer since T-B; paused while the page is hidden / settings are open). */
  ms?: number;
  /** "Bàn của tôi" (B-58): the settings stage, average stack and the seat of each position; the record's level is null. */
  table?: TableInfo;
  /** The hand was premium-dealt (B-60: an ICM node that plays ≤ 5%, PREMIUM_SHARE of the deals from PREMIUM). */
  prem?: true;
  /** Satellite scenario (B-60): the number of seats ("% ghế"). */
  sat?: number;
}

/** Options of drillRecord: `hard` = dealt from the non-trivial classes; the others as in DrillSpotSummary. */
export interface DrillRecordOptions {
  hard?: boolean;
  prem?: boolean;
  level?: DrillLevel | null;
  replay?: boolean;
  rng?: RngInfo;
  timeout?: boolean;
  tb?: number;
  ms?: number;
}

/** One saved decision (the drill_decisions row without id / user). ev_loss_icm: share of the prize pool (0..1). */
export interface DrillRecord {
  session_id: string;
  stage: DrillStage;
  node: DrillNodeType;
  hand: string;
  action: 'shove' | 'call' | 'fold';
  grade: DrillGrade;
  ev_loss_bb: number;
  stake_bb: number;
  ev_loss_icm: number | null;
  spot: DrillSpotSummary;
  created_at: string;
}

/** Action word of a node: shove (open) / call. */
export const playWord = (node: DrillNodeType): 'shove' | 'call' => (node === 'open' ? 'shove' : 'call');
/** Name of an action at a node whose play word is `word` (playWord): `word` or 'fold'. */
export const actName = (a: DrillAction, word: string): string => (a === 'play' ? word : 'fold');

const round6 = (x: number) => Math.round(x * 1e6) / 1e6;

/** The record of a scored decision (options: DrillRecordOptions; absent keys are not stored). */
export function drillRecord(
  spot: Pick<DrillSpot, 'settings' | 'game' | 'stage' | 'table' | 'sat'>, node: StudyNode, cls: number, s: DrillScore, sessionId: string, at = new Date(),
  { hard, prem, level, replay, rng, timeout, tb, ms }: DrillRecordOptions = {},
): DrillRecord {
  const g = spot.game;
  return {
    session_id: sessionId, stage: spot.stage, node: node.action, hand: HAND_CLASSES[cls].label,
    action: s.action === 'fold' ? 'fold' : playWord(node.action), grade: s.grade,
    // Capped as the DB check / readRecord (safety net: heroChipValue already drops rounding-noise chip values). A
    // near-locked ICM stack (tiny hero chip value) could exceed it, and the row would then be rejected (signed in) or
    // dropped from the local history.
    ev_loss_bb: round6(Math.min(RECORD_MAX_BB, s.lossBb)), stake_bb: round6(Math.min(RECORD_MAX_BB, s.stakeBb)), ev_loss_icm: s.lossShare === null ? null : s.lossShare,
    spot: {
      n: g.stacks.length, stacks: g.stacks.slice(), hero: node.hero, opener: node.opener, mode: g.mode, ante: { ...g.ante },
      ...(g.bounty ? { bounties: g.bounty.units.slice() } : {}), playersLeft: spot.settings.playersLeft, fieldSize: spot.settings.fieldSize,
      ...(hard === undefined ? {} : { hard }),
      ...(level === undefined ? {} : { level }),
      ...(replay ? { replay: true as const } : {}),
      tourney: tourneyPrint(spot.settings),
      ...(rng ? { rng } : {}),
      ...(timeout ? { timeout: true as const } : {}),
      ...(tb === undefined ? {} : { tb }),
      ...(ms === undefined ? {} : { ms }),
      ...(spot.table ? { table: { stage: spot.table.stage, avg: spot.table.avg, seats: spot.table.seats.slice() } } : {}),
      ...(prem ? { prem: true as const } : {}),
      ...(spot.sat === undefined ? {} : { sat: spot.sat }),
    },
    created_at: at.toISOString(),
  };
}

/**
 * Short fingerprint of what a replay takes from the current settings (QA T-A P-4): event type, number of paid places,
 * a 32-bit FNV-1a hash of the payout table (to 1e-6) and the bounty share / progressive part. Example "pko|150|9c1e02af|0.5/0.5"
 * (≤ ~40 bytes in the spot jsonb, well within its 4000-byte check).
 */
export function tourneyPrint(s: TournamentSettings): string {
  let print = prints.get(s);
  if (print === undefined) prints.set(s, print = computePrint(s));
  return print;
}

/** tourneyPrint per settings object (settings are immutable: every change makes a new object). */
const prints = new WeakMap<TournamentSettings, string>();

function computePrint(s: TournamentSettings): string {
  let h = 0x811c9dc5;
  for (const p of s.payouts ?? []) {
    // Canonicalised like the stored custom tables (storedPayout), so a table reloaded from storage hashes like the
    // in-memory one it was saved from.
    let x = Math.round(storedPayout(p) * 1e6);
    for (let i = 0; i < 4; i++) {
      h = Math.imul(h ^ (x & 0xff), 0x01000193) >>> 0;
      x = Math.floor(x / 256);
    }
  }
  const b = s.bounty ? `${s.bounty.share}/${s.bounty.progressive}` : '-';
  return `${s.eventType}|${paidCount(s)}|${h.toString(16).padStart(8, '0')}|${b}`;
}

/**
 * The fields the aggregates read (`spot.hard` / `rng` / `timeout` / `tb` / `ms` when known: session, local history and
 * the report, not the DB history list).
 */
export type DrillStatRow = Pick<DrillRecord, 'grade' | 'ev_loss_bb' | 'stake_bb' | 'ev_loss_icm'> & {
  spot?: { hard?: unknown; rng?: unknown; timeout?: unknown; tb?: unknown; ms?: unknown };
};

export interface DrillStats {
  n: number;
  counts: Record<DrillGrade, number>;
  /** Σ EV lost and Σ EV at stake (bb; ICM decisions bb-equivalent). */
  lossBb: number;
  stakeBb: number;
  /** EV-weighted accuracy 0–100 (100 with nothing at stake). */
  accuracy: number;
  /** bb lost per 100 decisions. */
  bbPer100: number;
  /** ICM decisions: their count and Σ EV lost as share of the prize pool. */
  icmN: number;
  lossShare: number;
  /** % of decisions graded Best or Correct (0 with none) — shown next to the EV-weighted accuracy (QA B-6 P-8). */
  goodPct: number;
  /** Decisions known to be hard-dealt hands, how many of them were Best / Correct, and that as % (0 with none). */
  hardN: number;
  hardGood: number;
  hardGoodPct: number;
  /** RNG mode (T-5): mixed hands and how many followed the roll ("Đúng tần suất x/y tay hỗn hợp"). */
  mixedN: number;
  mixedFollowed: number;
  /**
   * Speed mode (T-3): decisions with a timebank (`tb`), timeouts and their EV lost (bb; QA T-B P-5: the loss of the
   * worse action recorded for a hand never played); count and sum (ms) of the decision times over every decision with
   * one and over the timed ones only (QA T-B R-4: replays and untimed answers are not under time pressure). Means are
   * computed for display (DrillStatsLine modesText).
   */
  timedN: number;
  timeouts: number;
  timeoutLossBb: number;
  msN: number;
  msSum: number;
  timedMsN: number;
  timedMsSum: number;
}

/** Aggregates of a list of decisions (session or history group). */
export function drillStats(rows: readonly DrillStatRow[]): DrillStats {
  const counts = Object.fromEntries(GRADES.map((g) => [g, 0])) as Record<DrillGrade, number>;
  let lossBb = 0, stakeBb = 0, icmN = 0, lossShare = 0, hardN = 0, hardGood = 0, mixedN = 0, mixedFollowed = 0, timedN = 0, timeouts = 0, msN = 0, msSum = 0;
  let timeoutLossBb = 0, timedMsN = 0, timedMsSum = 0;
  for (const r of rows) {
    if (r.grade in counts) counts[r.grade]++;
    const sp = r.spot;
    if (sp) {
      if (sp.hard === true) { hardN++; if (isGood(r.grade)) hardGood++; }
      const x = sp.rng;
      if (isObject(x) && x.mixed === true) { mixedN++; if (x.followed === true) mixedFollowed++; }
      if (sp.timeout === true) { timeouts++; timeoutLossBb += r.ev_loss_bb; }
      const timed = isNum(sp.tb);
      if (timed) timedN++;
      if (isNum(sp.ms) && sp.ms >= 0) {
        msN++; msSum += sp.ms;
        if (timed) { timedMsN++; timedMsSum += sp.ms; }
      }
    }
    lossBb += r.ev_loss_bb;
    stakeBb += r.stake_bb;
    if (r.ev_loss_icm !== null && Number.isFinite(r.ev_loss_icm)) { icmN++; lossShare += r.ev_loss_icm; }
  }
  const n = rows.length;
  const accuracy = stakeBb > 0 ? Math.max(0, Math.min(100, 100 * (1 - lossBb / stakeBb))) : 100;
  const goodPct = n ? (100 * (counts.best + counts.correct)) / n : 0;
  return {
    n, counts, lossBb, stakeBb, accuracy, bbPer100: n ? (lossBb / n) * 100 : 0, icmN, lossShare, goodPct, hardN, hardGood,
    hardGoodPct: hardN ? (100 * hardGood) / hardN : 0, mixedN, mixedFollowed, timedN, timeouts, timeoutLossBb, msN, msSum, timedMsN, timedMsSum,
  };
}

/** `xs` grouped by key, groups in order of their first element, elements in order within a group. */
export function groupBy<T>(xs: readonly T[], key: (x: T) => string): Map<string, T[]> {
  const by = new Map<string, T[]>();
  for (const x of xs) {
    const k = key(x);
    const g = by.get(k);
    if (g) g.push(x); else by.set(k, [x]);
  }
  return by;
}

/** The stats of the rows of each group in `groups` (in that order) with at least one row; `key`: a row's group key. */
export function keyedStats<R extends DrillStatRow, G extends { key: string }>(
  rows: readonly R[], groups: readonly G[], key: (r: R) => string,
): (G & { stats: DrillStats })[] {
  const by = groupBy(rows, key);
  return groups.filter((g) => by.has(g.key)).map((g) => ({ ...g, stats: drillStats(by.get(g.key)!) }));
}

export interface HistoryGroup<K extends string = string> { key: K; stats: DrillStats }
export interface SessionGroup { id: string; start: string; stats: DrillStats }
export interface DrillHistory {
  sessions: SessionGroup[];
  byStage: HistoryGroup<DrillStage>[];
  byNode: HistoryGroup<DrillNodeType>[];
}

type HistoryRow = DrillStatRow & Pick<DrillRecord, 'session_id' | 'stage' | 'node' | 'created_at'>;

/** History summary: the last `maxSessions` sessions (newest first), accuracy by stage and by node type. */
export function historySummary(rows: readonly HistoryRow[], maxSessions = 5): DrillHistory {
  // created_at: ISO timestamps, so the string order is the time order.
  const sessions = [...groupBy(rows, (r) => r.session_id)]
    .map(([id, g]) => {
      let start = g[0].created_at, last = start;
      for (const r of g) {
        if (r.created_at < start) start = r.created_at;
        if (r.created_at > last) last = r.created_at;
      }
      return { id, start, last, rows: g };
    })
    .sort((a, b) => b.last.localeCompare(a.last))
    .slice(0, maxSessions)
    .map((g) => ({ id: g.id, start: g.start, stats: drillStats(g.rows) }));
  const keys = <K extends string>(ks: readonly K[]) => ks.map((key) => ({ key }));
  return {
    sessions, byStage: keyedStats(rows, keys(DRILL_STAGES), (r) => r.stage), byNode: keyedStats(rows, keys(['open', 'call'] as const), (r) => r.node),
  };
}

/**
 * Signed-in history: rows loaded from the DB merged with rows saved meanwhile (QA B-6 R-4: a decision saved while the
 * history was loading must not be dropped by the load). Same DB id = one row; newest first.
 */
export function mergeHistoryRows<T extends { id?: number; created_at: string }>(loaded: readonly T[], added: readonly T[]): T[] {
  const ids = new Set(loaded.map((r) => r.id).filter((id) => id !== undefined));
  return [...added.filter((r) => r.id === undefined || !ids.has(r.id)), ...loaded].sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0));
}

/**
 * Largest EV loss / stake (bb) a record may hold (tampered local storage showed "1e+308"). Mirrored in supabase/schema.sql
 * (drill_decisions_ev_check): change both together.
 */
export const RECORD_MAX_BB = 1000;

/** A stored record (local history, untrusted JSON) or null when malformed or out of range. */
export function readRecord(x: unknown): DrillRecord | null {
  if (!isObject(x)) return null;
  const ok = typeof x.session_id === 'string' && DRILL_STAGES.includes(x.stage as DrillStage) && (x.node === 'open' || x.node === 'call')
    && typeof x.hand === 'string' && ['shove', 'call', 'fold'].includes(x.action as string) && GRADES.includes(x.grade as DrillGrade)
    && isNum(x.ev_loss_bb) && x.ev_loss_bb >= 0 && x.ev_loss_bb <= RECORD_MAX_BB && isNum(x.stake_bb) && x.stake_bb >= 0 && x.stake_bb <= RECORD_MAX_BB
    && (x.ev_loss_icm === null || (isNum(x.ev_loss_icm) && x.ev_loss_icm >= 0 && x.ev_loss_icm <= 1)) && typeof x.created_at === 'string' && isObject(x.spot);
  return ok ? (x as unknown as DrillRecord) : null;
}

/** Local history (signed out): at most this many decisions are kept (newest). */
export const LOCAL_HISTORY_MAX = 500;

/** Parses the local history JSON (malformed entries dropped). */
export function parseLocalHistory(raw: string | null): DrillRecord[] {
  if (!raw) return [];
  try {
    const a: unknown = JSON.parse(raw);
    return Array.isArray(a) ? a.map(readRecord).filter((r): r is DrillRecord => r !== null) : [];
  } catch {
    return [];
  }
}

/** Local history with one more decision, capped to the newest LOCAL_HISTORY_MAX. */
export const appendLocalHistory = (list: DrillRecord[], r: DrillRecord): DrillRecord[] => [...list, r].slice(-LOCAL_HISTORY_MAX);

// ---------------------------------------------------------------------------------------------
// Explanation ("why")
// ---------------------------------------------------------------------------------------------

/**
 * Value of busting a player with a 1× bounty in bb of the hero's stack, as the solver counts it (bountyPayoff / heroUnit;
 * QA B-6 P-2: in ICM the settings' chip-based bountyBb overstated it 1.5–1.8×). null without bounties.
 */
export function drillBountyBb(g: Pick<MultiGame, 'bounty'>, r: Pick<StudyReport, 'chipValue'> & ChipUnits): number | null {
  if (!g.bounty) return null;
  const bb = bountyPayoff(g, 1) / heroUnit(r);
  return Number.isFinite(bb) ? bb : null;
}

/** ICM spots: the model's limit (QA B-6 P-5), shown with the feedback. */
export const ICM_STATIC_NOTE = 'ICM tĩnh, không tính việc bị blind ăn dần (không FGS): với stack rất ngắn, lời giải chặt hơn thực tế.';
