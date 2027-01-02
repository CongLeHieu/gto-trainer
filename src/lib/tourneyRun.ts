// Tournament run mode (T-7, docs/TRAINER.md §7): the hero plays a whole short-stack tournament from a chosen stage to
// the end, one push/fold hand after another, with rising blinds, changing stacks, players busting at the hero's table
// and elsewhere, table balancing down to the final table, and the result in prize money ($EV).
//
// Model (pure, seeded, serialisable; the UI keeps the state in localStorage):
//  - Chips are counted in bb of the run's first level (1 = the starting big blind); the big blind follows a real
//    schedule (nextBigBlind) every levelHands hands. Stacks in bb at a hand = chips / big blind.
//  - The hero's table: tableSize seats; the other players left form the field (a count and their chips). Players busted
//    at the table take the lowest places left (the smaller starting stack finishes lower); the field loses players at
//    BUST_RATE per other table and hand (Poisson), faster as the average stack shrinks. Before every hand the table is
//    balanced to the seat count of evenly split tables (balancedSeats): extra players move to the field, missing ones
//    come from it with a stack drawn around the field's average (the last field player takes the field's exact chips,
//    so the chips are conserved).
//  - Every hand is a game of the multiway push/fold solver (pushfoldMulti.ts, one caller at most). All cards are dealt
//    for real; each villain acts by his solver frequency (a uniform draw per seat), the hero decides at every turn he has;
//    the board is dealt and the hand evaluated (evaluator.ts). Chips are paid by real rules (pots.ts): a player all-in on
//    his blind stays in, a shove can get more than one caller, main and side pots.
//  - The hero decides every hand he has a decision in (realism review P-2 / P-3); the model never plays for him. Turns the
//    push/fold solution does not cover (freeReason) are asked but not scored. Only autoFold (off by default) folds for him.
//  - Behind a shove and a call the solver has no answer: villains go in with overcallOk (a rule of thumb).
//  - EV model: 'auto' = chipEV while more than ICM_FROM × the paid places are left, ICM from there on; 'icm' / 'chipEV'.
//    Decisions are scored as in the push/fold drill (drill.ts scoreDecision); ICM decisions also give the $EV lost in
//    buy-ins (share of the prize pool × pool).
//  - While the second biggest stack at the table is at least 12.5bb, the hand is played with small raises and all streets
//    instead (play/tableHand.ts, play/tableRun.ts).
//  - Approximations of the short tables (shown in the UI): push/fold only, villains play the
//    solver's equilibrium, one caller at most, no bounties (PKO / KO events are played as freezeouts of the non-bounty
//    pool), the field is a count + chips (ICM: the realistic field shape of icm.ts at its average), busts elsewhere at a
//    fixed rate model.
import { evaluate } from './evaluator';
import { classOf, HAND_CLASSES } from './hands';
import { clamp } from './num';
import { callFreq, goesOver, overcallOk, type RunStrategy } from './callRules';
import { posts, type ChipGame } from './chips';
import { Pot, settle } from './pots';
import { gameFromSettings, MAX_STACK_BB, MultiGame, PfMode, positionLabels } from './pushfoldMulti';
import { effectiveStack, poolInBuyIns, StudyNode } from './study';
import { allSeated, hasBounty, paidCount, Speed, Stage, TABLE_SIZES, TableSize, TournamentSettings, withStage, withTableSize } from './tournament';
import { fmtBb } from './format';
import { actName, DrillScore, gradeOf, heroDiffBb, heroUnitOf, LATE_SHOVE_MAX_BB, normal, OPEN_SHOVE_MAX_BB, playWord, PUSH_FOLD_MAX_BB, pushFoldSkip, realShove, scoreDecision, softFold } from './drill';
import { RANKS, SUIT_SYMBOLS } from './cards';
import { icmFloor } from './drillUnits';
import type { OvercallEv } from './overcall';
import { needsMany } from './shortRanges';
import type { StudyReport } from './study';

export { callFreq, overcallOk, type RunStrategy };

// ---------------------------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------------------------

export type RunStart = 'early' | 'mid' | 'nearBubble' | 'bubble' | 'ftBubble' | 'finalTable';
export const RUN_STARTS: [RunStart, string][] = [
  ['early', 'Đầu giải (cả field, stack gần bằng nhau)'], ['mid', 'Giữa giải (còn ~½ field)'], ['nearBubble', 'Gần bubble'], ['bubble', 'Bubble'], ['ftBubble', 'Bubble bàn cuối'], ['finalTable', 'Bàn cuối'],
];
export type RunModel = 'auto' | 'chipEV' | 'icm';
export const RUN_MODELS: [RunModel, string][] = [
  ['auto', 'Tự động: chipEV xa vùng tiền, ICM gần tiền'], ['icm', 'Luôn ICM (chậm hơn khi còn nhiều người)'], ['chipEV', 'Luôn chipEV (nhanh)'],
];
/** Average stack at the start (bb). From 12.5bb on hands are played with small raises and all streets (play/tableHand.ts). */
export const RUN_AVG_BB = [10, 15, 20, 30, 40, 60] as const;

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

export const defaultRunConfig = (s: Pick<TournamentSettings, 'speed'>): RunConfig => ({ start: 'nearBubble', avgBb: 10, model: 'auto', autoFold: false, speed: s.speed });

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

/** Hands per blind level by speed. */
export const HANDS_PER_LEVEL: Record<Speed, number> = { regular: 20, turbo: 12, hyper: 6 };
export const SPEED_TEXT: Record<Speed, string> = { regular: 'Regular (20 ván/mức)', turbo: 'Turbo (12 ván/mức)', hyper: 'Hyper (6 ván/mức)' };
/** Big blind of the run's first level in tournament chips (blinds 1.000 / 2.000). */
export const START_BB_CHIPS = 2000;
/** One decade of a real blind schedule (big blinds; then ×10): each level is ×1.2 to ×1.33 of the one before. */
const SCHEDULE = [2, 2.5, 3, 4, 5, 6, 8, 10, 12, 16];
/** The next big blind of the schedule, in units of the first level's. A stored run of the old model joins the schedule. */
export function nextBigBlind(bb: number): number {
  const x = bb * 2;
  for (let dec = 1; ; dec *= 10) for (const s of SCHEDULE) if (s * dec > x * 1.1) return (s * dec) / 2;
}
/**
 * Hands of the next level: the speed's number, fewer when the average stack is above the start average. Busts
 * concentrate chips; raising the blinds by more than the schedule kept the average down but doubled or tripled them in one
 * step (realism review P-5), which no tournament does.
 */
