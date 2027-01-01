// Tournament preflop solver (docs/PREFLOP.md). chipEV or ICM, uniform stacks, one opener sub-game: "folded to k".
//
//   k: fold | (SB only, `sbLimp`) limp | raise | all-in
//     all-in → the seats behind in order: call | fold (one caller)
//     raise  → the seats behind in order: fold | call | 3-bet (when it fits the stack) | all-in
//       3-bet   → k: fold | call | 4-bet (when it fits) | all-in; 4-bet → fold | call | all-in; all-ins → call | fold
//       call by the BB → flop
//       call by j before the BB (a cold call, `flats`) → the seats behind j in order: fold | squeeze | all-in, the BB also call
//         everyone folds → flop, k against j;  the BB calls → flop, three players
//         squeeze / all-in by i → k: fold | call | (squeeze) all-in; when k folds, j has the same choice; when k goes on, j folds
//     limp → BB: check | raise | all-in, and the SB's answers
//
// What is left out: a seat other than the BB calling behind a caller, small 4-bets over a squeeze, j going on after k did, a
// second caller of an all-in, limps from the other seats.
//
// chipEV: payoff = final stack in bb. A folded player's final stack is fixed, so the sub-game of opener k does not depend on
// what earlier seats do: each opener is solved on its own. Called pots are worth what our postflop solver measured
// (realization.ts); all-ins are exact between two players. CFR+ and card removal: preflopTree.ts.
import { HAND_CLASSES } from './hands';
import { isNum } from './num';
import { ChipGame, positionLabels, posts, stealStacks, TieEquityMatrix } from './chips';
import { Decision, type Payout, PreflopTree, TreeState } from './preflopTree';
import { pairEquity, pairShare, pairShare3, pairBust, pairTies, pairWeights, RealizationId } from './realization';
import type { AnteType } from './tournament';

export interface PreflopGame {
  /** Table size: 2, 6, 7, 8, 9. */
  n: number;
  /** Stack of every seat, bb (10–100); with `stacks`: the second biggest one (`tableDepth`). */
  stackBb: number;
  /** Stack per seat (UTG … BB), bb, antes and blinds included (B-48); without it every seat has `stackBb`. */
  stacks?: readonly number[];
  ante: { type: AnteType; amount: number };
  /** Open-raise size (UTG..BTN), bb (2–5). */
  openBb: number;
  /** Value of called pots: measured with the postflop solver (default), or 'equity' for tests and comparisons. */
  realization?: RealizationId;
  /** Tests / validation only: false removes the raise branch (the push/fold game). Default true. */
  allowRaise?: boolean;
  /** Who may call the open raise: every seat (default), or only the BB (tests and comparisons). */
  flats?: 'bb' | 'all';
  /**
   * Tests / validation only: false removes the non-all-in 4-bet (the batch 1 tree, where the opener's only raise over a
   * 3-bet is the 4-bet jam). Default true (PREFLOP.md §9).
   */
  fourBet?: boolean;
  /**
   * The SB (heads-up: the button) may limp when everyone folds to him (B-46, PREFLOP.md §10; the settings' `open.sb` =
   * 'limpRaise'). Default false: raise or fold. Changes only the SB's own sub-game (chipEV); under ICM also the fold
   * values of the earlier openers.
   */
  sbLimp?: boolean;
}

/** 'call' is every passive action: a call, the SB's limp (open node) and the BB's check behind it (vsLimp). */
export type PfAction = 'fold' | 'call' | 'raise' | 'allin';

/** One infoset kind of one seat. */
export interface PreflopNodeSolution {
  /** Actions in the order shown in the UI. */
  actions: PfAction[];
  /** bb to (total) per action; 0 for fold / call. */
  sizes: number[];
  /** Per action, 169 classes: the average strategy (unrounded; rows sum to 1). */
  freq: Float64Array[];
  /** Per action, 169 classes: EV (final stack in bb) against the final average strategies, given the node is reached. */
  ev: Float64Array[];
}

export interface PreflopOpenerResult {
  n: number;
  /** The opener (position in action order). */
  k: number;
  labels: string[];
  stackBb: number;
  /** Per-seat stacks of the game, when it has them. */
  stacks?: readonly number[];
  /** With own stacks: the decisions around a short all-in (OWN_STACK_NODES), by tree key. */
  extra?: Record<string, PreflopNodeSolution>;
  /** besideShort: per responder, the short seat that is all-in beside him in the lines after his 3-bet and after his all-in. */
  beside?: { threeBet: (number | null)[]; jam: (number | null)[] };
  /** k: fold / call (the SB's limp, `sbLimp` only) / raise / allin (no raise when allowRaise is false). */
  open: PreflopNodeSolution;
  /** Index j (responder seat); null for j ≤ k. Responder vs the raise: fold / call / raise (3-bet, when available) / allin. */
  vsRaise: (PreflopNodeSolution | null)[];
  /** Responder vs the open all-in: fold / call. */
  vsJam: (PreflopNodeSolution | null)[];
  /** Opener vs j's 3-bet: fold / call / raise (4-bet to size, when available) / allin. null also when j has no 3-bet. */
  vs3bet: (PreflopNodeSolution | null)[];
  /** j vs the opener's 4-bet jam: fold / call. */
  vs4bet: (PreflopNodeSolution | null)[];
  /** Opener vs j's all-in over the raise: fold / call. */
  vsResponderJam: (PreflopNodeSolution | null)[];
  /** j vs the opener's 4-bet to size: fold / call / allin (5-bet jam). null when there is no 4-bet to size. */
  vs4betRaise: (PreflopNodeSolution | null)[];
  /** Opener vs j's 5-bet jam over his 4-bet: fold / call. null when there is no 4-bet to size. */
  vs5bet: (PreflopNodeSolution | null)[];
  /** BB vs the SB's limp: call (= check) / raise (iso, when available) / allin; no fold. null without a limp. */
  vsLimp: (PreflopNodeSolution | null)[];
  /** The limper vs the BB's raise: fold / call / allin. */
  vsIso: (PreflopNodeSolution | null)[];
  /** The limper vs the BB's all-in: fold / call. */
  vsLimpJam: (PreflopNodeSolution | null)[];
  /** BB vs the limper's all-in over his raise: fold / call. */
  vsLimpRaise: (PreflopNodeSolution | null)[];
  /** The lines after a cold call, by caller c and, where another seat i acts behind him, [c][i] (PREFLOP_CALL_NODES). */
  calls: PreflopCallNodes<PreflopNodeSolution>;
  exploitability: number;
  iterations: number;
  converged: boolean;
  target: number;
}

/** Exploitability target (bb per reach of k) and iteration cap of an opener sub-game (PREFLOP.md §3.1). */
export const PREFLOP_TARGET = 0.002;
export const PREFLOP_MAX_ITERATIONS = 2000;
/** The target of a solve somebody waits for with six seats or more still to act: half the time, and still far below what the grades tell apart (0.1bb). */
export const PREFLOP_WAITING_TARGET = 0.005;
export const PREFLOP_TABLE_SIZES = [2, 6, 7, 8, 9];
export const PREFLOP_MIN_STACK = 10;
/** Without raises (`allowRaise` false: fold or all-in) the tree is sound down to the blinds. */
export const PUSH_FOLD_MIN_STACK = 2;
export const PREFLOP_MAX_STACK = 100;
/** The shortest stack of a table with a stack per seat, and the shortest live stack that still opens with a small raise (in opens). */
export const SEAT_MIN_STACK = 2;
export const SMALL_OPEN_ROOM = 4;
/** A seat calls a raise and sees the flop only with this many times the price in front of him; shorter it is all-in or fold. */
export const CALL_ROOM = 2;

