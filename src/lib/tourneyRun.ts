// Tournament run mode (T-7, docs/TRAINER.md §7): the hero plays a whole short-stack tournament from a chosen stage to
// the end, one push/fold hand after another, with rising blinds, changing stacks, players busting at the hero's table
// and elsewhere, table balancing down to the final table, and the result in prize money ($EV).
//
// Model (pure, seeded, serialisable; the UI keeps the state in localStorage):
//  - Chips are counted in bb of the run's first level (1 = the starting big blind); the big blind grows by BLIND_STEP
//    every handsPerLevel hands (by the settings' speed). Stacks in bb at a hand = chips / big blind.
//  - The hero's table: tableSize seats; the other players left form the field (a count and their chips). Players busted
//    at the table take the lowest places left (the smaller starting stack finishes lower); the field loses players at
//    BUST_RATE per other table and hand (Poisson), faster as the average stack shrinks. Before every hand the table is
//    balanced to the seat count of evenly split tables (balancedSeats): extra players move to the field, missing ones
//    come from it with a stack drawn around the field's average (the last field player takes the field's exact chips,
//    so the chips are conserved).
//  - Every hand is a game of the multiway push/fold solver (pushfoldMulti.ts, one caller at most). All cards are dealt
//    for real; each villain acts by his solver frequency (a uniform draw per seat), the hero decides at his node (open
//    shove / call vs a shove); the board is dealt and the hand evaluated (evaluator.ts). Chip accounting = the solver's
//    own (chips.ts: posts, steal, showdown, tie).
//  - Hero nodes outside the push/fold model (pushFoldSkip: a shover deeper than 20bb, a deep open from UTG–CO), nodes
//    not reached at equilibrium (rare), forced calls and — with autoFold — clear folds are played by the solver's
//    strategy and not scored.
//  - EV model: 'auto' = chipEV while more than ICM_FROM × the paid places are left, ICM from there on; 'icm' / 'chipEV'.
//    Decisions are scored as in the push/fold drill (drill.ts scoreDecision); ICM decisions also give the $EV lost in
//    buy-ins (share of the prize pool × pool).
//  - Approximations (shown in the UI): push/fold only (deeper stacks also just shove or fold), villains play the
//    solver's equilibrium, one caller at most, no bounties (PKO / KO events are played as freezeouts of the non-bounty
//    pool), the field is a count + chips (ICM: the realistic field shape of icm.ts at its average), busts elsewhere at a
//    fixed rate model.
import { evaluate } from './evaluator';
import { classOf, HAND_CLASSES } from './hands';
import { clamp } from './num';
import { posts, showdownStacks, stealStacks, tieStacks, type ChipGame } from './chips';
import { gameFromSettings, MAX_STACK_BB, MultiGame, PfMode, positionLabels } from './pushfoldMulti';
import { poolInBuyIns, StudyNode } from './study';
import { allSeated, paidCount, Speed, Stage, TABLE_SIZES, TableSize, TournamentSettings, withStage, withTableSize } from './tournament';
import { fmtBb } from './format';
import { actName, DrillScore, heroDiffBb, normal, playWord, PUSH_FOLD_MAX_BB, pushFoldSkip, scoreDecision } from './drill';
import { RANKS, SUIT_SYMBOLS } from './cards';
import { icmFloor } from './drillUnits';
import type { StudyReport } from './study';

// ---------------------------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------------------------

export type RunStart = 'mid' | 'nearBubble' | 'bubble' | 'ftBubble' | 'finalTable';
export const RUN_STARTS: [RunStart, string][] = [
  ['mid', 'Giữa giải (còn ~½ field, stack ngắn)'], ['nearBubble', 'Gần bubble'], ['bubble', 'Bubble'], ['ftBubble', 'Bubble bàn cuối'], ['finalTable', 'Bàn cuối'],
];
export type RunModel = 'auto' | 'chipEV' | 'icm';
export const RUN_MODELS: [RunModel, string][] = [
  ['auto', 'Tự động: chipEV xa vùng tiền, ICM gần tiền'], ['icm', 'Luôn ICM (chậm hơn khi còn nhiều người)'], ['chipEV', 'Luôn chipEV (nhanh)'],
];
/** Average stack at the start (bb): the run is a push/fold run, so the field starts short. */
export const RUN_AVG_BB = [10, 15, 20] as const;