export const levelHands = (base: number, avgBb: number, targetBb: number): number =>
  Math.max(3, Math.round(base * Math.min(1, targetBb / Math.max(1e-9, avgBb))));
/** The run log keeps the last LOG_MAX lines (QA T-7 perf F-4: the state is stored after every hand). */
export const LOG_MAX = 200;
/** Unscored decisions kept for the summary. */
export const FREE_MAX = 30;
/** Auto model: ICM once at most this × the paid places are left. */
export const ICM_FROM = 1.5;
/**
 * Bust chance per other table and hand at an average stack of A bb: BUST_K / A, clamped to [BUST_MIN, BUST_MAX]. Calibrated
 * on the hero's own table playing the same solver game (QA T-7 P-1: ≈ 0.40 busts per hand at 10bb, 0.28 at 15bb,
 * 0.12–0.28 at 20bb over 11 simulated runs); at most one bust per table and hand, as the one-caller model allows.
 */
export const BUST_K = 4.2;
/** From this average on (bb) hands are played with small raises, and far fewer end all-in: the chance falls with the square of the stack. */
export const BUST_DEEP_BB = 15;
export const BUST_MIN = 0.03;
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

/** `mark`: a milestone of the tournament (in the money, final table), shown on the next hand too. */
export interface RunLogLine { no: number; text: string; hero?: boolean; mark?: boolean }

/** A turn he decided that the push/fold solution cannot score. Calls: the price on chips alone (0..1). No equity: the solver's shoving range is not real at these depths (critic P-8). */
export interface FreeDecision { no: number; pos: string; stackBb: number; title: string; hand: string; action: string; need: number | null }

export interface RunFinish { place: number; prize: number; won: boolean; seat?: boolean; /** Out in the same hand as this many others (equal stacks at his table, or other tables hand for hand): one place, the prizes shared. */ tied?: number; /** How many of them sat at his table. */ tiedHere?: number }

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
  /** Hands without a decision of the hero (walks, all-in on the blind, auto-folds). */
  auto: number;
  /** Hands he decided that the push/fold model cannot score (missing in runs stored before 2026-12-25). */
  free?: number;
  /** The latest of those hands (FREE_MAX; missing in older runs). */
  freeHands?: FreeDecision[];
  /** Hand after which the current level started, and its length in hands (missing: the old fixed levels). */
  levelAt?: number;
  levelLen?: number;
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

/** Log-normal draw around `avg` (mean-preserving), clamped to [0.2, 3] × avg. */
const drawStack = (avg: number, rand: () => number, sigma = 0.6): number => avg * clamp(Math.exp(sigma * normal(rand) - (sigma * sigma) / 2), 0.2, 3);
/** Spread of the stacks in the first levels: most players still have about what they began with. */
const EARLY_SIGMA = 0.25;

/** Seats per table when `left` players are split evenly over the fewest tables of `size`. */
export const balancedSeats = (left: number, size: number): number => (left <= 0 ? 0 : Math.ceil(left / Math.ceil(left / size)));

/** Players off the money at the start "Bubble": one, and up to four in a big field, or one bust at the hero's table ends it before it is played. */
const bubbleOff = (paidPlaces: number): number => clamp(Math.round(paidPlaces * 0.02), 1, 4);
/** The smallest chip: 50 with a first big blind of 2,000. Stacks are whole chips, so nobody is left with a sliver of one. */
const CHIP = 1 / 40;
/** Rounds the stacks at the table to whole chips; what is left over goes to the field, or to the biggest stack at the last table. */
function wholeChips(st: RunState): void {
  const seated = st.seats.filter((x): x is Seat => !!x);
  let over = 0;
  for (const x of seated) { const to = Math.max(CHIP, Math.round(x.chips / CHIP) * CHIP); over += x.chips - to; x.chips = to; }
  if (st.fieldCount > 0) st.fieldChips += over;
  else if (seated.length) seated.reduce((a, x) => (x.chips > a.chips ? x : a)).chips += over;
}
/** Settings at the start: the stage preset (players left) at the run's table size. */
export function startSettings(s: TournamentSettings, c: Pick<RunConfig, 'start'>): TournamentSettings {
  const t = TABLE_SIZES.includes(s.tableSize) ? s.tableSize : 8;
  const st = withStage(withTableSize(s, t as TableSize), c.start as Stage);
  return c.start === 'bubble' ? { ...st, playersLeft: Math.max(st.playersLeft, Math.min(st.fieldSize, paidCount(st) + bubbleOff(paidCount(st)))) } : st;
}