/** Own stacks: a seat re-shoves over an all-in (to keep the others out) only with this many times its chips. */
const RESHOVE_ROOM = 1.5;
/**
 * Own stacks, "c:i": i after k's all-in and c's call (vsJamCall); c facing i's re-shove (callVsReJam); i after k's all-in and c's re-shove
 * (vsReJam); k facing i's re-shove over c's all-in (vsColdReJam). Also "vs3bet+i:j" and what follows it: the opener and the 3-bettor j
 * with seat i all-in beside them for less than the 3-bet.
 */
const OWN_STACK_NODES = ['vsJamCall', 'callVsReJam', 'vsReJam', 'vsColdReJam'];

const N = HAND_CLASSES.length;
const CHECK_EVERY = 10;
/** Small trees meet the target early, with single hands facing a rare all-in still 0.1–0.2bb off: they get this many iterations anyway. */
const MIN_ITERATIONS = 400;

/** The most chips a table with these stacks can play for: the second biggest stack. */
export const tableDepth = (stacks: readonly number[]): number => [...stacks].sort((a, b) => b - a)[1];

/** Vietnamese validation messages; empty = valid. */
export function preflopGameErrors(g: PreflopGame): string[] {
  const err: string[] = [];
  // A final table shrinks to 3–5 players: with their own stacks they are solved too.
  if (!PREFLOP_TABLE_SIZES.includes(g.n) && !(g.stacks && g.n >= 2 && g.n <= 9)) err.push('Số người ở bàn phải là 2, 6, 7, 8 hoặc 9');
  const min = g.allowRaise === false ? PUSH_FOLD_MIN_STACK : PREFLOP_MIN_STACK;
  if (!isNum(g.stackBb) || g.stackBb < min || g.stackBb > PREFLOP_MAX_STACK) err.push(`Stack phải từ ${min} đến ${PREFLOP_MAX_STACK}bb`);
  if (!isNum(g.openBb) || g.openBb < 2 || g.openBb > 5) err.push('Cỡ open phải từ 2 đến 5bb');
  if (g.stacks) {
    if (g.stacks.length !== g.n) err.push('Cần stack của từng ghế');
    else if (g.stacks.some((s) => !isNum(s) || s < SEAT_MIN_STACK)) err.push(`Stack từng ghế phải từ ${SEAT_MIN_STACK}bb trở lên`);
    else if (tableDepth(g.stacks) > PREFLOP_MAX_STACK) err.push(`Có từ hai người trên ${PREFLOP_MAX_STACK}bb: lời giải chỉ tính tới ${PREFLOP_MAX_STACK}bb`);
    if (g.stacks.length === g.n && Math.abs(tableDepth(g.stacks) - g.stackBb) > 1e-9) err.push('Stack của bàn không khớp stack từng ghế');
  }
  const a = g.ante;
  if (!a || !['bb', 'classic', 'none'].includes(a.type) || !isNum(a.amount) || a.amount < 0 || a.amount > 2 || (a.type === 'none' && a.amount !== 0)) {
    err.push('Ante không hợp lệ');
  }
  return err;
}

const round05 = (x: number) => Math.round(x * 2) / 2;

/** The chip-accounting game of the same table (stacks / antes; lib/chips.ts, shared with pushfoldMulti). */
const multiGame = (g: PreflopGame): ChipGame => ({ stacks: g.stacks?.slice() ?? new Array<number>(g.n).fill(g.stackBb), ante: { ...g.ante } });

/** Postflop acting order (0 acts first): SB, BB, then UTG … BTN. Heads-up: the BB acts first (the SB/BTN is IP). */
export const postflopOrder = (n: number, p: number): number => (n === 2 ? 1 - p : p >= n - 2 ? p - (n - 2) : p + 2);

/** Responder j is in position against opener k postflop. */
export const inPosition = (n: number, k: number, j: number): boolean => postflopOrder(n, j) > postflopOrder(n, k);

/** 3-bet as a multiple of the open, in / out of position: the usual one, and the smallest one at a stack it would not fit. */
export const THREE_BET = { ip: [3, 2.5], oop: [4, 2.7] } as const;
/** 4-bet as a multiple of the 3-bet, the opener in / out of position: the usual one, and the smallest one. */
export const FOUR_BET = { ip: [2.2, 2], oop: [2.5, 2] } as const;
/** A squeeze is the 3-bet plus this many opens per caller: the usual one, and the smallest one. */
export const SQUEEZE_EXTRA = [1, 0.5] as const;
/** The BB's raise over an SB limp (bb to): in position (n ≥ 3) / out of position (heads-up). */
export const ISO_IP = 3;
export const ISO_OOP = 3.5;
/** The SB's sub-game with a limp: the option is on and k is the SB (heads-up: the button). */
export const hasLimp = (g: PreflopGame, k: number): boolean => g.sbLimp === true && g.allowRaise !== false && k === g.n - 2;
/** A raise that would put more than this share of the effective live stack in is an all-in instead: 3-bets, squeezes, raises over a limp; 4-bets. */
export const THREE_BET_MAX_SHARE = 1 / 3;
export const FOUR_BET_MAX_SHARE = 0.5;

/** The usual size `want` when it fits in `room`, else the biggest size that does, down to `least` (0.5bb steps); null: only the all-in. */
function sizeIn(room: number, want: number, least: number): number | null {
  const x = Math.min(round05(want), Math.floor(room * 2 + 1e-9) / 2);
  return x >= least - 1e-9 ? x : null;
}

/**
 * Sizes of opener k's sub-game: the open (setting; SB open = setting + 1 at n ≥ 3), the 3-bet of each seat j, k's 4-bet over
 * it, the squeeze of each seat i over the call of c ([c][i]), the BB's raise over the SB's limp (`iso`) and every seat's
 * all-in (its live stack). null: no such raise, only the all-in.
 */
export function preflopSizes(
  g: PreflopGame, k: number, { live } = posts(multiGame(g)),
): { open: number; threeBet: (number | null)[]; fourBet: (number | null)[]; squeeze: (number | null)[][]; iso: number | null; allIn: number[] } {
  const { n } = g, open = n >= 3 && k === n - 2 ? g.openBb + 1 : g.openBb;
  const room = (j: number, share: number) => share * Math.min(live[k], live[j]);
  const raise3 = (j: number, extra: readonly [number, number] = [0, 0]) => {
    const [want, least] = THREE_BET[inPosition(n, k, j) ? 'ip' : 'oop'];
    return sizeIn(room(j, THREE_BET_MAX_SHARE), round05(want * open) + extra[0] * open, (least + extra[1]) * open);
  };
  const threeBet = live.map((_, j) => (j <= k ? null : raise3(j)));
  const fourBet = threeBet.map((x, j) => {
    if (x === null || g.fourBet === false) return null;
    const [want, least] = FOUR_BET[inPosition(n, k, j) ? 'oop' : 'ip'];
    return sizeIn(room(j, FOUR_BET_MAX_SHARE), want * x, least * x);
  });
  const squeeze = live.map((_, c) => live.map((_, i) => (c <= k || i <= c ? null : raise3(i, SQUEEZE_EXTRA))));
  const iso = hasLimp(g, k) && isoSize(n) <= room(n - 1, THREE_BET_MAX_SHARE) + 1e-9 ? isoSize(n) : null;
  return { open, threeBet, fourBet, squeeze, iso, allIn: live };
}