export interface RunConfig {
  start: RunStart;
  /** Average stack of the players left at the start, in bb (RUN_AVG_BB). */
  avgBb: number;
  model: RunModel;
  /** Clear folds (the solver never plays the hand and folding is ≥ AUTO_FOLD_BB better) are folded without asking. */
  autoFold: boolean;
  /** Blind speed: hands per level (HANDS_PER_LEVEL). */
  speed: Speed;
}

export const defaultRunConfig = (s: Pick<TournamentSettings, 'speed'>): RunConfig => ({ start: 'nearBubble', avgBb: 15, model: 'auto', autoFold: true, speed: s.speed });

export function runConfigErrors(c: RunConfig, s?: TournamentSettings): string[] {
  const err: string[] = [];
  if (!RUN_STARTS.some(([x]) => x === c.start)) err.push('Điểm bắt đầu không hợp lệ');
  if (!(RUN_AVG_BB as readonly number[]).includes(c.avgBb)) err.push('Stack trung bình không hợp lệ');
  if (!RUN_MODELS.some(([x]) => x === c.model)) err.push('Mô hình EV không hợp lệ');
  if (!(c.speed in HANDS_PER_LEVEL)) err.push('Tốc độ blind không hợp lệ');
  if (s) {
    const st = startSettings(s, c);
    if (st.playersLeft < 2) err.push('Giải cần ít nhất 2 người');
    if (allSeated(st)) err.push('Satellite: mọi người còn lại đều đã có vé ở điểm bắt đầu này — chọn điểm sớm hơn');
  }
  return err;
}

/** Hands per blind level by speed, and the blind increase per level. */
export const HANDS_PER_LEVEL: Record<Speed, number> = { regular: 20, turbo: 12, hyper: 6 };
export const SPEED_TEXT: Record<Speed, string> = { regular: 'Regular (20 ván/mức)', turbo: 'Turbo (12 ván/mức)', hyper: 'Hyper (6 ván/mức)' };
export const BLIND_STEP = 1.25;
/**
 * At a level change the big blind also rises enough that the average stack is at most the run's start average (QA T-7
 * P-2: busts concentrate chips, and without this the average drifted from 15 to 36–40bb, outside push/fold).
 */
export const nextBigBlind = (bb: number, avgChips: number, targetBb: number): number => Math.max(bb * BLIND_STEP, avgChips / targetBb);
/** The run log keeps the last LOG_MAX lines (QA T-7 perf F-4: the state is stored after every hand). */
export const LOG_MAX = 200;
/** Auto model: ICM once at most this × the paid places are left. */
export const ICM_FROM = 1.5;
/**
 * Bust chance per other table and hand at an average stack of A bb: BUST_K / A, clamped to [BUST_MIN, BUST_MAX]. Calibrated
 * on the hero's own table playing the same solver game (QA T-7 P-1: ≈ 0.40 busts per hand at 10bb, 0.28 at 15bb,
 * 0.12–0.28 at 20bb over 11 simulated runs); at most one bust per table and hand, as the one-caller model allows.
 */
export const BUST_K = 4.2;
export const BUST_MIN = 0.05;
export const BUST_MAX = 0.45;
/** Auto-fold: the solver folds the hand (frequency below 0.5%) and EV(fold) − EV(play) ≥ this (bb of the hero's stack). */
export const AUTO_FOLD_BB = 1;
/** Hands per run at most (a safety stop; a run normally ends far earlier). */
export const MAX_HANDS = 3000;

// ---------------------------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------------------------

export interface Seat { id: number; chips: number }

export interface RunDecision {
  no: number;
  level: number;
  pos: string;
  stackBb: number;
  /** "Open shove" / "Gặp shove của CO (9.5bb)". */
  title: string;
  hand: string;
  action: string;
  best: string;
  grade: DrillScore['grade'];
  ev_loss_bb: number;
  stake_bb: number;
  /** ICM: share of the prize pool lost (else null), and the same in buy-ins. */
  ev_loss_icm: number | null;
  lossBuyIns: number | null;
  mode: PfMode;
}

export interface RunLogLine { no: number; text: string; hero?: boolean }

export interface RunFinish { place: number; prize: number; won: boolean; seat?: boolean }