export const playersLeft = (st: Pick<RunState, 'seats' | 'fieldCount'>): number => st.seats.filter(Boolean).length + st.fieldCount;
export const heroSeat = (st: Pick<RunState, 'seats'>): number => st.seats.findIndex((x) => x?.id === 0);
export const handsPerLevel = (st: Pick<RunState, 'config'>): number => HANDS_PER_LEVEL[st.config.speed];
export const paid = (st: Pick<RunState, 'settings'>): number => paidCount(st.settings);
/** Hands left on the current level (0: it ends now). A run stored with the old fixed levels finishes its level as before. */
export function nextLevelIn(st: Pick<RunState, 'config' | 'no' | 'levelAt' | 'levelLen'>): number {
  const len = st.levelLen ?? handsPerLevel(st);
  const at = st.levelAt ?? Math.floor(Math.max(0, st.no - 1) / len) * len;
  return at + len - st.no;
}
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
    fieldCount: 0, fieldChips: 0, total: left * c.avgBb, pool: poolInBuyIns(settings), decisions: [], log: [], auto: 0, free: 0, levelAt: 0, levelLen: HANDS_PER_LEVEL[c.speed], trail: [c.avgBb], finish: null,
  };
  const rand = randOf(st);
  const n = balancedSeats(left, size);
  const heroAt = Math.floor(rand() * n);
  const sigma = c.start === 'early' ? EARLY_SIGMA : undefined;
  let tableChips = 0;
  for (let i = 0; i < n; i++) {
    const chips = i === heroAt ? c.avgBb : n === left && i === n - 1 ? 0 : drawStack(c.avgBb, rand, sigma);
    st.seats[i] = { id: i === heroAt ? 0 : st.nextId++, chips };
    tableChips += chips;
  }
  if (n === left) {
    // The whole field is at the table: rescale the drawn villains so the chips add up to left × avg.
    const villains = st.seats.filter((x): x is Seat => !!x && x.id !== 0);
    const last = villains[villains.length - 1];
    last.chips = drawStack(c.avgBb, rand, sigma);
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
  wholeChips(st);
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

/** 'over': all-in over the top of a shove (only when he has more chips than the bet and somebody can still answer). */
export type HeroAct = 'play' | 'fold' | 'over';

/** A turn of the hero: the node (`opener` = the shover), who called before him, the chips and whether 'over' exists. */
export interface HeroStop {
  stop: StudyNode;
  /** Positions already in for the shove: callers, and blinds that are all-in on their post. */
  others: number[];
  /** Chips he can win now (every bet up to his own stack), all chips on the table, and what he must add to stay in; bb. */
  pot: number;
  potAll: number;
  toCall: number;
  canOver: boolean;
  /** Chips in front of each position (blinds and bets, antes left out) and what each has done; only behind a shove. */
  paid?: number[];
  acts?: SeatAct[];
  /** Villains who went in and could have gone all-in over the shove: their call and their all-in are different hands (`goesOver`). */
  free?: number[];
  line?: HandResult['line'];
  /** At a real table he could also raise to less than all-in. */
  smaller?: true;
  /** What he did earlier in this hand: he called and somebody behind him went all-in over the shove (B-137). */
  before?: HeroAct[];
}

export interface HandResult {
  stop?: undefined;
  /** Position that shoved (null: nobody), the first caller (null: nobody called), the action of each position. */
  shover: number | null;
  caller: number | null;
  acts: SeatAct[];
  /** Everyone in at the end, in action order (more than one: showdown). */
  inHand: number[];
  pots: Pot[];
  /** Final stacks in bb by position, the winner of every pot (null: no showdown, or not one single winner). */
  final: number[];
  winner: number | null;
  /** Every pot was split. */
  tie: boolean;
  /** Put in by position before the flop, antes left out (push/fold hands). */
  paid?: number[];
  /** Who did what in order, with the chips it added (push/fold hands); `hero`: his actions. */
  line?: { seat: number; act: SeatAct; add: number }[];
  hero?: HeroAct[];
}
/** 'over': all-in over somebody's shove; 'callFold': called the shove, then folded to an all-in over it. */
export type SeatAct = 'fold' | 'shove' | 'call' | 'callFold' | 'over' | 'walk' | 'blind' | null;
export type Resolution = HeroStop | HandResult;

const EPS = 1e-9;
const BIG_BLIND = 1;

/** Positions whose blind and ante took the whole stack: all-in without a decision. */
export function onPost(plan: HandPlan): boolean[] {
  const { blind, live } = posts({ stacks: plan.stacks, ante: plan.game.ante });
  return live.map((x, p) => x <= blind[p] + EPS);
}

/** The hero is the SB, everyone folded and the BB is all-in on his post: he calls the rest of it or folds, he does not shove. */
export function vsShortBb(plan: HandPlan): boolean {
  return plan.heroPos === plan.stacks.length - 2 && onPost(plan)[plan.heroPos + 1];
}
/**
 * Plays the hand by the strategies up to the hero's decision (`hero` undefined → HeroStop) or to the end. Pure: the
 * same plan, strategy and hero action give the same result. Order and chips follow the real rules: a player whose post took
 * his whole stack is in to the end without acting, everyone behind a shove may still go in, and the pots are paid by pots.ts.
 */
export function resolveHand(plan: HandPlan, strat: RunStrategy, hero?: HeroAct | readonly HeroAct[]): Resolution {
  const heroActs: readonly HeroAct[] = hero === undefined ? [] : typeof hero === 'string' ? [hero] : hero, line: NonNullable<HandResult['line']> = [];
  let asked = 0;
  const n = plan.stacks.length;
  const g: ChipGame = { stacks: plan.stacks, ante: plan.game.ante };
  const { blind, ante, live } = posts(g);
  const bet = [...blind];
  const allInOnPost = onPost(plan);
  const acts: SeatAct[] = allInOnPost.map((x) => (x ? 'blind' : null));
  const inHand = [...allInOnPost];
  /** What position p can win now: every bet up to his own stack, and the antes. */
  const potFor = (p: number) => bet.reduce((a, x) => a + Math.min(x, live[p]), 0) + ante.reduce((a, x) => a + x, 0);
  const potAll = () => [...bet, ...ante].reduce((a, x) => a + x, 0);
  const note = (p: number, act: SeatAct, add = 0) => { acts[p] = act; line.push({ seat: p, act, add }); };
  const goIn = (p: number, to: number, act: SeatAct) => { const was = bet[p]; bet[p] = Math.max(was, Math.min(to, live[p])); inHand[p] = true; note(p, act, bet[p] - was); };

  let shover: number | null = null;
  for (let p = 0; p < n - 1 && shover === null; p++) {
    if (allInOnPost[p]) continue;
    // The SB when the BB is all-in for no more than the SB's own blind: nothing to call and nobody to raise.
    if (p === n - 2 && allInOnPost[n - 1] && bet[p] >= live[n - 1] - EPS) { inHand[p] = true; acts[p] = 'walk'; continue; }
    if (p === plan.heroPos && !heroActs.length) {
      const others = allInOnPost.map((x, q) => (x ? q : -1)).filter((q) => q >= 0);
      return { stop: { action: 'open', hero: p, opener: p }, others, pot: potFor(p), potAll: potAll(), toCall: vsShortBb(plan) ? live[n - 1] - bet[p] : 0, canOver: false };
    }
    const shove = p === plan.heroPos ? heroActs[asked++] !== 'fold' : plan.u[p] < (strat.push[p]?.[plan.cls[p]] ?? 0);
    if (shove) { goIn(p, live[p], 'shove'); shover = p; } else note(p, 'fold');
  }
  let caller: number | null = null;
  if (shover === null) {
    if (!allInOnPost[n - 1]) { inHand[n - 1] = true; acts[n - 1] = 'walk'; }
  } else {
    let to = Math.max(live[shover], BIG_BLIND); // the bet to match: a full big blind at least, also when the shove or the BB's own post is smaller
    const callers: number[] = [];
    const couldGoOver: number[] = [];
    let over: 'first' | 'later' | null = null; // somebody went all-in over the shove: right behind it, or behind a caller
    let overCalled = false;
    let fullRaise = Math.max(BIG_BLIND, to - BIG_BLIND); // a smaller raise does not let somebody who has acted raise again (TDA rule 49-A)
    /** A villain's answer to the bet `to`; the first one plays the solver's call, later ones overcallOk. */
    const villainIn = (j: number): boolean => {
      const cost = Math.min(to, live[j]) - bet[j], price = cost / (potFor(j) + cost), freq = callFreq(strat, shover!, j, plan.cls[j], price);
      if (!callers.length) return (strat.forced[shover!]?.[j] ?? false) || plan.u[j] < freq;
      return overcallOk(plan.cls[j], freq, plan.u[j], price, over === null && plan.game.mode === 'chipEV' && callers.filter((c) => c !== j).length === 1, over, plan.game.mode === 'icm', overCalled);
    };
    const settled = (j: number) => bet[j] >= Math.min(to, live[j]) - EPS;
    // Once around the table; whoever called before somebody went over the top answers again.
    for (let round = 0; round < 3; round++) {
      for (let j = shover + 1; j < n; j++) {
        if (allInOnPost[j] || (round > 0 && (!inHand[j] || settled(j)))) continue;
        // Over the top: he has more than the bet, and a player behind or an earlier caller has chips left to answer with.
        const canOver = live[j] > to + EPS && (round === 0 || to - bet[j] >= fullRaise - EPS) && live.some((x, p) => p > shover! && p !== j && !allInOnPost[p] && ((round === 0 && p > j) || inHand[p]) && x > to + EPS);
        const goOver = () => { fullRaise = Math.max(fullRaise, live[j] - to); to = live[j]; over ??= callers.length ? 'later' : 'first'; goIn(j, to, 'over'); };
        // His blind covers the bet: he is in, with a decision only when he can still raise a caller (check or all-in).
        const covered = round === 0 && (settled(j) || (j === n - 1 && !callers.length && (strat.forced[shover]?.[j] ?? false)));
        if (j === plan.heroPos && !(covered && !canOver)) {
          const act = heroActs[asked++];
          if (act === undefined) {
            return {
              stop: { action: 'call', hero: j, opener: shover }, others: inHand.map((x, p) => (x && p !== shover && p !== j ? p : -1)).filter((p) => p >= 0),
              pot: potFor(j), potAll: potAll(), toCall: Math.min(to, live[j]) - bet[j], canOver, paid: [...bet], acts: [...acts], free: couldGoOver.slice(), line: line.slice(), ...(canOver && live[j] > to + fullRaise + EPS ? { smaller: true as const } : {}), ...(round ? { before: heroActs.slice() } : {}),
            };
          }
          if (act === 'fold') { inHand[j] = false; note(j, round ? 'callFold' : 'fold'); continue; }
          if (act === 'over' && canOver) goOver(); else goIn(j, to, round ? acts[j] : 'call');
        } else if (covered || villainIn(j)) {
          const may = round === 0 && canOver && over === null;
          if (may) couldGoOver.push(j);
          if (may && goesOver(plan.cls[j], callers.length > 0)) goOver(); else goIn(j, to, round ? acts[j] : 'call');
        } else { inHand[j] = false; note(j, round ? 'callFold' : 'fold'); continue; }
        if (!callers.includes(j)) callers.push(j);
        overCalled ||= over !== null && acts[j] === 'call';
      }
    }
    caller = callers.find((j) => inHand[j]) ?? inHand.findIndex((x, p) => x && p !== shover);
    if (caller < 0) caller = null;
  }
  const scores = new Map<number, number>();
  const score = (p: number) => {
    if (!scores.has(p)) scores.set(p, evaluate([...plan.cards[p], ...plan.board]));
    return scores.get(p)!;
  };
  const { final, pots } = settle({ stacks: plan.stacks, ante, anteType: plan.game.ante.type, bet, inHand, score });
  const alive = inHand.map((x, p) => (x ? p : -1)).filter((p) => p >= 0);
  const showdown = alive.length > 1;
  const sole = pots.every((x) => x.winners.length === 1 && x.winners[0] === pots[0].winners[0]);
  return {
    shover, caller, acts, inHand: alive, pots, final, winner: showdown && pots.length && sole ? pots[0].winners[0] : null,
    tie: showdown && pots.every((x) => x.winners.length > 1), paid: bet, line, hero: [...heroActs],
  };
}

/** A hand that goes on after the flop from a shove and its calls: what was put in, who is in, the story and the hands each seat can have (weight by class). */
export interface SideStart { paid: number[]; inHand: boolean[]; acts: { seat: number; text: string }[]; reach: number[][] }
/** After a shove two players or more have chips left: they play on for the side pot (B-135). null: the board just comes. */
export function sideStart(plan: HandPlan, strat: RunStrategy, res: HandResult): SideStart | null {
  const { shover, paid, inHand } = res, { live } = posts({ stacks: plan.stacks, ante: plan.game.ante });
  if (shover === null || !paid || inHand.filter((p) => live[p] - paid[p] > EPS).length < 2) return null;
  // in the order it happened, each call with the chips it adds (as after the flop)
  const acts: SideStart['acts'] = res.acts.flatMap((a, seat) => (a === 'blind' ? [{ seat, text: `All-in ${fmtStack(paid[seat])}bb` }] : []));
  for (const { seat, act, add } of res.line ?? []) {
    acts.push({ seat, text: act === 'fold' || act === 'callFold' ? 'Fold' : act === 'shove' || (act === 'over' && add > EPS) ? `All-in ${fmtStack(live[seat])}bb` : add > EPS ? `Call ${fmtStack(add)}bb` : 'Check' });
  }
  // the run itself says who goes in: behind a call or a blind all-in on its post that is not the solution's range against the shove alone
  const isIn = (p: number, h: number, u: number) => (resolveHand({ ...plan, cls: plan.cls.map((c, q) => (q === p ? h : c)), u: plan.u.map((x, q) => (q === p ? u : x)) }, strat, res.hero) as HandResult).acts[p] === res.acts[p];
  const goesIn = (p: number, h: number): number => {
    if (p === shover) return strat.push[p]?.[h] ?? 1;
    if (res.acts[p] === 'blind' || strat.forced[shover]?.[p]) return 1;
    if (p === plan.heroPos) return callFreq(strat, shover, p, h, 1);
    return !isIn(p, h, 0) ? 0 : isIn(p, h, 1 - 1e-12) ? 1 : callFreq(strat, shover, p, h, 1);
  };
  // the hand itself is always part of the range
  const weight = (p: number, h: number) => Math.max(h === plan.cls[p] ? 0.02 : 0, goesIn(p, h));
  return {
    paid: [...paid], inHand: plan.stacks.map((_, p) => inHand.includes(p)), acts,
    reach: plan.stacks.map((_, p) => HAND_CLASSES.map((_c, h) => (inHand.includes(p) ? weight(p, h) : 0))),
  };
}

/** A stack in bb with one decimal ("8.3"). */
export const fmtStack = (x: number): string => fmtBb(Math.round(x * 10) / 10);
const cardsText = (c: readonly number[]) => c.map((x) => RANKS[x >> 2] + SUIT_SYMBOLS[x & 3]).join(' ');

export const nameOf = (plan: HandPlan, p: number) => (p === plan.heroPos ? `Bạn (${plan.labels[p]})` : plan.labels[p]);
const bustText = (plan: HandPlan, b: Bust) => `${nameOf(plan, b.pos)} bị loại (${b.ties ? 'đồng ' : ''}hạng ${b.place})`;

/** The cards at a showdown and who won what; empty without one. */
export function showdownText(plan: HandPlan, res: HandResult): string[] {
  if (res.inHand.length < 2) return [];
  const L = plan.labels, who = (p: number) => nameOf(plan, p), names = (ps: number[]) => ps.map(who).join(', ');
  const parts = [`${res.inHand.map((p) => `${L[p]} ${cardsText(plan.cards[p])}`).join(' vs ')}, board ${cardsText(plan.board)}`];
  if (res.winner !== null) parts.push(`${who(res.winner)} thắng`);
  else if (res.pots.length === 1) parts.push('chia pot');
  else res.pots.forEach((x, i) => parts.push(`${i ? `side pot${res.pots.length > 2 ? ` ${i}` : ''}` : 'pot chính'} ${fmtStack(x.amount)}bb: ${names(x.winners)}${x.winners.length > 1 ? ' chia' : ''}`));
  return parts;
}

/** What happened in the hand, in Vietnamese (the run log). */
export function handText(plan: HandPlan, res: HandResult, busted: { pos: number; place: number }[]): string {
  const L = plan.labels;
  const who = (p: number) => nameOf(plan, p);
  const names = (ps: number[]) => ps.map(who).join(', ');
  const parts: string[] = [];
  const showdown = res.inHand.length > 1;
  const blinds = res.inHand.filter((p) => res.acts[p] === 'blind');
  if (blinds.length) parts.push(`${names(blinds)} all-in từ blind / ante`);
  if (res.shover !== null) {
    const bb = plan.stacks.length - 1;
    parts.push(res.shover === bb - 1 && res.acts[bb] === 'blind' ? `${who(res.shover)} call` : `${who(res.shover)} shove ${fmtStack(plan.stacks[res.shover])}bb`);
    // in order: who called, went over the top, and how an earlier caller answered that (R-8, B-137)
    const called = new Set<number>();
    for (const { seat, act } of res.line ?? []) {
      if (seat === res.shover || act === 'fold' || act === null) continue;
      parts.push(`${who(seat)} ${act === 'callFold' ? 'fold' : act === 'over' ? `all-in lại ${fmtStack(plan.stacks[seat])}bb` : called.has(seat) ? 'call thêm' : 'call'}`);
      called.add(seat);
    }
    if (!showdown) parts.push('không ai call');
  } else if (!showdown) parts.push(`fold tới ${who(res.inHand[0])}, ${res.acts[res.inHand[0]] === 'walk' ? 'BB ăn blind' : 'ăn pot'}`);
  parts.push(...showdownText(plan, res));
  for (const b of busted) parts.push(bustText(plan, b));
  return parts.join(' → ');
}

/** The hero was in the pot at the end, or put chips in by choice (an uncontested walk does not count). */
export const heroIn = (plan: HandPlan, res: HandResult): boolean => {
  const a = res.acts[plan.heroPos];
  return a === 'walk' ? res.inHand.length > 1 : a !== null && a !== 'fold';
};

export interface Bust { pos: number; /** The best of the places he shares. */ place: number; /** Others with the same stack out in this hand: they share place and prize. */ ties?: number }
/** Bust places of the positions at 0 chips: the smaller starting stack finishes lower, equal stacks tie (TDA rule 22); `left` players were in. */
export function bustPlaces(start: readonly number[], final: readonly number[], left: number): Bust[] {
  const out = final.map((x, pos) => ({ pos, x })).filter((v) => v.x <= 1e-9).map((v) => v.pos);
  out.sort((a, b) => start[a] - start[b]);
  const same = (a: number, b: number) => Math.abs(start[a] - start[b]) < 1e-6;
  return out.map((pos) => {
    const level = out.filter((q) => same(q, pos)).length, above = out.filter((q) => !same(q, pos) && start[q] > start[pos]).length;
    return { pos, place: left - out.length + above + 1, ...(level > 1 ? { ties: level - 1 } : {}) };
  });
}

/**
 * Busts per hand at all other tables together just before the money: short stacks fold and wait, and the field plays hand for hand,
 * so the last few places take several hands (realism 5, P-5: 151 left became 145 in one hand, every time). At most this share of
 * the players still to go, and never fewer than BUBBLE_MIN per hand, so that the bubble ends.
 */
export const BUBBLE_SHARE = 0.2;
export const BUBBLE_MIN = 0.3;
/** Bust chance per other table and hand with `left` players left before the hand (the tables play it at the same time), `paidPlaces` paid and `tables` other tables. */
export function fieldBustRate(avgBb: number, left: number, paidPlaces: number, tables: number): number {
  const p = bustRate(avgBb), toGo = left - paidPlaces;
  return toGo > 0 ? Math.min(p, Math.max(BUBBLE_MIN, BUBBLE_SHARE * toGo) / tables) : p;
}

/**
 * Players out at the other tables in this hand: about field / seats per table of them, each with one bust at most (bustRate). Never the
 * whole field: its last player has nobody left to lose to (QA T-7 T-1 / R-3 / P-5: his chips vanished).
 */
function fieldBusts(st: RunState, left: number, before: number, rand: () => number): number {
  if (st.fieldCount <= 1) return 0;
  const tables = Math.max(1, Math.round(st.fieldCount / balancedSeats(left, st.settings.tableSize)));
  const p = fieldBustRate(st.total / left / st.bb, before, paid(st), tables);
  let out = 0;
  for (let t = 0; t < tables; t++) if (rand() < p) out++;
  return Math.min(st.fieldCount - 1, out);
}

/** The tables play hand for hand once the money is this near (players to go per table). */
const HAND_FOR_HAND = 1;
/**
 * The hero's place when `k` players at other tables go out in the same hand (B-123): before the money, hand for hand, they tie and share the
 * prizes of their places (the usual house rule; TDA rule 22 ranks only players of one table); at any other time one of them was out first.
 * `ties`: players of his own table with the same stack, always level with him; `place` is the best place they share.
 */
function bustFinish(st: RunState, { place, ties = 0 }: Bust, before: number, k: number, rand: () => number): RunFinish {
  /** `up` players of other tables level with him too, or `ahead` of them out after him. */
  const shared = (up: number, ahead = 0): RunFinish => {
    const tied = up + ties, best = place - ahead - up;
    let prize = 0;
    for (let p = best; p <= best + tied; p++) prize += prizeOf(st, p);
    return { place: best, prize: prize / (tied + 1), won: false, ...(tied ? { tied } : {}), ...(ties ? { tiedHere: ties } : {}) };
  };
  const toGo = before - paid(st), tables = 1 + Math.round(st.fieldCount / st.settings.tableSize);
  if (k > 0 && toGo > 0 && toGo <= HAND_FOR_HAND * tables) {
    return shared(k);
  }
  return shared(0, Math.floor(rand() * (k + 1)));
}

/** Busts per other table and hand at an average stack of `avgBb`. */
export const bustRate = (avgBb: number): number => clamp((BUST_K / Math.max(1e-9, avgBb)) * Math.min(1, BUST_DEEP_BB / Math.max(1e-9, avgBb)), BUST_MIN, BUST_MAX);

export interface FinishExtra {
  decision?: RunDecision;
  /** His first answer when he was asked twice (somebody went over his call). */
  first?: Pick<FinishExtra, 'decision' | 'free'>;
  auto?: boolean;
  free?: FreeDecision | true;
  /** A hand played with small raises (play/tableRun.ts): all its decisions, its story and whether the hero put chips in. */
  table?: { decisions: RunDecision[]; frees: FreeDecision[]; text: string; involved: boolean };
}

/**
 * Applies a finished hand: the table's new stacks, the busts (places; the hero's finish), the field's busts, the
 * blind level, table balancing and the button. Returns the next state (the input is not changed).
 */
export function finishHand(prev: RunState, plan: HandPlan, res: HandResult, extra?: FinishExtra): RunState {
  const st: RunState = structuredClone(prev);
  const rand = randOf(st);
  st.no = plan.no;
  for (const x of [extra?.first, extra]) {
    if (x?.decision) st.decisions.push(x.decision);
    if (x?.free) st.free = (st.free ?? 0) + 1;
    if (typeof x?.free === 'object') st.freeHands = [...(st.freeHands ?? []), x.free].slice(-FREE_MAX);
  }
  if (extra?.auto) st.auto++;
  const t = extra?.table;
  if (t) {
    st.decisions.push(...t.decisions);
    st.free = (st.free ?? 0) + t.frees.length;
    st.freeHands = [...(st.freeHands ?? []), ...t.frees].slice(-FREE_MAX);
  }
  // Two bust in one hand: the bigger stack after the antes finishes higher, equal ones tie (TDA rule 22).
  const busted = bustPlaces(posts({ stacks: plan.stacks, ante: plan.game.ante }).live, res.final, plan.left);
  plan.seat.forEach((i, p) => { st.seats[i]!.chips = Math.max(0, res.final[p]) * st.bb; });
  const heroBust = busted.find((b) => b.pos === plan.heroPos);
  const heroInvolved = t ? t.involved : heroIn(plan, res);
  for (const b of busted) st.seats[plan.seat[b.pos]] = null;
  let left = playersLeft(st);
  const elsewhere = fieldBusts(st, left, plan.left, rand);
  if (heroBust) {
    st.finish = bustFinish(st, heroBust, plan.left, elsewhere, rand);
    // bigger stacks of his table that went out with him stay above him (TDA rule 22)
    const was = heroBust.place, up = was - st.finish.place;
    for (const b of busted) if (b !== heroBust && b.place <= was) b.place -= up;
    heroBust.place = st.finish.place; // the story names the same place as the result
  }
  st.log.push({ no: plan.no, text: t ? [t.text, ...busted.map((b) => bustText(plan, b))].join(' → ') : handText(plan, res, busted), ...(heroInvolved ? { hero: true } : {}) });
  if (heroBust) return st;
  if (elsewhere > 0) {
    st.fieldCount -= elsewhere;
    left -= elsewhere;
    st.log.push({ no: plan.no, text: `${elsewhere} người bị loại ở bàn khác (còn ${left})` });
  }
  if (left === 1) {
    st.finish = { place: 1, prize: prizeOf(st, 1), won: true };
    return st;
  }
  const inMoney = paid(st);
  if (st.settings.eventType !== 'satellite' && plan.left > inMoney && left <= inMoney) {
    st.log.push({ no: plan.no, mark: true, text: `Vào tiền: còn ${left} người, bạn chắc chắn nhận ít nhất ${fmtBb(Math.round(100 * prizeOf(st, left)) / 100)} buy-in` });
  }
  const seatsMax = st.settings.tableSize;
  if (plan.left > seatsMax && left <= seatsMax) st.log.push({ no: plan.no, mark: true, text: `Bàn cuối: còn ${left} người` });
  const sat: TournamentSettings = { ...st.settings, playersLeft: left };
  if (allSeated(sat)) {
    st.finish = { place: left, prize: prizeOf(st, left), won: false, seat: true };
    return st;
  }
  if (nextLevelIn(st) <= 0) {
    st.level++;
    st.bb = nextBigBlind(st.bb);
    st.levelAt = st.no;
    st.levelLen = levelHands(handsPerLevel(st), st.total / left / st.bb, st.config.avgBb);
    st.trail.push(st.seats[heroSeat(st)]!.chips / st.bb);
  }
  balance(st, rand);
  wholeChips(st);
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

/**
 * The hero's turn: his to decide, always. `free` (Vietnamese) = why the answer is not scored; null = scored with `report`.
 * `fold` = only with autoFold: a scored turn the solver never plays and that loses AUTO_FOLD_BB or more is folded for him.
 */
export type HeroTurn = { fold: true } | { fold?: undefined; free: string } | { fold?: undefined; free: null; report: StudyReport };

/** Chips that could still be bet after the call, as a share of the pot, from which the call is worth more than its showdown. */
const SIDE_POT_MAX = 0.25;
/**
 * Someone is already in for a shove: why overcall.ts cannot value the call (null: it can; realism review R-4). It plays the
 * board out, so it only fits while hardly any chips are left to bet.
 */
export function overcallSkip(plan: HandPlan, { stop, others, toCall, potAll, paid }: HeroStop, report: StudyReport | undefined): string | null {
  const { live, blind } = posts({ stacks: plan.stacks, ante: plan.game.ante }), hero = plan.heroPos;
  if (live[stop.opener] <= BIG_BLIND + EPS) return 'shove không quá 1bb nên nhiều người vào pot với gần như mọi tay';
  if (!report || report.rare) return 'tình huống hiếm, chưa có range đủ tin cậy';
  const skip = runSkip(plan.stacks, stop);
  if (skip) return skip;
  const to = (paid?.[hero] ?? blind[hero]) + toCall, most = Math.max(...[stop.opener, ...others].map((p) => live[p]));
  if (Math.min(live[hero], most) - to > SIDE_POT_MAX * (potAll + toCall)) return 'sau khi call, bạn và người khác còn nhiều chip để đánh tiếp ở side pot, và phần đó chưa được tính';
  return null;
}
export const canOvercall = (plan: HandPlan, turn: HeroStop, report: StudyReport | undefined): boolean =>
  turn.stop.action === 'call' && turn.others.length > 0 && overcallSkip(plan, turn, report) === null;
/** Nobody has called yet, but the one-caller solution does not hold here (shortRanges.ts `needsMany`): his shove or call is played out against real ranges instead. */
export const canPlayOut = (plan: HandPlan, turn: HeroStop, sol: { off: readonly boolean[]; crowd: readonly number[] }): boolean =>
  needsMany(sol, turn.stop) && turn.others.length === 0 && turn.toCall * (turn.stop.action === 'open' ? 1 : 0) === 0 && runSkip(plan.stacks, turn.stop) === null;

/** How many hands (%) the shover goes all-in with, and the first caller calls with. */
export function overcallRanges(strat: RunStrategy, { stop, others, acts, free }: HeroStop, posted: readonly boolean[]): { shove: number; call: number | null; caller: number | null } {
  const pct = (f: readonly number[] | undefined) => (100 * HAND_CLASSES.reduce((a, h, i) => a + (f?.[i] ?? 0) * h.combos.length, 0)) / 1326;
  const caller = [...others].sort((a, b) => a - b).find((p) => !posted[p]) ?? null;
  return { shove: pct(strat.push[stop.opener]), call: caller === null || strat.forced[stop.opener]?.some(Boolean) ? null : pct(free?.includes(caller) ? strat.call[stop.opener]?.[caller].map((f, h) => (goesOver(h, false) === (acts?.[caller] === 'over') ? f : 0)) : strat.call[stop.opener]?.[caller]), caller };
}

/** A range (%) thinner than this is solver noise (satellite bubble). */
const MIN_RANGE = 2;
/** Wider than this nobody goes in (%): a shove, a call with players behind, a call from the blinds. With a few bb in play the solution goes far beyond: after one call it lets everybody else fold. */
const MAX_SHOVE = 50, MAX_CALL = 25, MAX_BLIND_CALL = 40;
/** Whether players go in with ranges like the solution's: only then is a call behind them worth grading. */
export function realRanges(strat: RunStrategy, turn: HeroStop, posted: readonly boolean[]): boolean {
  const { shove, call, caller } = overcallRanges(strat, turn, posted);
  return shove >= MIN_RANGE && shove <= MAX_SHOVE && (call === null || (call >= MIN_RANGE && call <= (caller! >= posted.length - 2 ? MAX_BLIND_CALL : MAX_CALL)));
}

/** Bounties are played for and he can win one here: a call is worth more than overcall.ts says, so its "fold" is not a verdict. */
export function bountyInPlay(plan: HandPlan, { stop, others }: HeroStop, eventType: TournamentSettings['eventType']): boolean {
  const mine = plan.stacks[plan.heroPos];
  // his own shove: anybody behind him whom he covers can be the one who calls
  const rivals = stop.action === 'open' ? plan.stacks.map((_, p) => p).filter((p) => p > stop.hero || others.includes(p)) : [stop.opener, ...others];
  return hasBounty(eventType) && rivals.some((p) => plan.stacks[p] <= mine + EPS);
}

/** The value in bb of the hero's own stack, the unit of every other grade (drill.ts heroUnitOf): overcall.ts counts in the table's average bb. */
export function overcallInHeroBb(plan: HandPlan, ev: OvercallEv, report: StudyReport): OvercallEv {
  const unit = heroUnitOf({ ...report, floor: icmFloor(plan.game) }), k = ev.chipValue / unit;
  return { ...ev, diff: ev.diff * k, se: ev.se * k, chipValue: unit };
}

/** Closer than this (bb), or than two standard errors, call and fold are worth the same: the ranges are not known better. */
const OVERCALL_TIE_BB = 0.3;
/** Scores the answer to a shove and a call (`ev` from overcallInHeroBb). The limits are twice those of the drill: the callers' ranges are estimates. */
export function scoreOvercall(st: RunState, plan: HandPlan, turn: HeroStop, { diff, se, chipValue }: OvercallEv, act: HeroAct): { score: DrillScore; decision: RunDecision } {
  const icm = plan.game.mode === 'icm', cap = plan.stacks[plan.heroPos];
  const action = act === 'fold' ? 'fold' : 'play', best = diff >= 0 ? 'play' : 'fold', stakeBb = Math.min(cap, Math.abs(diff));
  const lossBb = action === best ? 0 : stakeBb, tie = Math.abs(diff) < Math.max(OVERCALL_TIE_BB, 2 * se), lossShare = icm ? (action === best ? 0 : Math.abs(diff) * chipValue) : null;
  const grade = tie && lossBb > 0 ? 'correct' : gradeOf(lossBb / 2, 0);
  const { pos, stackBb, title, hand } = freeDecision(plan, turn, act), word = turn.stop.action === 'open' ? 'shove' : 'call';
  return {
    score: { action, best, evPlay: diff * chipValue, evFold: 0, freqChosen: tie ? 0.5 : 0, lossBb, stakeBb, lossShare, grade },
    decision: {
      no: plan.no, level: st.level, pos, stackBb, title, hand, action: act === 'over' ? 'all-in lại' : actName(act, word), best: actName(best, word), grade,
      ev_loss_bb: lossBb, stake_bb: stakeBb, ev_loss_icm: lossShare, lossBuyIns: lossShare === null ? null : lossShare * st.pool, mode: plan.game.mode,
    },
  };
}

export function heroTurn(plan: HandPlan, turn: HeroStop, report: StudyReport | undefined, autoFold: boolean): HeroTurn {
  const cls = plan.cls[plan.heroPos];
  const free = freeReason(plan, turn, report);
  if (free !== null) return { free };
  if (autoFold && report!.freq[cls] < 0.005 && heroDiffBb({ ...report!, floor: icmFloor(plan.game) }, cls) <= -AUTO_FOLD_BB) return { fold: true };
  return { free: null, report: report! };
}

/** Why the push/fold solution cannot score this turn (null: it can). */
function freeReason(plan: HandPlan, turn: HeroStop, report: StudyReport | undefined): string | null {
  const { stop, others } = turn;
  // Exact with one player already in only when he is the last one left to answer (SB vs a BB all-in on his post).
  const onlyBb = stop.action === 'open' && stop.hero === plan.stacks.length - 2 && others.length === 1 && others[0] === plan.stacks.length - 1;
  if (others.length && !onlyBb) return (stop.action === 'call' && overcallSkip(plan, turn, report)) || 'đã có người khác all-in trước bạn, lời giải chỉ tính một người call';
  const { blind, live } = posts({ stacks: plan.stacks, ante: plan.game.ante });
  const bb = plan.stacks.length - 1;
  if (stop.action === 'call' && stop.hero !== bb && live[stop.opener] <= blind[bb] + EPS) return 'shove không quá 1bb nên BB chắc chắn vào pot, lời giải chỉ tính một người call';
  if (!report) return 'không có lời giải cho tình huống này';
  const why = runSkip(plan.stacks, stop);
  if (why) return why;
  if (report.rare) return 'tình huống hiếm, solver gần như không đến đây';
  const sb = stop.action === 'open' && !onlyBb && stop.hero === plan.stacks.length - 2;
  if (sb && heroDiffBb({ ...report, floor: icmFloor(plan.game) }, plan.cls[plan.heroPos]) <= 0) return 'SB với tay này ngoài đời thường limp, mà ở đây chỉ có shove hoặc fold';
  return null;
}

/**
 * Why the hero's node is outside the push/fold model (null: inside). Open: drill.ts pushFoldSkip. Call: by the effective
 * stack (shover vs hero), as a short hero facing a big stack's shove stays a push/fold decision (QA T-7 P-3). Solvers with
 * a small raise do not open-shove deeper than about 12bb from UTG–CO or 15bb from BTN / SB (qa/reports/realism-1).
 */
export function runSkip(stacks: readonly number[], node: StudyNode): string | null {
  if (node.action === 'call') {
    const max = node.opener < stacks.length - 3 ? OPEN_SHOVE_MAX_BB : LATE_SHOVE_MAX_BB;
    return !realShove(stacks, node) ? `stack hiệu dụng > ${max}bb: ở vị trí đó ngoài đời hiếm ai open shove sâu như vậy` : null;
  }
  const skip = pushFoldSkip(stacks, node);
  if (!skip) return realShove(stacks, node) ? null : `stack hiệu dụng > ${LATE_SHOVE_MAX_BB}bb: ngoài đời thường raise nhỏ hoặc limp`;
  const eff = fmtStack(effectiveStack(stacks as number[], node));
  return skip === 'openDepth' ? `open từ UTG–CO với stack hiệu dụng > ${OPEN_SHOVE_MAX_BB}bb: ngoài đời thường min-raise` : `stack của bạn ${fmtStack(stacks[node.hero])}bb (hiệu dụng ${eff}bb): ngoài đời thường raise nhỏ hoặc limp`;
}

/** Scores the hero's answer (drill.ts scoreDecision with the hand's ICM floor) and its record. */
export function scoreRunDecision(st: RunState, plan: HandPlan, report: StudyReport, act: HeroAct): { score: DrillScore; decision: RunDecision } {
  const cls = plan.cls[plan.heroPos];
  // One caller at most: for the solver calling and going over the top are the same play.
  const score = softFold(scoreDecision({ ...report, floor: icmFloor(plan.game) }, cls, act === 'fold' ? 'fold' : 'play'), report);
  const node = report.node;
  const shortBb = node.action === 'open' && vsShortBb(plan);
  const word = shortBb ? 'call' : playWord(node.action);
  const decision: RunDecision = {
    no: plan.no, level: st.level, pos: plan.labels[plan.heroPos], stackBb: plan.stacks[plan.heroPos],
    title: shortBb ? `BB all-in từ blind (${fmtStack(plan.stacks[plan.heroPos + 1])}bb)` : node.action === 'open' ? 'Open shove' : `Gặp shove của ${plan.labels[node.opener]} (${fmtStack(plan.stacks[node.opener])}bb)`,
    hand: HAND_CLASSES[cls].label, action: act === 'over' ? 'all-in lại' : actName(act, word), best: actName(score.best, word), grade: score.grade,
    ev_loss_bb: score.lossBb, stake_bb: score.stakeBb, ev_loss_icm: score.lossShare, lossBuyIns: score.lossShare === null ? null : score.lossShare * st.pool,
    mode: report.mode,
  };
  return { score, decision };
}

/** The price of a call: the share of the pot he must win, on chips alone. */
export const callPrice = ({ toCall, pot }: Pick<HeroStop, 'toCall' | 'pot'>): number | null => (toCall > EPS ? toCall / (pot + toCall) : null);

/** The record of a turn the solution cannot score, so that the summary does not leave out the hand that mattered (R-3). */
export function freeDecision(plan: HandPlan, turn: HeroStop, act: HeroAct): FreeDecision {
  const hero = plan.heroPos, { stop } = turn, call = stop.action === 'call';
  return {
    no: plan.no, pos: plan.labels[hero], stackBb: plan.stacks[hero], hand: HAND_CLASSES[plan.cls[hero]].label,
    title: call ? `Gặp shove của ${plan.labels[stop.opener]} (${fmtStack(plan.stacks[stop.opener])}bb)${turn.others.some((p) => turn.acts?.[p] === 'over') ? `, ${turn.others.filter((p) => turn.acts?.[p] === 'over').map((p) => plan.labels[p]).join(', ')} all-in lại` : turn.others.length ? ', có người đã vào pot' : ''}` : 'Open shove',
    action: act === 'fold' ? 'fold' : act === 'over' ? 'all-in lại' : call ? (turn.toCall > EPS ? 'call' : 'check') : 'shove',
    need: callPrice(turn),
  };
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
  const okFree = (d: FreeDecision) => d && Number.isInteger(d.no) && ['pos', 'title', 'hand', 'action'].every((k) => typeof d[k as keyof FreeDecision] === 'string')
    && Number.isFinite(d.stackBb) && (d.need === null || Number.isFinite(d.need));
  if (s.freeHands !== undefined && !(Array.isArray(s.freeHands) && s.freeHands.every(okFree))) return null;
  if (![s.free, s.levelAt, s.levelLen].every((x) => x === undefined || Number.isFinite(x))) return null;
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
  return { left, paid: paid(st), heroBb, avgBb, lossBuyIns, nextLevelIn: Math.max(1, nextLevelIn(st)) };
}