export const isoSize = (n: number) => (inPosition(n, n - 2, n - 1) ? ISO_IP : ISO_OOP);

/** Cache key of an opener sub-game. */
export function preflopKey(g: PreflopGame, k: number): string {
  return JSON.stringify([g.n, g.stackBb, g.ante.type, g.ante.amount, g.openBb, g.realization ?? 'measured', g.allowRaise !== false, g.flats ?? 'all', g.fourBet !== false, k, ...(g.sbLimp ? ['limp'] : []), ...(g.stacks ? [g.stacks] : [])]);
}

/** The pots of two players that reach the flop with chips behind: single-raised, 3-bet and 4-bet pots, the SB's limp checked and raised + called. */
export type CalledPot = 'srp' | 'threeBetPot' | 'fourBetPot' | 'limpPot' | 'isoPot';

/**
 * Pot and effective stack behind (bb) when the flop of a called pot k vs j is dealt; null when the sub-game has no such
 * pot (that raise would be all-in at this stack, or j may not call the open).
 */
export function calledPotChips(g: PreflopGame, k: number, j: number, t: CalledPot): { pot: number; behind: number } | null {
  const pg = posts(multiGame(g)), sz = preflopSizes(g, k, pg);
  const inv = t === 'srp' ? (j === g.n - 1 || g.flats !== 'bb' ? sz.open : null) : t === 'threeBetPot' ? sz.threeBet[j] : t === 'fourBetPot' ? sz.fourBet[j]
    : !hasLimp(g, k) ? null : t === 'limpPot' ? 1 : sz.iso;
  if (inv === null || j <= k || g.allowRaise === false) return null;
  const dead = pg.ante.reduce((s, a, p) => s + a + (p === k || p === j ? 0 : pg.blind[p]), 0);
  return { pot: 2 * inv + dead, behind: Math.min(pg.live[k], pg.live[j]) - inv };
}

/**
 * Payoffs of a sub-game: the utility of every seat for final stacks (bb), with the winner / loser of an all-in (bounties).
 * chipEV (default, `linear`): the stacks themselves; a folded seat's utility never changes. ICM: non-linear, in
 * bb-equivalents (the caller's scale) so targets and EVs keep their bb meaning.
 */
export interface PreflopPayoff {
  util: (stacks: readonly number[], winner?: number, loser?: number) => Float64Array;
  linear: boolean;
  /** What busting seat `loser` pays the winner besides the chips (PKO / KO), in the units of `util`. */
  bounty?: (loser: number) => number;
  /** The prizes count (ICM): deep stacks go in about half as often as on chips. */
  icm?: boolean;
}
export const CHIP_EV_PAYOFF: PreflopPayoff = { util: (s) => Float64Array.from(s), linear: true };

/** Options of an opener sub-game beyond the game: payoffs (default chipEV) and the opener's fold value per seat. */
export interface PreflopSubgameOptions {
  payoff?: PreflopPayoff;
  /**
   * Utility of every seat when opener k folds (the value of the sub-game of opener k + 1, or the BB walk after the SB).
   * Default: each seat's utility of k folding with the stacks unchanged by k, exact in chipEV only.
   */
  foldValue?: ArrayLike<number>;
}

/** Vietnamese validation messages of an opener sub-game (the game and the opener k = 0 … n − 2); empty = valid. */
export function preflopOpenerErrors(g: PreflopGame, k: number): string[] {
  const errors = preflopGameErrors(g);
  if (!(Number.isInteger(k) && k >= 0 && k <= g.n - 2)) errors.push('Vị trí người open không hợp lệ');
  return errors;
}

/** The decisions between the opener and one other seat j (PreflopOpenerResult minus `open` and `calls`). */
export type PreflopSeatNode = 'vsJam' | 'vsRaise' | 'vs3bet' | 'vsResponderJam' | 'vs4bet' | 'vs4betRaise' | 'vs5bet'
  | 'vsLimp' | 'vsIso' | 'vsLimpJam' | 'vsLimpRaise';
export const PREFLOP_SEAT_NODES: PreflopSeatNode[] = ['vsJam', 'vsRaise', 'vs3bet', 'vsResponderJam', 'vs4bet', 'vs4betRaise', 'vs5bet', 'vsLimp', 'vsIso', 'vsLimpJam', 'vsLimpRaise'];

/**
 * The decisions after opener k raised and seat c cold-called, by the seat i behind c who acts next ([c][i]):
 *   vsCall: i facing the open and the call (fold / call, BB only / raise = squeeze / allin);
 *   vsSqueeze: k facing i's squeeze (fold / call / allin); callVsSqueeze: c, after k folded (the same);
 *   callVsCalled / callVsBackJam: c, after k called the squeeze / went all-in over it (fold / call);
 *   squeezeVsJam / squeezeVsCallJam / squeezeVsBoth: i facing the all-in of k / of c / of k that c called (fold / call);
 *   vsSqueezeJam: k facing i's all-in (fold / call); callVsSqueezeJam / callVsJamCalled: c, after k folded / called.
 * And after opener k raised and seat c 3-bet or jammed, by the seat i behind him:
 *   cold3bet: i facing the open and the 3-bet (fold / allin); vsCold4bet: k facing i's all-in (fold / call);
 *   threeBetVsCold / threeBetVsBoth: c, after k folded / called;
 *   coldJam: i facing the open and the all-in (fold / call); vsColdCall: k facing both.
 */
export const PREFLOP_CALL_NODES = [
  'vsCall', 'vsSqueeze', 'callVsSqueeze', 'callVsCalled', 'callVsBackJam', 'squeezeVsJam', 'squeezeVsCallJam', 'squeezeVsBoth', 'vsSqueezeJam', 'callVsSqueezeJam', 'callVsJamCalled',
  'cold3bet', 'vsCold4bet', 'threeBetVsCold', 'threeBetVsBoth', 'coldJam', 'vsColdCall',
] as const;
export type PreflopCallNode = (typeof PREFLOP_CALL_NODES)[number];
export type PreflopCallNodes<T> = Record<PreflopCallNode, (T | null)[][]>;
/** `f(key, c, i)` for every pair of seats. */
export const mapCallNodes = <T>(n: number, f: (key: PreflopCallNode, c: number, i: number) => T | null): PreflopCallNodes<T> =>
  Object.fromEntries(PREFLOP_CALL_NODES.map((key) => [key, Array.from({ length: n }, (_, c) => Array.from({ length: n }, (_, i) => f(key, c, i)))])) as PreflopCallNodes<T>;

/**
 * A strategy profile of an opener sub-game in the result's layout: per decision, one row per action (in the result's
 * action order), 169 classes each; null where the game has no such decision.
 */
export type PreflopProfile = { open: ArrayLike<number>[]; calls: PreflopCallNodes<ArrayLike<number>[]>; extra?: Record<string, ArrayLike<number>[]> } & Record<PreflopSeatNode, (ArrayLike<number>[] | null)[]>;
/** Per decision: 1 = the class's row is unreached (not stored); null = every row is given. */
export type PreflopUnreached = Record<PreflopSeatNode, (Uint8Array | null)[]> & { calls: PreflopCallNodes<Uint8Array> };