export interface RunState {
  v: 1;
  config: RunConfig;
  /** The tournament settings the run was started with (payouts, field size, ante, table size, event type). */
  settings: TournamentSettings;
  rng: number;
  /** Hands played (the next hand is no + 1), level (0-based), big blind in chips. */
  no: number;
  level: number;
  bb: number;
  /** Table seats (tableSize entries; null = empty); the hero is id 0. Button seat index. */
  seats: (Seat | null)[];
  button: number;
  nextId: number;
  /** Players left in the field (not at the hero's table) and their chips. */
  fieldCount: number;
  fieldChips: number;
  /** Total chips in play (constant). */
  total: number;
  pool: number;
  decisions: RunDecision[];
  log: RunLogLine[];
  /** Hands the hero did not decide (auto-folds, walks, folded out, played by the model). */
  auto: number;
  /** Hero's stack in bb at every level start (the run chart). */
  trail: number[];
  finish: RunFinish | null;
}

/** Mulberry32 step on the state's rng word (the same generator as cards.ts rng). */
export function nextRand(st: { rng: number }): number {
  st.rng = (st.rng + 0x6d2b79f5) >>> 0;
  let t = st.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const randOf = (st: { rng: number }) => () => nextRand(st);

/** Log-normal draw around `avg` (σ 0.6, mean-preserving), clamped to [0.2, 3] × avg. */
const drawStack = (avg: number, rand: () => number): number => avg * clamp(Math.exp(0.6 * normal(rand) - 0.18), 0.2, 3);

/** Seats per table when `left` players are split evenly over the fewest tables of `size`. */
export const balancedSeats = (left: number, size: number): number => (left <= 0 ? 0 : Math.ceil(left / Math.ceil(left / size)));

/** Settings at the start: the stage preset (players left) at the run's table size. */
export function startSettings(s: TournamentSettings, c: Pick<RunConfig, 'start'>): TournamentSettings {
  const t = TABLE_SIZES.includes(s.tableSize) ? s.tableSize : 8;
  return withStage(withTableSize(s, t as TableSize), c.start as Stage);
}

export const playersLeft = (st: Pick<RunState, 'seats' | 'fieldCount'>): number => st.seats.filter(Boolean).length + st.fieldCount;
export const heroSeat = (st: Pick<RunState, 'seats'>): number => st.seats.findIndex((x) => x?.id === 0);
export const handsPerLevel = (st: Pick<RunState, 'config'>): number => HANDS_PER_LEVEL[st.config.speed];
export const paid = (st: Pick<RunState, 'settings'>): number => paidCount(st.settings);
/** The EV model of the next hand. */
export function runMode(st: Pick<RunState, 'config' | 'settings' | 'seats' | 'fieldCount'>): PfMode {
  if (st.config.model !== 'auto') return st.config.model;
  return playersLeft(st) <= ICM_FROM * paidCount(st.settings) ? 'icm' : 'chipEV';
}
/** Prize (buy-ins) of a finishing place. */
export const prizeOf = (st: Pick<RunState, 'settings' | 'pool'>, place: number): number => (st.settings.payouts[place - 1] ?? 0) * st.pool;

/** A new run (seeded). Throws when the config is invalid for the settings. */
export function startRun(s: TournamentSettings, c: RunConfig, seed = (Math.random() * 2 ** 32) >>> 0): RunState {
  const errs = runConfigErrors(c, s);
  if (errs.length) throw new Error(errs[0]);
  const ss = startSettings(s, c);
  const settings: TournamentSettings = { ...ss };
  delete settings.stacks;
  delete settings.bounties;
  const left = ss.playersLeft;
  const size = settings.tableSize;
  const st: RunState = {
    v: 1, config: { ...c }, settings, rng: seed >>> 0, no: 0, level: 0, bb: 1, seats: new Array(size).fill(null), button: 0, nextId: 1,
    fieldCount: 0, fieldChips: 0, total: left * c.avgBb, pool: poolInBuyIns(settings), decisions: [], log: [], auto: 0, trail: [c.avgBb], finish: null,
  };
  const rand = randOf(st);
  const n = balancedSeats(left, size);
  const heroAt = Math.floor(rand() * n);
  let tableChips = 0;
  for (let i = 0; i < n; i++) {
    const chips = i === heroAt ? c.avgBb : n === left && i === n - 1 ? 0 : drawStack(c.avgBb, rand);
    st.seats[i] = { id: i === heroAt ? 0 : st.nextId++, chips };
    tableChips += chips;
  }
  if (n === left) {
    // The whole field is at the table: rescale the drawn villains so the chips add up to left × avg.
    const villains = st.seats.filter((x): x is Seat => !!x && x.id !== 0);
    const last = villains[villains.length - 1];
    last.chips = drawStack(c.avgBb, rand);
    const want = st.total - c.avgBb;
    const have = villains.reduce((a, x) => a + x.chips, 0);
    for (const v of villains) v.chips *= want / have;
  } else {
    // The field holds the rest; when the drawn villains leave it less than half its average share, they are scaled down
    // to the average so the total stays left × avg (QA T-7 T-2: the start average was up to 30% above the chosen one).
    st.fieldCount = left - n;
    st.fieldChips = st.total - tableChips;
    if (st.fieldChips < st.fieldCount * 0.5 * c.avgBb) {
      const villains = st.seats.filter((x): x is Seat => !!x && x.id !== 0);
      const have = villains.reduce((a, x) => a + x.chips, 0);
      for (const v of villains) v.chips *= ((n - 1) * c.avgBb) / have;
      st.fieldChips = st.fieldCount * c.avgBb;
    }
  }
  st.button = Math.floor(rand() * n);
  return st;
}

// ---------------------------------------------------------------------------------------------
// One hand
// ---------------------------------------------------------------------------------------------

/** A dealt hand: positions in action order (0 = first to act, n − 1 = BB). */
export interface HandPlan {
  no: number;
  /** Table seat index of each position. */
  seat: number[];
  heroPos: number;
  labels: string[];
  /** Real stacks in bb (the chip accounting) and the solver game (stacks capped at MAX_STACK_BB). */
  stacks: number[];
  game: MultiGame;
  cards: [number, number][];
  board: number[];
  cls: number[];
  /** One uniform draw per position: a position plays its action when the draw is below its solver frequency. */
  u: number[];
  /** Players left and the settings of this hand (ICM field, payouts). */
  left: number;
  settings: TournamentSettings;
}

/** The solver strategies the hand needs (worker 'run' request; MultiPushFoldResult's push / call / forced). */
export interface RunStrategy { push: number[][]; call: number[][][]; forced: boolean[][] }

/** Occupied seats in table order starting after the button: the seat of each position (button = third from the end). */
function positionsOf(st: RunState): number[] {
  const occ = st.seats.map((x, i) => (x ? i : -1)).filter((i) => i >= 0);
  const n = occ.length;
  const b = Math.max(0, occ.indexOf(st.button));
  // Action order: UTG .. BTN, SB, BB; heads-up: the button is the SB and acts first.
  return Array.from({ length: n }, (_, p) => occ[(n === 2 ? b + p : b + 3 + p) % n]);
}

/** Deals the next hand: positions, stacks, the solver game, cards and draws (advances the state's rng). */
export function dealPlan(st: RunState): HandPlan {
  const rand = randOf(st);
  const seat = positionsOf(st);
  const n = seat.length;
  const stacks = seat.map((i) => st.seats[i]!.chips / st.bb);
  const left = playersLeft(st);
  const fieldAvg = st.fieldCount > 0 ? st.fieldChips / st.fieldCount / st.bb : stacks.reduce((a, x) => a + x, 0) / n;
  // Stacks are given in action order with the button seat that makes gameFromSettings' seat order the identity.
  const settings: TournamentSettings = {
    ...st.settings, playersLeft: left, avgStackBb: fieldAvg,
    stacks: stacks.map((x) => Math.min(MAX_STACK_BB, x)), buttonSeat: buttonSeatFor(n), heroSeat: seat.indexOf(heroSeat(st)) + 1,
  };
  const sg = gameFromSettings(settings, { mode: runMode(st), stackSource: 'settings', uniformBb: 10, pko: false });
  if (sg.errors.length) throw new Error(sg.errors[0]);
  const deck = Array.from({ length: 52 }, (_, i) => i);
  for (let i = 51; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  const cards = seat.map((_, p) => [deck[2 * p], deck[2 * p + 1]] as [number, number]);
  const board = deck.slice(2 * n, 2 * n + 5);
  return {
    no: st.no + 1, seat, heroPos: seat.indexOf(heroSeat(st)), labels: positionLabels(n), stacks, game: sg.game, cards, board,
    cls: cards.map(([a, b]) => classOf(a, b)), u: seat.map(() => rand()), left, settings,
  };
}

/**
 * The 1-based button seat that makes gameFromSettings' seat order the identity (stacks given in action order): its order
 * is seatOrder(n, b) = (b + 3 + p) % n (heads-up b + p), so b = n − 3 (heads-up 0), as a 1-based seat.
 */
const buttonSeatFor = (n: number): number => (n === 2 ? 1 : n - 2);

export type HeroAct = 'play' | 'fold';

export type Resolution =
  | { stop: StudyNode }
  | {
    stop?: undefined;
    /** Position that shoved (null: folded to the BB), the caller (null: nobody called), the action of each position. */
    shover: number | null;
    caller: number | null;
    acts: ('fold' | 'shove' | 'call' | 'walk' | null)[];
    /** Final stacks in bb by position, the winner (null: no showdown or a tie). */
    final: number[];
    winner: number | null;
    tie: boolean;
  };

/**
 * Plays the hand by the strategies up to the hero's decision (`hero` undefined → { stop: node }) or to the end. Pure:
 * the same plan, strategy and hero action give the same result.
 */
export function resolveHand(plan: HandPlan, strat: RunStrategy, hero?: HeroAct): Resolution {
  const n = plan.stacks.length;
  const g: ChipGame = { stacks: plan.stacks, ante: plan.game.ante };
  const pg = posts(g);
  const acts: ('fold' | 'shove' | 'call' | 'walk' | null)[] = new Array(n).fill(null);
  let shover: number | null = null;
  for (let p = 0; p < n - 1 && shover === null; p++) {
    if (p === plan.heroPos && hero === undefined) return { stop: { action: 'open', hero: p, opener: p } };
    const shove = p === plan.heroPos ? hero === 'play' : plan.u[p] < (strat.push[p]?.[plan.cls[p]] ?? 0);
    acts[p] = shove ? 'shove' : 'fold';
    if (shove) shover = p;
  }
  if (shover === null) {
    acts[n - 1] = 'walk';
    return { shover, caller: null, acts, final: stealStacks(g, n - 1, pg), winner: null, tie: false };
  }
  let caller: number | null = null;
  for (let j = shover + 1; j < n && caller === null; j++) {
    const forced = strat.forced[shover]?.[j] ?? false;
    if (!forced && j === plan.heroPos && hero === undefined) return { stop: { action: 'call', hero: j, opener: shover } };
    const call = forced || (j === plan.heroPos ? hero === 'play' : plan.u[j] < (strat.call[shover]?.[j]?.[plan.cls[j]] ?? 0));
    acts[j] = call ? 'call' : 'fold';
    if (call) caller = j;
  }
  if (caller === null) return { shover, caller, acts, final: stealStacks(g, shover, pg), winner: null, tie: false };
  const sk = evaluate([...plan.cards[shover], ...plan.board]);
  const sc = evaluate([...plan.cards[caller], ...plan.board]);
  if (sk === sc) return { shover, caller, acts, final: tieStacks(g, shover, caller, pg), winner: null, tie: true };
  const winner = sk > sc ? shover : caller;
  return { shover, caller, acts, final: showdownStacks(g, shover, caller, winner, pg), winner, tie: false };
}

/** A stack in bb with one decimal ("8.3"). */
export const fmtStack = (x: number): string => fmtBb(Math.round(x * 10) / 10);
const cardsText = (c: readonly number[]) => c.map((x) => RANKS[x >> 2] + SUIT_SYMBOLS[x & 3]).join(' ');

/** What happened in the hand, in Vietnamese (the run log). */
export function handText(plan: HandPlan, res: Extract<Resolution, { shover: number | null }>, busted: { pos: number; place: number }[]): string {
  const L = plan.labels;
  const who = (p: number) => (p === plan.heroPos ? `Bạn (${L[p]})` : L[p]);
  const parts: string[] = [];
  if (res.shover === null) parts.push(`fold tới ${who(plan.stacks.length - 1)}, BB ăn blind`);
  else {
    const k = res.shover;
    parts.push(`${who(k)} shove ${fmtStack(plan.stacks[k])}bb`);
    if (res.caller === null) parts.push('không ai call');
    else {
      const j = res.caller;
      parts.push(`${who(j)} call (${cardsText(plan.cards[k])} vs ${cardsText(plan.cards[j])}, board ${cardsText(plan.board)})`);
      parts.push(res.tie ? 'chia pot' : `${who(res.winner!)} thắng`);
    }
  }
  for (const b of busted) parts.push(`${who(b.pos)} bị loại (hạng ${b.place})`);
  return parts.join(' → ');
}

/** Bust places of the positions at 0 chips: the smaller starting stack finishes lower; `left` players were in. */
export function bustPlaces(start: readonly number[], final: readonly number[], left: number): { pos: number; place: number }[] {
  const out = final.map((x, pos) => ({ pos, x })).filter((v) => v.x <= 1e-9).map((v) => v.pos);
  out.sort((a, b) => start[a] - start[b]);
  return out.map((pos, i) => ({ pos, place: left - i }));
}

/** Busts per other table and hand at an average stack of `avgBb`. */
export const bustRate = (avgBb: number): number => clamp(BUST_K / Math.max(1e-9, avgBb), BUST_MIN, BUST_MAX);

/**
 * Applies a finished hand: the table's new stacks, the busts (places; the hero's finish), the field's busts, the
 * blind level, table balancing and the button. Returns the next state (the input is not changed).
 */
export function finishHand(prev: RunState, plan: HandPlan, res: Extract<Resolution, { shover: number | null }>, extra?: { decision?: RunDecision; auto?: boolean }): RunState {
  const st: RunState = structuredClone(prev);
  const rand = randOf(st);
  st.no = plan.no;
  if (extra?.decision) st.decisions.push(extra.decision);
  if (extra?.auto) st.auto++;
  const busted = bustPlaces(plan.stacks, res.final, plan.left);
  plan.seat.forEach((i, p) => { st.seats[i]!.chips = Math.max(0, res.final[p]) * st.bb; });
  const heroBust = busted.find((b) => b.pos === plan.heroPos);
  const heroInvolved = res.shover === plan.heroPos || res.caller === plan.heroPos;
  st.log.push({ no: plan.no, text: handText(plan, res, busted), ...(heroInvolved ? { hero: true } : {}) });
  for (const b of busted) st.seats[plan.seat[b.pos]] = null;
  if (heroBust) {
    st.finish = { place: heroBust.place, prize: prizeOf(st, heroBust.place), won: false };
    return st;
  }
  let left = playersLeft(st);
  // Busts elsewhere: other tables ≈ field / seats per table, each with one bust at most (bustRate). Never the whole
  // field: its last player has nobody left to lose to (QA T-7 T-1 / R-3 / P-5: his chips vanished).
  if (st.fieldCount > 1) {
    const seatsNow = balancedSeats(left, st.settings.tableSize);
    const avgBb = st.total / left / st.bb;
    const tables = Math.max(1, Math.round(st.fieldCount / seatsNow));
    const p = bustRate(avgBb);
    let draws = 0;
    for (let t = 0; t < tables; t++) if (rand() < p) draws++;
    const k = Math.min(st.fieldCount - 1, draws);
    if (k > 0) {
      st.fieldCount -= k;
      left -= k;
      st.log.push({ no: plan.no, text: `${k} người bị loại ở bàn khác (còn ${left})` });
    }
  }
  if (left === 1) {
    st.finish = { place: 1, prize: prizeOf(st, 1), won: true };
    return st;
  }
  const sat: TournamentSettings = { ...st.settings, playersLeft: left };
  if (allSeated(sat)) {
    st.finish = { place: left, prize: prizeOf(st, left), won: false, seat: true };
    return st;
  }
  if (st.no % handsPerLevel(st) === 0) {
    st.level++;
    st.bb = nextBigBlind(st.bb, st.total / left, st.config.avgBb);
    st.trail.push(st.seats[heroSeat(st)]!.chips / st.bb);
  }
  balance(st, rand);
  // Blinds: the big blind moves to the next occupied seat after this hand's BB (busts included: nobody skips the BB),
  // and the button follows from it (QA T-7 P-4; no dead button, a simplification).
  const size = st.seats.length;
  const prevBb = plan.seat[plan.seat.length - 1];
  let nextBb = prevBb;
  for (let d = 1; d <= size; d++) {
    const i = (prevBb + d) % size;
    if (st.seats[i]) { nextBb = i; break; }
  }
  const occ = st.seats.map((x, i) => (x ? i : -1)).filter((i) => i >= 0);
  const k = occ.length;
  st.button = occ[(((occ.indexOf(nextBb) - (k === 2 ? 1 : 2)) % k) + k) % k];
  if (st.log.length > LOG_MAX) st.log = st.log.slice(-LOG_MAX);
  if (st.no >= MAX_HANDS) st.finish = { place: left, prize: prizeOf(st, left), won: false };
  return st;
}

/** Balances the hero's table to balancedSeats(players left): extra villains move to the field, missing seats are filled from it. */
export function balance(st: RunState, rand: () => number): void {
  const left = playersLeft(st);
  const want = balancedSeats(left, st.settings.tableSize);
  let occ = st.seats.map((x, i) => (x ? i : -1)).filter((i) => i >= 0);
  while (occ.length > want) {
    const villains = occ.filter((i) => st.seats[i]!.id !== 0);
    const i = villains[Math.floor(rand() * villains.length)];
    st.fieldCount++;
    st.fieldChips += st.seats[i]!.chips;
    st.seats[i] = null;
    occ = occ.filter((x) => x !== i);
  }
  while (occ.length < want && st.fieldCount > 0) {
    const empty = st.seats.map((x, i) => (x ? -1 : i)).filter((i) => i >= 0);
    const i = empty[Math.floor(rand() * empty.length)];
    const avg = st.fieldChips / st.fieldCount;
    const chips = st.fieldCount === 1 ? st.fieldChips : Math.min(drawStack(avg, rand), st.fieldChips - (st.fieldCount - 1) * 0.2 * avg);
    st.seats[i] = { id: st.nextId++, chips };
    st.fieldCount--;
    st.fieldChips -= chips;
    occ.push(i);
  }
  if (st.fieldCount === 0) st.fieldChips = 0;
}

// ---------------------------------------------------------------------------------------------
// The hero's turn
// ---------------------------------------------------------------------------------------------

/** The report of the hero's node among the worker's reports. */
export const reportFor = (reports: readonly StudyReport[], node: StudyNode): StudyReport | undefined =>
  reports.find((r) => r.node.action === node.action && r.node.hero === node.hero && r.node.opener === node.opener);

export type HeroTurn =
  | { ask: true; report: StudyReport }
  /** Played for the hero by the solver's strategy (`act`), not scored; `why` in Vietnamese. */
  | { ask: false; act: HeroAct; why: string };

/**
 * Whether the hero decides at `node` or the model plays for him: outside push/fold (pushFoldSkip), a node not reached at
 * equilibrium (rare) or without a report → the solver's frequency against the hero's draw; with autoFold a clear fold.
 */
export function heroTurn(plan: HandPlan, node: StudyNode, report: StudyReport | undefined, autoFold: boolean): HeroTurn {
  const cls = plan.cls[plan.heroPos];
  const bySolver = (why: string): HeroTurn => ({ ask: false, act: report && plan.u[plan.heroPos] < report.freq[cls] ? 'play' : 'fold', why });
  if (!report) return bySolver('không có lời giải cho tình huống này');
  const why = runSkip(plan.stacks, node);
  if (why) return bySolver(why);
  if (report.rare) return bySolver('tình huống hiếm (solver gần như không đến đây)');
  if (autoFold && report.freq[cls] < 0.005 && heroDiffBb({ ...report, floor: icmFloor(plan.game) }, cls) <= -AUTO_FOLD_BB) return { ask: false, act: 'fold', why: 'fold rõ ràng' };
  return { ask: true, report };
}

/**
 * Why the hero's node is outside the push/fold model (null: inside). Open: drill.ts pushFoldSkip. Call: only when the
 * effective stack (shover vs hero) is above PUSH_FOLD_MAX_BB — a short hero facing a big stack's shove is the most common
 * call a short stack faces and stays a push/fold decision (QA T-7 P-3; the drill's rule looks at the shover only).
 */
export function runSkip(stacks: readonly number[], node: StudyNode): string | null {
  if (node.action === 'call') return Math.min(stacks[node.opener], stacks[node.hero]) > PUSH_FOLD_MAX_BB ? 'stack hiệu dụng > 20bb, ngoài vùng push/fold' : null;
  const skip = pushFoldSkip(stacks, node);
  if (!skip) return null;
  return skip === 'openDepth' ? 'open từ UTG–CO với stack hiệu dụng > 12bb: thực tế thường min-raise, mô hình chỉ có shove / fold' : 'stack > 20bb, ngoài vùng push/fold';
}

/** Scores the hero's answer (drill.ts scoreDecision with the hand's ICM floor) and its record. */
export function scoreRunDecision(st: RunState, plan: HandPlan, report: StudyReport, act: HeroAct): { score: DrillScore; decision: RunDecision } {
  const cls = plan.cls[plan.heroPos];
  const score = scoreDecision({ ...report, floor: icmFloor(plan.game) }, cls, act);
  const node = report.node;
  const word = playWord(node.action);
  const decision: RunDecision = {
    no: plan.no, level: st.level, pos: plan.labels[plan.heroPos], stackBb: plan.stacks[plan.heroPos],
    title: node.action === 'open' ? 'Open shove' : `Gặp shove của ${plan.labels[node.opener]} (${fmtStack(plan.stacks[node.opener])}bb)`,
    hand: HAND_CLASSES[cls].label, action: actName(act, word), best: actName(score.best, word), grade: score.grade,
    ev_loss_bb: score.lossBb, stake_bb: score.stakeBb, ev_loss_icm: score.lossShare, lossBuyIns: score.lossShare === null ? null : score.lossShare * st.pool,
    mode: report.mode,
  };
  return { score, decision };
}

// ---------------------------------------------------------------------------------------------
// Persistence
// ---------------------------------------------------------------------------------------------

/** A stored run, or null when it is not a valid v1 run (the UI then starts fresh). */
export function parseRun(raw: unknown): RunState | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as RunState;
  const okSeats = Array.isArray(s.seats) && s.seats.length >= 2 && s.seats.every((x) => x === null || (typeof x === 'object' && Number.isFinite(x.chips) && x.chips >= 0 && Number.isInteger(x.id)));
  if (s.v !== 1 || !okSeats || !s.config || !s.settings || !Array.isArray(s.settings.payouts) || !Array.isArray(s.decisions) || !Array.isArray(s.log)) return null;
  if (![s.rng, s.no, s.level, s.bb, s.button, s.fieldCount, s.fieldChips, s.total, s.pool, s.auto].every(Number.isFinite)) return null;
  // Full shape (QA T-7 R-2 / T-3: a bad stored run crashed the view on every load).
  if (!(s.bb > 0) || !Number.isInteger(s.fieldCount) || s.fieldCount < 0 || s.fieldChips < 0 || !Number.isInteger(s.no) || s.no < 0) return null;
  const st = s.settings;
  if (!Number.isInteger(st.fieldSize) || st.fieldSize < 2 || !TABLE_SIZES.includes(st.tableSize) || s.seats.length !== st.tableSize
    || !st.payouts.every(Number.isFinite) || !st.ante || typeof st.eventType !== 'string') return null;
  if (!Array.isArray(s.trail) || !s.trail.every(Number.isFinite)) return null;
  if (!s.log.every((x) => x && Number.isInteger(x.no) && typeof x.text === 'string')) return null;
  const okDecision = (d: RunDecision) => d && Number.isInteger(d.no) && ['pos', 'title', 'hand', 'action', 'best', 'grade'].every((k) => typeof d[k as keyof RunDecision] === 'string')
    && Number.isFinite(d.ev_loss_bb) && Number.isFinite(d.stake_bb) && Number.isFinite(d.stackBb) && (d.lossBuyIns === null || Number.isFinite(d.lossBuyIns));
  if (!s.decisions.every(okDecision)) return null;
  const f = s.finish;
  if (f !== null && !(f && typeof f === 'object' && Number.isInteger(f.place) && f.place >= 1 && Number.isFinite(f.prize) && typeof f.won === 'boolean')) return null;
  const heroes = s.seats.filter((x) => x?.id === 0).length;
  if (runConfigErrors(s.config).length || (!f && (heroes !== 1 || playersLeft(s) < 2 || !s.seats[s.button]))) return null;
  return s;
}

/** Run summary numbers for the UI. */
export function runSummary(st: RunState) {
  const left = playersLeft(st);
  const hs = heroSeat(st);
  const heroBb = hs >= 0 ? st.seats[hs]!.chips / st.bb : 0;
  const avgBb = st.total / Math.max(1, left) / st.bb;
  const lossBuyIns = st.decisions.reduce((a, d) => a + (d.lossBuyIns ?? 0), 0);
  return { left, paid: paid(st), heroBb, avgBb, lossBuyIns, nextLevelIn: handsPerLevel(st) - (st.no % handsPerLevel(st)) };
}