/**
 * Own reach (probability of the class's own earlier actions) below which a later decision's published strategy is the
 * best response (QA dogfood 2026-12-10 P-1): the average there still carries the first, uniform iterations. One grid
 * quantization step (1/200), so the shipped grid and a live solve publish the same rows.
 */
export const PREFLOP_REACH_EPS = 0.005;
/**
 * QA P3-1b P-3: own reach below which the EVs SHOWN for an earlier action use the best continuation (the published
 * strategy of those rows is unchanged). Applied by live solves and the grid alike.
 */
export const PREFLOP_DISPLAY_EPS = 0.02;
/**
 * QA P3-1b P-4: a published frequency below PREFLOP_SLIVER_FREQ on an action more than PREFLOP_SLIVER_EV bb below the
 * row's best is convergence residue ("jams AQo 0.5% at −0.37bb"), set to 0 by the solver unless that raises the
 * exploitability.
 */
export const PREFLOP_SLIVER_FREQ = 0.01;
export const PREFLOP_SLIVER_EV = 0.05;
/** Purification passes at most (a cut moves the other rows' EVs, which can expose further slivers). */
const PURIFY_PASSES = 3;

export const nodeKey = (key: string, j?: number, i?: number) => (j === undefined ? key : i === undefined ? `${key}:${j}` : `${key}:${j}:${i}`);

/**
 * How often the stacks go in after a called pot: surely at spr 0, 1 − spr / COMMIT_SPR while shallow, a few percent when deep. On chips measured with our
 * postflop solver (9.4 % at spr 2.9, 8.5 % at 3.7, 5.6 % at 6.2), under ICM about half of that. Only for the spread of the results: who wins a bounty then is pairBust's.
 */
const COMMIT_SPR = 2.5;
const stacksIn = (spr: number, icm: boolean) => Math.max(1 - spr / COMMIT_SPR, (icm ? 0.2 : 0.4) / (1 + spr));

/**
 * Share of a bounty won after the flop (pairBust) that counts from spr 1 on; with nothing left behind it is an all-in and counts in full. Counted in full, everybody plays far too many hands (UTG+1 opens 30 % and the SB defends 77 %
 * where GTO Wizard has 22 % and 26 %): the call values here are nearly flat around the edge of a range, and our opponents do not fight back after the
 * flop against somebody who plays for their head. These two values bring the opens to GTO Wizard's published PKO figures (docs/PREFLOP.md §12, qa/scripts/pko-published.mts).
 */
const BOUNTY_COUNTS = 0.5;
const bountyCounts = (spr: number) => Math.max(BOUNTY_COUNTS, 1 - (1 - BOUNTY_COUNTS) * spr);
/** With a third player in the pot (set with the value above; flats with players behind stay wider than published ones in the SB). */
const BUST_THREE = 0.2;

/** Opener k's sub-game as a tree, and what is needed to read its result; without the equities (`m`) only its decisions. */
function subgame(m: TieEquityMatrix | null, g: PreflopGame, k: number, opts: PreflopSubgameOptions = {}) {
  const errors = preflopOpenerErrors(g, k);
  if (errors.length) throw new Error(errors.join('; '));
  const n = g.n, bb = n - 1, mg = multiGame(g), pg = posts(mg), { live, blind, ante } = pg;
  const sz = preflopSizes(g, k, pg);
  const pay = opts.payoff ?? CHIP_EV_PAYOFF, linear = pay.linear;
  const antes = ante.reduce((a, b) => a + b, 0);
  /** Own stacks: short all-ins are matched, not shoved over, and the seats behind the first caller still act. */
  const own = g.stacks !== undefined;
  const tree = new PreflopTree(m ? pairWeights(m) : new Float64Array(0), linear, !m);

  /** Final stacks when the players put in `inv` (blinds included) and `winner` takes it all. */
  const taken = (inv: number[], winner: number) => {
    const out = live.map((s, p) => s - inv[p]);
    out[winner] += inv.reduce((a, b) => a + b, antes);
    return out;
  };
  const invest = (inv: number[], ...puts: [seat: number, to: number][]) => { const out = inv.slice(); for (const [p, x] of puts) out[p] = x; return out; };
  const steal = (s: TreeState, inv: number[], w: number) => tree.end(s, { win: [pay.util(taken(inv, w))], tie: null }, () => pairEquity(m!));
  /**
   * The chips in the middle are shown down between `ps`: `put` is what everyone put in. Each layer of the pot goes to the first
   * player of `rank` who paid it in full; what nobody else covers goes back.
   */
  const settle = (put: readonly number[], ps: readonly number[], rank: readonly number[], paid: (p: number) => boolean = () => true) => {
    const st = live.map((s, p) => s - put[p]), levels = [...new Set(ps.map((p) => put[p]))].sort((x, y) => x - y);
    let from = 0;
    levels.forEach((to, i) => {
      const w = rank.find((p) => put[p] >= to)!;
      st[w] += put.reduce((sum, x) => sum + Math.max(0, Math.min(x, to) - from), i === 0 ? antes : 0);
      from = to;
    });
    put.forEach((x, p) => { st[p] += Math.max(0, x - from); });
    const busts = ps.filter((p) => st[p] <= 1e-9 && paid(p));
    if (!busts.length) return pay.util(st);
    // A bounty goes to the player who took the last chips of the one that is out.
    const base = busts.length > 1 ? pay.util(st) : null, by = (p: number) => rank.find((q) => put[q] >= put[p])!;
    const one = pay.util(st, by(busts[0]), busts[0]);
    if (base) for (const p of busts.slice(1)) { const u = pay.util(st, by(p), p); for (let i = 0; i < one.length; i++) one[i] += u[i] - base[i]; }
    return one;
  };
  /** The all-in of `ps`, called: utilities per winner of the main pot; a side pot he is not in goes to either of the others (`side`). */
  const allInPay = (inv: number[], ps: number[], to?: (p: number) => number, paid?: (p: number) => boolean) => {
    let side: Payout['side'];
    // Equal stacks: the big blind's ante makes his 1bb shorter; that side pot is left out (as in the shipped grid).
    const E = Math.min(...ps.map((p) => live[p]));
    to ??= g.stacks ? (p) => live[p] : () => E;
    const all = invest(inv, ...ps.map((p) => [p, to!(p)] as [number, number]));
    const win = ps.map((w, short) => {
      const rest = ps.filter((p) => p !== w), u = settle(all, ps, [w, ...rest], paid);
      if (rest.length < 2 || all[w] >= Math.min(all[rest[0]], all[rest[1]])) return u;
      const v = settle(all, ps, [w, rest[1], rest[0]], paid);
      if (own) side = { short, win: [u, v] };
      return u.map((x, i) => (x + v[i]) / 2);
    });
    return { all, win, side };
  };
  /** `cap`: the biggest all-in. With own stacks a caller matches it, no more: what he has left stays behind (no side betting). */
  const showdown = (s: TreeState, inv: number[], cap = Infinity) => {
    const ps = s.live.map((e) => e.node.seat);
    if (own) {
      // Two players with chips left play on for them beside the all-in.
      const matched = invest(inv, ...ps.map((p): [number, number] => [p, Math.max(inv[p], Math.min(live[p], cap))])), deep = ps.filter((p) => live[p] - matched[p] > 1e-9);
      if (deep.length > 1) return flop(s, matched, deep.includes(k) ? k : deep[deep.length - 1]);
    }
    const { all, win, side } = allInPay(inv, ps, own ? (p) => Math.max(inv[p], Math.min(live[p], cap)) : undefined);
    // Ties matter to non-linear payoffs only, between two players.
    const split = () => {
      const E = Math.min(...ps.map((p) => all[p])), even = all.map((x) => Math.min(x, E)), st = live.map((x, p) => x - even[p]), pot = even.reduce((a, b) => a + b, antes);
      for (const p of ps) st[p] += pot / ps.length;
      return pay.util(st);
    };
    tree.end(s, { win, tie: linear ? null : split(), side }, () => pairEquity(m!), linear ? null : pairTies(m!));
  };
  /**
   * A pot played after the flop. Non-linear payoffs also need its spread: with weight φ the chips behind go in, each player
   * winning the all-in pot with the probability that gives him the same mean chips as his share (QA B-44b P-1).
   */
  const flop = (s: TreeState, inv: number[], raiser: number | null) => {
    const ps = s.live.map((e) => e.node.seat), pot = inv.reduce((a, b) => a + b, antes);
    // Own stacks: beside somebody who is all-in the others play on; his cards only meet theirs at the showdown.
    const deep = own ? ps.filter((p) => live[p] - inv[p] > 1e-9) : ps, beside = deep.length < ps.length;
    const behind = Math.min(...deep.map((p) => live[p] - inv[p])), spr = behind / pot;
    const now = beside ? allInPay(inv, ps, (p) => inv[p]) : null;
    let win = now ? now.win : ps.map((w) => pay.util(taken(inv, w))), side = now?.side;
    const phi = stacksIn(spr, !!pay.icm) / (deep.length - 1);
    if (!linear && phi > 0) {
      const ai = allInPay(inv, ps, (p) => inv[p] + (deep.includes(p) ? behind : 0), (p) => !deep.includes(p));
      // `now`: what is in the middle for the winner. Somebody already all-in keeps the pot he wins, whatever the others do beside him (QA B-129 P-1).
      const mix = (u: Float64Array, a: Float64Array, either: Float64Array[], now: number) => u.map((x, p) => (1 - phi) * x + phi * ((now * a[p] + behind * either.reduce((sum, v) => sum + v[p], 0)) / (now + deep.length * behind)));
      const both = ai.win.filter((_, q) => deep.includes(ps[q]));
      win = win.map((u, w) => (deep.includes(ps[w]) ? mix(u, ai.win[w], both, pot) : u.map((x, p) => (1 - phi) * x + phi * ai.win[w][p])));
      if (side && ai.side) {
        const main = inv.reduce((a, x) => a + Math.min(x, inv[ps[side!.short]]), antes), [x, y] = ai.side.win;
        side = { short: side.short, win: [mix(side.win[0], x, ai.side.win, pot - main), mix(side.win[1], y, ai.side.win, pot - main)] };
      }
    }
    // The bounties of this pot: who covers whom, and how often his hand takes the other's last chips.
    const left = (p: number) => live[p] - inv[p], pair = ps.length > 2 ? BUST_THREE : 1, between = (a: number, b: number) => Math.min(left(a), left(b)) / pot;
    const prize = pay.bounty && m ? {
      worth: ps.map((w) => ps.map((l) => (l !== w && deep.includes(w) && deep.includes(l) && left(l) <= left(w) + 1e-9 ? pay.bounty!(l) * pair * bountyCounts(between(w, l)) : 0))),
      tables: ps.map((w) => ps.map((l) => pairBust(m, between(w, l)))),
    } : undefined;
    tree.end(s, { win, tie: null, side, prize }, (hero, opp) => {
      if (beside && !(deep.includes(hero) && deep.includes(opp))) return pairEquity(m!);
      const ip = inPosition(n, opp, hero);
      // Two callers of a third player's raise: valued as if the one in position had raised.
      const kind = raiser === null ? 'limped' : (hero === raiser && !ip) || (opp === raiser && ip) ? 'oopRaised' : 'ipRaised';
      // Own stacks: two deep players beside a third with little left play for what they have.
      const deepSpr = own ? Math.min(live[hero] - inv[hero], live[opp] - inv[opp]) / pot : spr;
      return (ps.length > 2 ? pairShare3 : pairShare)(m!, deepSpr, ip, kind, g.realization);
    });
  };
  /** The blind took his last chips: he is in every pot, whatever happens. */
  const allIn = (seat: number) => own && live[seat] <= blind[seat] + 1e-9;
  /** The answer to an all-in: fold (`by` takes the pot) or call. */
  const answer = (s: TreeState, seat: number, key: string, inv: number[], by: number, folded: (s: TreeState) => void = (f) => steal(f, inv, by)) => {
    tree.act(s, seat, key, allIn(seat) ? ['call'] : ['fold', 'call'], [0, 0], (a, t) => (a === 'fold' ? folded(t) : showdown(t, inv, live[by])));
  };
  const acts = (...list: [PfAction, number | null | false][]) => {
    const on = list.filter((x): x is [PfAction, number] => x[1] !== null && x[1] !== false);
    return [on.map((x) => x[0]), on.map((x) => x[1])] as const;
  };

  const { open, threeBet, fourBet, squeeze, iso } = sz;
  /** Seat p has the chips to call `to` and play on. */
  const calls = (p: number, to: number) => live[p] >= CALL_ROOM * to;
  /** Opener k jammed: the seats from j on. */
  const vsJam = (s: TreeState, j: number, inv: number[]) => {
    if (j === n) return steal(s, inv, k);
    if (!own) return answer(s, j, nodeKey('vsJam', j), inv, k, (f) => vsJam(f, j + 1, inv));
    // Somebody behind can still come in: then a bigger stack may also re-shove to keep him out.
    const [actions, sizes] = overJam(j, live[k], j + 1);
    tree.act(s, j, nodeKey('vsJam', j), actions, sizes, (a, t) => {
      if (a === 'fold') return vsJam(t, j + 1, inv);
      if (a === 'allin') return overcall(t, 'vsReJam', j, j + 1, inv, live[j]);
      afterCall(t, j, j + 1, inv);
    });
  };
  const overJam = (p: number, jam: number, from: number) => {
    const more = live.slice(from).some((x) => x > jam) && live[p] > jam * RESHOVE_ROOM;
    return allIn(p) ? acts(['call', 0]) : acts(['fold', 0], ['call', 0], ['allin', more && live[p]]);
  };
  /** Opener k jammed and seat c called him: the seats from i on may come in too (one of them), or shove over both. */
  const afterCall = (s: TreeState, c: number, i: number, inv: number[]) => {
    if (i === n) return showdown(s, inv, live[k]);
    const [actions, sizes] = live[c] > live[k] ? overJam(i, live[k], c) : overJam(i, live[k], n);
    tree.act(s, i, nodeKey('vsJamCall', c, i), actions, sizes, (a, t) => {
      if (a === 'fold') return afterCall(t, c, i + 1, inv);
      if (a === 'call') return showdown(t, inv, live[k]);
      const matched = invest(inv, [c, Math.min(live[c], live[k])]);
      tree.act(t, c, nodeKey('callVsReJam', c, i), ['fold', 'call'], [0, 0], (_b, u) => showdown(u, matched, live[i]));
    });
  };
  /** Two are all-in, the bigger one for `cap`: one more of the seats from i on may call. */
  const overcall = (s: TreeState, key: string, c: number, i: number, inv: number[], cap: number) => {
    if (i === n) return showdown(s, inv, cap);
    tree.act(s, i, nodeKey(key, c, i), allIn(i) ? ['call'] : ['fold', 'call'], [0, 0], (a, t) => (a === 'fold' ? overcall(t, key, c, i + 1, inv, cap) : showdown(t, inv, cap)));
  };
  /** Opener k raised: the seats from j on. */
  const vsRaise = (s: TreeState, j: number, inv: number[]) => {
    if (j === n) return steal(s, inv, k);
    const x = threeBet[j], [actions, sizes] = acts(['fold', allIn(j) ? null : 0], ['call', (j === bb || g.flats !== 'bb') && calls(j, open) && calls(k, open) && 0], ['raise', x], ['allin', live[j]]);
    tree.act(s, j, nodeKey('vsRaise', j), actions, sizes, (a, t) => {
      if (a === 'fold') return vsRaise(t, j + 1, inv);
      if (a === 'call') return j === bb ? flop(t, invest(inv, [j, open]), k) : vsCall(t, j, invest(inv, [j, open]));
      if (a === 'allin') return coldJam(t, j, j + 1, inv);
      cold3bet(t, j, invest(inv, [j, x!]));
    });
  };
  /** Seat j jammed over the open: the seats from i on, then the opener. */
  const coldJam = (s: TreeState, j: number, i: number, inv: number[]) => {
    if (i === n) return live[j] <= inv[k] ? showdown(s, inv) : answer(s, k, nodeKey('vsResponderJam', j), inv, j);
    const [actions, sizes] = own && live[k] > live[j] ? overJam(i, live[j], k) : [allIn(i) ? ['call' as const] : ['fold' as const, 'call' as const], [0, 0]];
    tree.act(s, i, nodeKey('coldJam', j, i), actions, sizes, (a, t) => {
      if (a === 'fold') return coldJam(t, j, i + 1, inv);
      if (a === 'allin') { tree.act(t, k, nodeKey('vsColdReJam', j, i), ['fold', 'call'], [0, 0], (_b, u) => showdown(u, inv, live[i])); return; }
      // The opener's raise already covers the all-in: nothing to decide.
      if (own && live[j] <= inv[k]) return showdown(t, inv, inv[k]);
      tree.act(t, k, nodeKey('vsColdCall', j, i), ['fold', 'call'], [0, 0], (_b, u) => showdown(u, inv, live[j]));
    });
  };
  /**
   * The q-th seat to answer seat c's call or raise to `to` (n: nobody left). Own stacks: who is all-in for no more than that comes last. He changes
   * nothing for the others, and with three players at most in a pot his all-in in turn would shut the deep seats behind him out (QA R5-2).
   * When one of them comes in first, he is taken to have folded.
   */
  const behindSeat = (c: number, to: number, q: number): number => {
    if (!own) return Math.min(c + 1 + q, n);
    const seats = live.map((_, p) => p).filter((p) => p > c);
    return [...seats.filter((p) => live[p] > to), ...seats.filter((p) => live[p] <= to)][q] ?? n;
  };
  /** Seat j 3-bet: the seats behind him from the q-th on, then the opener. */
  const cold3bet = (s: TreeState, j: number, inv: number[], q = 0) => {
    const i = behindSeat(j, inv[j], q);
    if (i === n) return vs3bet(s, j, inv);
    tree.act(s, i, nodeKey('cold3bet', j, i), allIn(i) ? ['allin'] : ['fold', 'allin'], allIn(i) ? [live[i]] : [0, live[i]], (a, t) => {
      if (a === 'fold') return cold3bet(t, j, inv, q + 1);
      // An all-in for no more than the 3-bet: the opener answers the 3-bet, the 3-bettor has nothing to add.
      if (own && live[i] <= inv[j]) return vs3bet(t, j, invest(inv, [i, live[i]]), `+${i}`);
      tree.act(t, k, nodeKey('vsCold4bet', j, i), ['fold', 'call'], [0, 0], (b, u) => (b === 'call'
        ? tree.act(u, j, nodeKey('threeBetVsBoth', j, i), ['fold', 'call'], [0, 0], (_c, v) => showdown(v, inv, live[i])) : answer(u, j, nodeKey('threeBetVsCold', j, i), inv, i)));
    });
  };
  /** `beside`: the seat all-in for no more than the 3-bet ("+i"): it stays in, whatever the two do. */
  const vs3bet = (s: TreeState, j: number, inv: number[], beside = '') => {
    /** The other one folded to `by`, whose bet matched at least what he put in: all of that stays in the pot. */
    const alone = (t: TreeState, put: number[], by: number) => (t.live.length > 1 ? showdown(t, invest(put, [by, Math.max(put[k], put[j])]), 0) : steal(t, put, by));
    const y = fourBet[j], [actions, sizes] = acts(['fold', 0], ['call', 0], ['raise', y], ['allin', live[k]]);
    tree.act(s, k, nodeKey(`vs3bet${beside}`, j), actions, sizes, (a, t) => {
      if (a === 'fold') return alone(t, inv, j);
      if (a === 'call') return flop(t, invest(inv, [k, threeBet[j]!]), j);
      if (a === 'allin') return answer(t, j, nodeKey(`vs4bet${beside}`, j), inv, k, (f) => alone(f, inv, k));
      const inv4 = invest(inv, [k, y!]);
      tree.act(t, j, nodeKey(`vs4betRaise${beside}`, j), ['fold', 'call', 'allin'], [0, 0, live[j]], (b, u) => {
        if (b === 'fold') return alone(u, inv4, k);
        if (b === 'call') return flop(u, invest(inv4, [j, y!]), k);
        answer(u, k, nodeKey(`vs5bet${beside}`, j), inv4, j, (f) => alone(f, inv4, j));
      });
    });
  };
  /** Seat c cold-called: the seats behind him, from the q-th on. */
  const vsCall = (s: TreeState, c: number, inv: number[], q = 0) => {
    const i = behindSeat(c, open, q);
    if (i === n) return flop(s, inv, k);
    const z = squeeze[c][i], [actions, sizes] = acts(['fold', allIn(i) ? null : 0], ['call', i === bb && calls(i, open) && 0], ['raise', z], ['allin', live[i]]);
    const id = (key: PreflopCallNode) => nodeKey(key, c, i);
    const call = (u: TreeState, seat: number, key: PreflopCallNode, no: (v: TreeState) => void, yes: (v: TreeState) => void) =>
      tree.act(u, seat, id(key), ['fold', 'call'], [0, 0], (b, v) => (b === 'fold' ? no(v) : yes(v)));
    tree.act(s, i, id('vsCall'), actions, sizes, (a, t) => {
      if (a === 'fold') return vsCall(t, c, inv, q + 1);
      if (a === 'call') return flop(t, invest(inv, [i, open]), k);
      const invZ = invest(inv, [i, z!]);
      if (a === 'allin') {
        // An all-in for no more than the open: both have already matched it.
        if (own && live[i] <= open) return showdown(t, inv, open);
        call(t, k, 'vsSqueezeJam', (u) => call(u, c, 'callVsSqueezeJam', (v) => steal(v, inv, i), (v) => showdown(v, inv, live[i])), (u) => call(u, c, 'callVsJamCalled', (v) => showdown(v, inv, live[i]), (v) => showdown(v, inv, live[i])));
        return;
      }
      /** The squeezer against the all-in of the opener or of the caller. */
      const last = (u: TreeState, key: PreflopCallNode, by: number) => call(u, i, key, (v) => (v.live.length > 1 ? showdown(v, invZ, live[by]) : steal(v, invZ, by)), (v) => showdown(v, invZ, live[by]));
      const back = (['fold', 'call', 'allin'] as PfAction[]);
      tree.act(t, k, id('vsSqueeze'), back, [0, 0, live[k]], (b, u) => {
        if (b === 'call' && !calls(c, z! / 1.5)) return call(u, c, 'callVsCalled', (v) => flop(v, invest(invZ, [k, z!]), i), (v) => showdown(v, invest(invZ, [k, z!]), z!));
        if (b === 'call') return call(u, c, 'callVsCalled', (v) => flop(v, invest(invZ, [k, z!]), i), (v) => flop(v, invest(invZ, [k, z!], [c, z!]), i));
        if (b === 'allin') return call(u, c, 'callVsBackJam', (v) => last(v, 'squeezeVsJam', k), (v) => last(v, 'squeezeVsBoth', k));
        const flat = calls(c, z! / 1.5);
        tree.act(u, c, id('callVsSqueeze'), flat ? back : ['fold', 'allin'], flat ? [0, 0, live[c]] : [0, live[c]], (d, v) => {
          if (d === 'fold') return steal(v, invZ, i);
          if (d === 'call') return flop(v, invest(invZ, [c, z!]), i);
          last(v, 'squeezeVsCallJam', c);
        });
      });
    });
  };
  /** The SB limped: only the BB is left. */
  const vsLimp = (s: TreeState, inv: number[]) => {
    const j = bb, [actions, sizes] = acts(['call', 0], ['raise', iso], ['allin', !allIn(j) && live[j]]);
    tree.act(s, j, nodeKey('vsLimp', j), actions, sizes, (a, t) => {
      if (a === 'call') return allIn(j) ? showdown(t, inv, 0) : flop(t, inv, null);
      if (a === 'allin') return answer(t, k, nodeKey('vsLimpJam', j), inv, j);
      const invI = invest(inv, [j, iso!]);
      tree.act(t, k, nodeKey('vsIso', j), ['fold', 'call', 'allin'], [0, 0, live[k]], (b, u) => {
        if (b === 'fold') return steal(u, invI, j);
        if (b === 'call') return flop(u, invest(invI, [k, iso!]), j);
        answer(u, j, nodeKey('vsLimpRaise', j), invI, k);
      });
    });
  };
  const [actions, sizes] = acts(['fold', 0], ['call', hasLimp(g, k) && 1], ['raise', g.allowRaise !== false && (!g.stacks || live[k] >= SMALL_OPEN_ROOM * open) && open], ['allin', live[k]]);
  tree.act(tree.start, k, 'open', actions, sizes, (a, t) => {
    if (a === 'call') vsLimp(t, invest(blind, [k, 1]));
    if (a === 'raise') vsRaise(t, k + 1, invest(blind, [k, open]));
    if (a === 'allin') vsJam(t, k + 1, blind);
  });

  const byKey = new Map(tree.decisions.map((d) => [d.key, d]));
  const node = (key: string, j?: number, i?: number): Decision | null => byKey.get(nodeKey(key, j, i)) ?? null;
  /** The result layout with `f` of every decision the tree has. */
  const layout = <T>(f: (d: Decision) => T) => {
    const at = (key: string, j?: number, i?: number) => { const d = node(key, j, i); return d ? f(d) : null; };
    const out = { open: at('open')! } as { open: T; calls: PreflopCallNodes<T>; extra?: Record<string, T> } & Record<PreflopSeatNode, (T | null)[]>;
    for (const key of PREFLOP_SEAT_NODES) out[key] = Array.from({ length: n }, (_, j) => at(key, j));
    out.calls = mapCallNodes(n, at);
    if (own) out.extra = Object.fromEntries(tree.decisions.filter((d) => OWN_STACK_NODES.includes(d.key.split(':')[0]) || d.key.includes('+')).map((d) => [d.key, f(d)]));
    return out;
  };
  /** `f(d, row)` for every decision `rows` has an entry for (the result layout). */
  const each = <T>(rows: { open?: T; calls: PreflopCallNodes<T>; extra?: Record<string, T> } & Record<PreflopSeatNode, (T | null)[]>, f: (d: Decision, row: T) => void) => {
    const go = (row: T | null | undefined, key: string, j?: number, i?: number) => { const d = row ? node(key, j, i) : null; if (d) f(d, row!); };
    go(rows.open, 'open');
    for (const key of PREFLOP_SEAT_NODES) rows[key].forEach((row, j) => go(row, key, j));
    for (const key of PREFLOP_CALL_NODES) rows.calls[key].forEach((list, c) => list.forEach((row, i) => go(row, key, c, i)));
    for (const key in rows.extra) go(rows.extra[key], key);
  };

  const foldK = opts.foldValue ? opts.foldValue[k] : pay.util(live.map((s, p) => s - blind[p]))[k];
  const anyone = () => true, opener = (d: Decision) => d.seat === k, others = (d: Decision) => d.seat !== k;
  /** Masses and values of the average profile. */
  const evaluate = (fill?: (d: Decision, h: number) => boolean) => { tree.forward('avg', anyone); tree.values('avg', anyone, foldK, fill); };
  /** Best responses on the rows whose own reach is below PREFLOP_REACH_EPS and on those marked in `extra`. */
  const publishBestResponses = (extra?: Map<Decision, Uint8Array>) => evaluate((d, h) => (d.prev !== null && d.prev.r[h] < PREFLOP_REACH_EPS) || extra?.get(d)?.[h] === 1);

  /**
   * QA P3-1b P-4: sets to 0 every published frequency in (0, PREFLOP_SLIVER_FREQ) on an action more than PREFLOP_SLIVER_EV
   * below the row's best, then publishes the best responses again. Kept only when the exploitability does not rise above the target.
   */
  const purify = (expl: number, target: number): number => {
    for (let pass = 0; pass < PURIFY_PASSES; pass++) {
      const snap = tree.decisions.map((d) => d.avg.map((a) => a.slice()));
      let changed = false;
      for (const d of tree.decisions) {
        const ev = tree.evs(d);
        for (let h = 0; h < N; h++) {
          const best = Math.max(...ev.map((e) => e[h])), cut = d.avg.filter((f, a) => f[h] > 0 && f[h] < PREFLOP_SLIVER_FREQ && ev[a][h] < best - PREFLOP_SLIVER_EV);
          if (!cut.length) continue;
          changed = true;
          for (const f of cut) f[h] = 0;
          const sum = d.avg.reduce((s, f) => s + f[h], 0);
          for (const f of d.avg) f[h] /= sum;
        }
      }
      if (!changed) break;
      publishBestResponses();
      evaluate();
      const e = tree.gain();
      if (e > Math.max(expl, target)) {
        tree.decisions.forEach((d, i) => d.avg.forEach((a, x) => a.set(snap[i][x])));
        evaluate();
        break;
      }
      expl = e;
    }
    return expl;
  };

  /**
   * The result of the average profile (`evaluate` must have run last). The EVs shown for an action use the best later play
   * for the classes that take it less than PREFLOP_DISPLAY_EPS (QA P3-1b P-3), everyone else's play unchanged.
   */
  const result = (exploitability: number, iterations: number, target: number, converged: boolean): PreflopOpenerResult => {
    const freq = new Map(tree.decisions.map((d) => [d, d.avg.map((a) => a.slice())]));
    tree.values('avg', anyone, foldK, (d, h) => d.prev !== null && d.prev.r[h] < PREFLOP_DISPLAY_EPS);
    const nodes = layout((d): PreflopNodeSolution => ({ actions: d.actions.slice(), sizes: d.sizes.slice(), freq: freq.get(d)!, ev: tree.evs(d) }));
    for (const [d, f] of freq) d.avg.forEach((a, i) => a.set(f[i]));
    return { n, k, labels: positionLabels(n), stackBb: g.stackBb, ...(g.stacks ? { stacks: g.stacks } : {}), ...nodes, exploitability, iterations, converged, target };
  };
  /** The decisions alone: actions and sizes, no strategy. */
  const shape = (): PreflopOpenerResult => ({
    n, k, labels: positionLabels(n), stackBb: g.stackBb, ...(g.stacks ? { stacks: g.stacks } : {}), ...layout((d): PreflopNodeSolution => ({ actions: d.actions, sizes: d.sizes, freq: [], ev: [] })),
    exploitability: Infinity, iterations: 0, converged: false, target: 0,
  });
  return { tree, each, evaluate, publishBestResponses, purify, result, shape, foldK, opener, others };
}

/** What opener k's sub-game offers at every decision, in the layout of a result: known at once, before anything is solved. */
export const preflopShape = (g: PreflopGame, k: number): PreflopOpenerResult => subgame(null, g, k).shape();

/**
 * Solves the sub-game "folded to k" (k = 0 … n − 2). Deterministic (no sampling). Throws an Error with the Vietnamese
 * messages of preflopGameErrors on invalid input. Alternating updates: the opener against the others' play, then the
 * others against his new one. The average weighs iteration t by t^`averaging`: 2 needs about two thirds of the
 * iterations of 1, with which the shipped grid was built (preflopGridBuild.ts).
 */
export function solvePreflopOpener(
  m: TieEquityMatrix, g: PreflopGame, k: number,
  opts: { target?: number; maxIterations?: number; averaging?: number; onProgress?: (it: number, cap: number, expl: number) => void } & PreflopSubgameOptions = {},
): PreflopOpenerResult {
  const { tree, foldK, evaluate, publishBestResponses, purify, result, opener, others } = subgame(m, g, k, opts);
  const target = opts.target ?? PREFLOP_TARGET, cap = opts.maxIterations ?? PREFLOP_MAX_ITERATIONS;
  const power = opts.averaging ?? 2, atLeast = opts.target === undefined || opts.target === PREFLOP_WAITING_TARGET ? Math.min(MIN_ITERATIONS, cap) : 0;
  let expl = Infinity, t = 1;
  tree.forward('cur', opener);
  for (; t <= cap; t++) {
    tree.forward('cur', others);
    tree.values('cur', opener, foldK);
    tree.step(opener, t ** power);
    tree.forward('cur', opener);
    tree.values('cur', others, foldK);
    tree.step(others, t ** power);
    if (t < atLeast) { if (t % CHECK_EVERY === 0) opts.onProgress?.(t, cap, Infinity); continue; }
    if (t % CHECK_EVERY === 0 || t === cap) {
      tree.average();
      evaluate();
      expl = tree.gain();
      opts.onProgress?.(t, cap, expl);
      if (expl <= target) break;
      tree.forward('cur', opener);
    }
  }
  if (cap < 1) { tree.average(); evaluate(); }
  publishBestResponses();
  evaluate();
  expl = purify(tree.gain(), target);
  // The best responses put at unreached decisions can lift a value that had just met the target by a hair (0.0010018 for 0.001).
  return result(expl, Math.max(0, Math.min(t, cap)), target, expl <= target * 1.1);
}

/** Opener k's sub-game with `profile` as its average strategy (decisions the profile does not give stay uniform). */
function profileSubgame(m: TieEquityMatrix, g: PreflopGame, k: number, profile: PreflopProfile, opts: PreflopSubgameOptions) {
  const sg = subgame(m, g, k, opts);
  for (const d of sg.tree.decisions) d.avg.forEach((a, i) => a.set(d.cur[i]));
  sg.each<ArrayLike<number>[]>(profile, (d, rows) => {
    if (rows.length !== d.actions.length) throw new Error('profile: wrong action count');
    rows.forEach((row, a) => d.avg[a].set(row));
  });
  return sg;
}

/**
 * The EVs and exploitability of a given strategy profile of opener k's sub-game (the shipped grid, PREFLOP.md §8.4),
 * through the solver's own code. Rows marked in `unreached` (classes that never come to the decision), and every row
 * below PREFLOP_REACH_EPS own reach, first become the best response there. `iterations` / `target` are reported as given
 * (the grid header's); converged means the profile is within PREFLOP_TARGET.
 */
export function evaluatePreflopProfile(
  m: TieEquityMatrix, g: PreflopGame, k: number, profile: PreflopProfile, unreached: PreflopUnreached | null,
  meta: { iterations: number; target: number }, opts: PreflopSubgameOptions = {},
): PreflopOpenerResult {
  const sg = profileSubgame(m, g, k, profile, opts), extra = new Map<Decision, Uint8Array>();
  if (unreached) sg.each<Uint8Array>(unreached, (d, rows) => extra.set(d, rows));
  sg.publishBestResponses(extra);
  sg.evaluate();
  const expl = sg.tree.gain();
  return sg.result(expl, meta.iterations, meta.target, expl <= PREFLOP_TARGET);
}

/** A result's strategies as a profile (the result's layout is the profile's). */
export function resultProfile(res: PreflopOpenerResult): PreflopProfile {
  const rows = (s: PreflopNodeSolution | null) => s && s.freq;
  const out = { open: res.open.freq, calls: mapCallNodes(res.n, (key, c, i) => rows(res.calls[key][c][i])) } as unknown as PreflopProfile;
  for (const key of PREFLOP_SEAT_NODES) out[key] = res[key].map(rows);
  if (res.extra) out.extra = Object.fromEntries(Object.entries(res.extra).map(([key, s]) => [key, s.freq]));
  return out;
}

/**
 * Every seat's value of reaching opener k's sub-game (folded to k) when it is played with `profile`: the fold value of
 * opener k − 1 in a backward ICM solve. `opts.foldValue`: the value of k folding (the sub-game of k + 1, or
 * preflopWalkValue after the SB).
 */
export function preflopSeatValues(m: TieEquityMatrix, g: PreflopGame, k: number, profile: PreflopProfile, opts: PreflopSubgameOptions & { foldValue: ArrayLike<number> }): Float64Array {
  const sg = profileSubgame(m, g, k, profile, opts);
  sg.evaluate();
  return sg.tree.seatValues(opts.foldValue);
}

/** Every seat's utility when everyone folds to the BB (the SB's fold value). */
export function preflopWalkValue(g: PreflopGame, payoff: PreflopPayoff = CHIP_EV_PAYOFF): Float64Array {
  const mg = multiGame(g);
  return payoff.util(stealStacks(mg, g.n - 1, posts(mg)));
}
