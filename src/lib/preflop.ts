// Tournament preflop solver (Phase 3, batch 1a; design: docs/PREFLOP.md). chipEV, uniform stacks, one opener sub-game.
//
// Tree for opener k ("folded to k", PREFLOP.md §1.3):
//   k: fold | raise o_k | all-in
//     all-in → responders j = k+1 … n−1 in order: call | fold                        (exact showdown)
//     raise  → responders j in order: fold | call (BB only by default, see PreflopGame.flats) | 3-bet x_kj (when
//              available) | all-in
//         call   → POSTFLOP, single-raised pot (realization model, terminal)
//         3-bet  → k: fold | call (3-bet pot, realization model) | 4-bet y_kj (when available, batch 2 / B-44) | all-in
//             4-bet  → j: fold | call (4-bet pot, realization model) | all-in (5-bet jam) → k: call (exact showdown) | fold
//             all-in → j: call (exact showdown) | fold
//         all-in → k: call (exact showdown) | fold
// SB limp (B-46, §10; `sbLimp`, only when the opener is the SB / the heads-up button): the SB may also complete to 1bb:
//     limp → BB: check (limped pot, realization model) | iso-raise z (when available) | all-in
//         iso    → SB: fold | call (raised pot, realization model) | all-in → BB: call (exact showdown) | fold
//         all-in → SB: call (exact showdown) | fold
// ONE RESPONDER AT MOST (as in the push/fold solver): the first responder who does not fold ends the action, every later
// seat folds. Bias: a cold call would be far too attractive (nobody behind squeezes or overcalls, the blinds become dead
// money split by two players), so by default only the BB may flat; no multiway pots.
//
// chipEV: payoff = final stack in bb. A folded player's final stack is fixed (stack − ante − blind), so the sub-game of
// opener k does not depend on what earlier seats do: each opener is solved on its own (§1.5).
//
// Called pots are not played out: each player gets a share of the pot from the all-in equity adjusted by an
// equity-realization factor (§2.1, constants in REALIZATION). All-in branches are exact (shipped win / tie tables,
// the same chip accounting as pushfoldMulti: posts / showdownStacks / tieStacks / stealStacks).
//
// Card removal between the opener and the active responder only (combo-pair weights of matrixTables); the folded
// players' cards are ignored (as in push/fold).
//
// Solver: CFR+ over the 169 classes, full width, alternating updates (opener, then responders), regret matching+, average strategy weighted by
// t × the player's own reach at the infoset (ownReachAverage). Exploitability (Σ over the sub-game's players of what a
// best response gains, per time the action reaches k — the unit of pushfoldMulti's exploitabilityBySeat) every
// CHECK_EVERY iterations; stops at the target or the iteration cap.
import { HAND_CLASSES } from './hands';
import { lru } from './lru';
import { clamp, isNum } from './num';
import { N_CLASSES } from './pushfold';
import { ChipGame, matrixTables, positionLabels, posts, showdownStacks, stealStacks, tieStacks, TieEquityMatrix } from './chips';
import type { AnteType } from './tournament';

/**
 * Equity-realization model of called pots (PREFLOP.md §2.1). OUR OWN round-number assumptions, not copied from any
 * chart or database; the concept and order of magnitude follow the commonly published ones (equity realization as in
 * W. Tipton, Expert Heads Up No-Limit Hold'em; M. Janda, Applications of No-Limit Hold'em; public training-site
 * articles: weak / dominated hands realize ≈ 40–60% of their equity out of position, coin flips ≈ 100%, strong hands
 * more than their equity; in position better than out of position; suited / paired hands better than offsuit;
 * realization → 100% as the SPR falls). Validation-only sources (docs/SOURCES.md Tier B); calibrated later against real
 * postflop sub-solves (B-49).
 *   pot = 2·I + dead, behind = E − I, spr = behind / pot,
 *   depth = clamp((spr − sprNone) / (sprFull − sprNone), 0, 1),
 *   γ = 1 + depth · (gamma − 1),  ê = e^γ / (e^γ + (1 − e)^γ)   (logit stretch: the hand that is behind realizes less),
 *   r = 1 + depth · (R_role − 1 + δ(hand)),  share_A = ê·r_A / (ê·r_A + (1 − ê)·r_B).
 * Equivalently logit(share_A) = γ·logit(e) + ln(r_A / r_B). A proportional factor alone (gamma 1) left trash hands with
 * ≈ 90% of their equity and the BB defending ≈ 100% vs every open (QA P3-1a P-1); the stretch fixes that.
 * Stack-off at low SPR (batch 2, B-44, PREFLOP.md §9.2): the share above is a share of the CURRENT pot, so the chips
 * behind were never at risk; at SPR ≈ 1 they almost always go in. A called 3-bet / 4-bet pot (in chipEV never a single-raised pot,
 * QA B-44a P-1) is therefore a mixture: with weight
 *   φ = clamp(1 − spr / commitSpr, 0, 1)
 * the hand is played all-in (exact all-in equity on the effective stacks, the excess of a bigger stack returned), with
 * weight 1 − φ the realized share of the current pot. commitSpr 0 switches it off (the batch 1 model). Without it a
 * called 4-bet pot (SPR ≈ 1.4 at 60bb) let the caller risk 9bb for a share of a 32bb pot and never the 45bb behind:
 * value hands jammed instead of 4-betting, and 3-bettors called 4-bets with 57% of their range.
 * Known biases: one number per role (no range advantage, no board coverage), no implied odds beyond the pot share, no
 * playability beyond δ, stack-off as an all-or-nothing mixture. Tests switch the model off with gamma = ip = oop = 1,
 * δ = 0, commitSpr = 0.
 */
export interface RealizationModel {
  gamma: number; ip: number; oop: number; pair: number; suited: number; offsuit: number; sprNone: number; sprFull: number;
  /** SPR at and above which a called pot never stacks off (φ = 0); 0 = no stack-off (batch 1). */
  commitSpr: number;
}
export const REALIZATION: RealizationModel = {
  gamma: 2.3, ip: 1.05, oop: 0.88, pair: 0.02, suited: 0.04, offsuit: -0.03, sprNone: 0, sprFull: 3, commitSpr: 3,
};

export interface PreflopGame {
  /** Table size: 2, 6, 7, 8, 9. */
  n: number;
  /** Uniform stack of every seat, bb (10–100). */
  stackBb: number;
  ante: { type: AnteType; amount: number };
  /** Open-raise size (UTG..BTN), bb (2–5). */
  openBb: number;
  realization?: Partial<RealizationModel>;
  /** Tests / validation only: false removes the raise branch (the push/fold game). Default true. */
  allowRaise?: boolean;
  /**
   * Who may flat-call the open raise. 'bb' (default): only the BB; every other responder folds, 3-bets or jams.
   * 'all': every responder (the original PREFLOP.md §1.3 tree). With one responder at most, a cold call there ends
   * the action and leaves the blinds as dead money split by two players, so the first responder called almost every
   * hand and openers opened ~70% from UTG (developer validation, B-42); restricting flats to the BB gives realistic
   * open ranges. See docs/PREFLOP.md §1.3.
   */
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
  exploitability: number;
  iterations: number;
  converged: boolean;
  target: number;
}

/** Exploitability target (bb per reach of k) and iteration cap of an opener sub-game (PREFLOP.md §3.1). */
export const PREFLOP_TARGET = 0.002;
export const PREFLOP_MAX_ITERATIONS = 2000;
export const PREFLOP_TABLE_SIZES = [2, 6, 7, 8, 9];
export const PREFLOP_MIN_STACK = 10;
/** Without raises (`allowRaise` false: fold or all-in) the tree is sound down to the blinds. */
export const PUSH_FOLD_MIN_STACK = 2;
export const PREFLOP_MAX_STACK = 100;

const N = N_CLASSES;
const COMBOS = HAND_CLASSES.map((h) => h.combos.length);
const HANDS = 1326;
const PAIRS = 1326 * 1225;
const CHECK_EVERY = 10;
const ONE = new Float64Array(N_CLASSES).fill(1);

/** Vietnamese validation messages; empty = valid. */
export function preflopGameErrors(g: PreflopGame): string[] {
  const err: string[] = [];
  if (!PREFLOP_TABLE_SIZES.includes(g.n)) err.push('Số người ở bàn phải là 2, 6, 7, 8 hoặc 9');
  const min = g.allowRaise === false ? PUSH_FOLD_MIN_STACK : PREFLOP_MIN_STACK;
  if (!isNum(g.stackBb) || g.stackBb < min || g.stackBb > PREFLOP_MAX_STACK) err.push(`Stack phải từ ${min} đến ${PREFLOP_MAX_STACK}bb`);
  if (!isNum(g.openBb) || g.openBb < 2 || g.openBb > 5) err.push('Cỡ open phải từ 2 đến 5bb');
  const a = g.ante;
  if (!a || !['bb', 'classic', 'none'].includes(a.type) || !isNum(a.amount) || a.amount < 0 || a.amount > 2 || (a.type === 'none' && a.amount !== 0)) {
    err.push('Ante không hợp lệ');
  }
  return err;
}

const round05 = (x: number) => Math.round(x * 2) / 2;

/** The chip-accounting game of the same table (stacks / antes; lib/chips.ts, shared with pushfoldMulti). */
const multiGame = (g: PreflopGame): ChipGame => ({ stacks: new Array<number>(g.n).fill(g.stackBb), ante: { ...g.ante } });

/** Postflop acting order (0 acts first): SB, BB, then UTG … BTN. Heads-up: the BB acts first (the SB/BTN is IP). */
export const postflopOrder = (n: number, p: number): number => (n === 2 ? 1 - p : p >= n - 2 ? p - (n - 2) : p + 2);

/** Responder j is in position against opener k postflop. */
export const inPosition = (n: number, k: number, j: number): boolean => postflopOrder(n, j) > postflopOrder(n, k);

/** 4-bet to size over a 3-bet x (PREFLOP.md §9.1): 2.2× when the opener is in position, 2.5× out of position. */
export const FOUR_BET_IP = 2.2;
export const FOUR_BET_OOP = 2.5;
/** The BB's raise over an SB limp (bb to): in position (n ≥ 3) / out of position (heads-up). */
export const ISO_IP = 3;
export const ISO_OOP = 3.5;
/** The SB's sub-game with a limp: the option is on and k is the SB (heads-up: the button). */
export const hasLimp = (g: PreflopGame, k: number): boolean => g.sbLimp === true && g.allowRaise !== false && k === g.n - 2;
/** A non-all-in 4-bet exists only when it is at most this share of the effective live stack (else: 4-bet jam only). */
export const FOUR_BET_MAX_SHARE = 0.4;

/**
 * Sizes of opener k's sub-game (PREFLOP.md §1.2 / §9.1): the open (setting; SB open = setting + 1 at n ≥ 3), the 3-bet
 * of each responder j (3× the open in position, 4× out of position, rounded to 0.5bb; null for j ≤ k or when it
 * exceeds a third of the effective live stack), the opener's 4-bet over that 3-bet (FOUR_BET_IP / FOUR_BET_OOP × the
 * 3-bet, rounded to 0.5bb; null without a 3-bet, with `fourBet: false` or above FOUR_BET_MAX_SHARE of the effective
 * live stack), the BB's raise over the SB's limp (`iso`: ISO_IP / ISO_OOP; null without a limp or above a third of the
 * effective live stack) and every seat's all-in (its live stack).
 */
export function preflopSizes(
  g: PreflopGame, k: number, { live } = posts(multiGame(g)),
): { open: number; threeBet: (number | null)[]; fourBet: (number | null)[]; iso: number | null; allIn: number[] } {
  const open = g.n >= 3 && k === g.n - 2 ? g.openBb + 1 : g.openBb;
  const threeBet = live.map((_, j) => {
    if (j <= k) return null;
    const x = threeBetSize(g.n, k, j, open);
    return x <= Math.min(live[k], live[j]) / 3 + 1e-9 ? x : null;
  });
  const fourBet = threeBet.map((x, j) => {
    if (x === null || g.fourBet === false) return null;
    const y = fourBetSize(g.n, k, j, x);
    return y <= FOUR_BET_MAX_SHARE * Math.min(live[k], live[j]) + 1e-9 ? y : null;
  });
  const z = isoSize(g.n);
  const iso = hasLimp(g, k) && z <= Math.min(live[k], live[g.n - 1]) / 3 + 1e-9 ? z : null;
  return { open, threeBet, fourBet, iso, allIn: live };
}

export const isoSize = (n: number) => (inPosition(n, n - 2, n - 1) ? ISO_IP : ISO_OOP);
/** Unclamped 3-bet of responder j over opener k's open (3× in position, 4× out of position, 0.5bb steps). */
const threeBetSize = (n: number, k: number, j: number, open: number) => round05((inPosition(n, k, j) ? 3 : 4) * open);
/** Unclamped 4-bet of opener k over j's 3-bet x (j in position → the opener is OOP postflop → the bigger 4-bet). */
const fourBetSize = (n: number, k: number, j: number, x: number) =>
  round05((inPosition(n, k, j) ? FOUR_BET_OOP : FOUR_BET_IP) * x);

/** Logit stretch of an all-in equity: e^γ / (e^γ + (1 − e)^γ); e ≤ 0 / ≥ 1 and γ = 1 return e. */
export function stretchEquity(e: number, gamma: number): number {
  if (gamma === 1 || e <= 0 || e >= 1) return e;
  const a = Math.pow(e, gamma);
  return a / (a + Math.pow(1 - e, gamma));
}

/** Realized pot share of player A (equity e, realization factors rA / rB): e·rA / (e·rA + (1 − e)·rB). */
export function realizedShare(e: number, rA: number, rB: number): number {
  if (e <= 0) return 0;
  if (e >= 1) return 1;
  const a = e * rA;
  return a / (a + (1 - e) * rB);
}

const model = (g: PreflopGame): RealizationModel => ({ ...REALIZATION, ...g.realization });

/** Realization factor of a class at a pot with this SPR depth, for a player in / out of position. */
export function realizationFactor(r: RealizationModel, h: number, ip: boolean, depth: number): number {
  const t = HAND_CLASSES[h].type;
  const d = t === 'pair' ? r.pair : t === 'suited' ? r.suited : r.offsuit;
  return 1 + depth * ((ip ? r.ip : r.oop) - 1 + d);
}

/**
 * A called pot between two players who each put in `inv` (blinds included) with `dead` other chips in the middle and
 * effective live stack E (PREFLOP.md §9.2): the stack-off weight φ, the current pot and the all-in pot, and the
 * mixture's effective investment / pot — final = live − invEff + σ·potEff, where σ = ((1 − φ)·pot·share + φ·potAI·e) /
 * potEff is the player's effective share (share: realized share of the current pot, e: all-in equity).
 * `stackOff` false (single-raised pots, QA B-44a P-1): φ = 0. With wide BB ranges the blind all-in at raw preflop equity
 * double-counted the underdog's reverse implied odds and collapsed BB defence at 15–18bb; the mixture only applies to
 * 3-bet and 4-bet pots, where both ranges are strong and stacks nearly always go in.
 */
export function calledPot(r: RealizationModel, inv: number, E: number, dead: number, stackOff = true) {
  const pot = 2 * inv + dead;
  const potAI = 2 * E + dead;
  const spr = pot > 0 ? (E - inv) / pot : 0;
  const phi = stackOff && r.commitSpr > 0 ? clamp(1 - spr / r.commitSpr, 0, 1) : 0;
  return { phi, pot, potAI, invEff: (1 - phi) * inv + phi * E, potEff: (1 - phi) * pot + phi * potAI, depth: sprDepth(r, E - inv, pot) };
}

/** SPR depth of a called pot (0 at SPR ≤ sprNone, 1 at SPR ≥ sprFull). */
export function sprDepth(r: RealizationModel, behind: number, pot: number): number {
  const spr = pot > 0 ? behind / pot : 0;
  return Math.max(0, Math.min(1, (spr - r.sprNone) / (r.sprFull - r.sprNone)));
}

/** Cache key of an opener sub-game (n, S, ante, open, realization, allowRaise, k, SB limp). */
export function preflopKey(g: PreflopGame, k: number): string {
  return JSON.stringify([g.n, g.stackBb, g.ante.type, g.ante.amount, g.openBb, model(g), g.allowRaise !== false, g.flats ?? 'bb', g.fourBet !== false, k, ...(g.sbLimp ? ['limp'] : [])]);
}

/** Terminal types of an opener sub-game (PREFLOP.md §5.2). */
export type PfTerminal =
  | 'openJamSteal' | 'openJamShowdown' | 'raiseSteal' | 'srp' | 'threeBetFold' | 'threeBetPot'
  | 'fourBetJamFold' | 'fourBetJamShowdown' | 'responderJamFold' | 'responderJamShowdown'
  | 'fourBetFold' | 'fourBetPot' | 'fiveBetFold' | 'fiveBetShowdown'
  | 'limpPot' | 'limpFold' | 'isoPot' | 'isoFold' | 'limpShowdown';
export const PF_TERMINALS: PfTerminal[] = [
  'openJamSteal', 'openJamShowdown', 'raiseSteal', 'srp', 'threeBetFold', 'threeBetPot', 'fourBetJamFold', 'fourBetJamShowdown',
  'responderJamFold', 'responderJamShowdown', 'fourBetFold', 'fourBetPot', 'fiveBetFold', 'fiveBetShowdown',
  'limpPot', 'limpFold', 'isoPot', 'isoFold', 'limpShowdown',
];

/** What terminalStacks needs of opener k's sub-game, computed once per solve: chip game, posts and sizes. */
interface TerminalCtx { mg: ChipGame; pg: ReturnType<typeof posts>; sz: ReturnType<typeof preflopSizes> }
function terminalCtx(g: PreflopGame, k: number): TerminalCtx {
  const mg = multiGame(g);
  const pg = posts(mg);
  return { mg, pg, sz: preflopSizes(g, k, pg) };
}

/**
 * Final stacks (bb, every seat) at a terminal of opener k's sub-game with responder j (ignored for the steals).
 * Limp line: 'limpFold' = the limper folds to the BB's raise / all-in, 'isoFold' = the BB folds his raise to the limper's
 * all-in, 'limpShowdown' = either all-in called.
 * `outcome`: showdowns: 'k' | 'j' | 'tie' (winner); called pots ('srp', 'threeBetPot', 'fourBetPot', 'limpPot', 'isoPot'): k's effective
 * share σ of the pot (0..1; calledPot: the stack-off mixture).
 * Uncontested pots: the winner takes back his own chips plus everything else posted. Folded seats keep stack − ante −
 * blind. Showdowns / steals: pushfoldMulti's accounting (excess of a bigger stack returned). `ctx`: terminalCtx(g, k).
 */
export function terminalStacks(
  g: PreflopGame, k: number, j: number, t: PfTerminal, outcome: 'k' | 'j' | 'tie' | number = 'k', { mg, pg, sz }: TerminalCtx = terminalCtx(g, k),
): number[] {
  const { blind, ante, live } = pg;
  if (t === 'openJamSteal' || t === 'raiseSteal') return stealStacks(mg, k, pg);
  if (t === 'openJamShowdown' || t === 'fourBetJamShowdown' || t === 'responderJamShowdown' || t === 'fiveBetShowdown' || t === 'limpShowdown') {
    return outcome === 'tie' ? tieStacks(mg, k, j, pg) : showdownStacks(mg, k, j, outcome === 'j' ? j : k, pg);
  }
  const x = sz.threeBet[j] ?? threeBetSize(g.n, k, j, sz.open);
  const y = sz.fourBet[j] ?? fourBetSize(g.n, k, j, x);
  const dead = deadMoney(pg, k, j);
  const out = mg.stacks.map((s, p) => s - ante[p] - blind[p]);
  const uncontested = (w: number, l: number, lost: number) => { out[l] = live[l] - lost; out[w] = live[w] + lost + dead; };
  const called = (inv: number, stackOff = true) => {
    const share = typeof outcome === 'number' ? outcome : 0.5;
    const { invEff, potEff } = calledPot(model(g), inv, Math.min(live[k], live[j]), dead, stackOff);
    out[k] = live[k] - invEff + share * potEff;
    out[j] = live[j] - invEff + (1 - share) * potEff;
  };
  if (t === 'srp') called(sz.open, false);
  else if (t === 'limpPot') called(1, false);
  else if (t === 'isoPot') called(isoSize(g.n), false);
  else if (t === 'limpFold') uncontested(j, k, 1);
  else if (t === 'isoFold') uncontested(k, j, isoSize(g.n));
  else if (t === 'threeBetPot') called(x);
  else if (t === 'threeBetFold') uncontested(j, k, sz.open);
  else if (t === 'fourBetPot') called(y);
  else if (t === 'fourBetJamFold' || t === 'fourBetFold') uncontested(k, j, x);
  else if (t === 'fiveBetFold') uncontested(j, k, y);
  else uncontested(j, k, sz.open); // responderJamFold
  return out;
}

/** Dead money of a k vs j pot: every ante + the blinds of the other (folded) seats. */
const deadMoney = ({ blind, ante }: ReturnType<typeof posts>, k: number, j: number): number =>
  ante.reduce((s, a, p) => s + a + (p === k || p === j ? 0 : blind[p]), 0);

/** The pots that reach the flop with chips behind: single-raised, 3-bet and 4-bet pots, the SB's limp checked and raised + called. */
export type CalledPot = Extract<PfTerminal, 'srp' | 'threeBetPot' | 'fourBetPot' | 'limpPot' | 'isoPot'>;

/**
 * Pot and effective stack behind (bb) when the flop of a called pot k vs j is dealt; null when the sub-game has no such
 * pot (that raise would be all-in at this stack, or j may not flat the open).
 */
export function calledPotChips(g: PreflopGame, k: number, j: number, t: CalledPot): { pot: number; behind: number } | null {
  const { pg, sz } = terminalCtx(g, k);
  const inv = t === 'srp' ? (j === g.n - 1 || g.flats === 'all' ? sz.open : null) : t === 'threeBetPot' ? sz.threeBet[j] : t === 'fourBetPot' ? sz.fourBet[j]
    : !hasLimp(g, k) ? null : t === 'limpPot' ? 1 : sz.iso;
  if (inv === null || j <= k || g.allowRaise === false) return null;
  return { pot: 2 * inv + deadMoney(pg, k, j), behind: Math.min(pg.live[k], pg.live[j]) - inv };
}

// ---------------------------------------------------------------------------------------------
// Own-reach-weighted average strategy (PREFLOP.md §3.1 / §5.5)
// ---------------------------------------------------------------------------------------------

/** Running average of a strategy over iterations: Σ_t t·reach_t·σ_t / Σ_t t·reach_t per class. */
export interface StrategyAverage { sum: Float64Array[]; den: Float64Array }

export const newAverage = (actions: number): StrategyAverage => ({ sum: Array.from({ length: actions }, () => new Float64Array(N)), den: new Float64Array(N) });

/**
 * Adds iteration t's strategy `cur` (per action, per class) with weight t × own reach (`reach` per class; null = 1:
 * the infoset is the player's first decision).
 */
export function accumulateAverage(avg: StrategyAverage, cur: Float64Array[], t: number, reach: ArrayLike<number> | null): void {
  const { sum, den } = avg;
  for (let h = 0; h < N; h++) {
    const wt = reach ? t * reach[h] : t;
    if (!(wt > 0)) continue;
    den[h] += wt;
    for (let a = 0; a < cur.length; a++) sum[a][h] += wt * cur[a][h];
  }
}

/**
 * The average strategy into `out`: Σ t·reach·σ / Σ t·reach; a class whose own reach was 0 at every iteration gets the
 * current strategy `cur` (finite and valid, no division by zero).
 */
export function ownReachAverage(avg: StrategyAverage, cur: Float64Array[], out: Float64Array[] = cur.map(() => new Float64Array(N))): Float64Array[] {
  for (let h = 0; h < N; h++) {
    const d = avg.den[h];
    for (let a = 0; a < out.length; a++) out[a][h] = d > 0 ? avg.sum[a][h] / d : cur[a][h];
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// The solver
// ---------------------------------------------------------------------------------------------

/** An infoset kind (one per seat and situation), 169 classes; fixed action slots, `avail` masks the missing ones. */
interface Infoset {
  avail: boolean[];
  cur: Float64Array[];
  avg: Float64Array[];
  regret: Float64Array[];
  acc: StrategyAverage;
  /** Counterfactual values per action (filled by evaluate). */
  cfv: Float64Array[];
}

function infoset(avail: boolean[]): Infoset {
  const nA = avail.length;
  const na = avail.filter(Boolean).length;
  const arr = () => Array.from({ length: nA }, () => new Float64Array(N));
  const cur = arr();
  avail.forEach((ok, a) => cur[a].fill(ok ? 1 / na : 0));
  return { avail, cur, avg: arr(), regret: arr(), acc: newAverage(nA), cfv: arr() };
}

/** Regret matching+: the next strategy from the positive regrets (uniform over the available actions when none). */
function regretMatch(s: Infoset) {
  const { avail, regret, cur } = s;
  const nA = avail.length;
  let na = 0;
  for (let a = 0; a < nA; a++) if (avail[a]) na++;
  for (let h = 0; h < N; h++) {
    let tot = 0;
    for (let a = 0; a < nA; a++) tot += regret[a][h];
    for (let a = 0; a < nA; a++) cur[a][h] = !avail[a] ? 0 : tot > 0 ? regret[a][h] / tot : 1 / na;
  }
}

/** CFR+ regret update of an infoset from its counterfactual values under the current strategy. */
function updateRegrets(s: Infoset) {
  const { avail, regret, cur, cfv } = s;
  const nA = avail.length;
  for (let h = 0; h < N; h++) {
    let v = 0;
    for (let a = 0; a < nA; a++) v += cur[a][h] * cfv[a][h];
    for (let a = 0; a < nA; a++) if (avail[a]) regret[a][h] = Math.max(0, regret[a][h] + cfv[a][h] - v);
  }
}

// Action slots.
const O_FOLD = 0, O_RAISE = 1, O_JAM = 2, O_LIMP = 3; // opener root (slot 3, the SB's limp, added in B-46)
const L_CHECK = 0, L_ISO = 1, L_JAM = 2; // BB vs the limp (the limper vs the iso: C_FOLD | C_CALL | V_JAM)
const R_FOLD = 0, R_CALL = 1, R_3BET = 2, R_JAM = 3; // responder vs raise
const C_FOLD = 0, C_CALL = 1; // two-way call / fold infosets
const T_FOLD = 0, T_CALL = 1, T_JAM = 2, T_4BET = 3; // opener vs 3-bet (slot 3, the 4-bet to size, added in batch 2)
const V_JAM = 2; // responder vs 4-bet to size: C_FOLD | C_CALL | V_JAM (5-bet jam)

/**
 * A called pot's payoff (PREFLOP.md §9.2 / §9.5) as a lottery, per seat: with k's realized share s of the current pot
 * and the all-in outcome (win / tie probabilities) of the stack-off part,
 *   u_p = c0[p] + cS[p]·s + cW[p]·win + cT[p]·tie,
 * from the endpoint utilities: (1 − φ)·[u(j wins the pot) + s·(u(k wins) − u(j wins))] + φ·[u(j wins all-in) +
 * win·(u(k wins all-in) − u(j wins all-in)) + tie·(u(tie) − u(j wins all-in))]. chipEV: the final stacks of
 * terminalStacks (live − invEff + σ·potEff). `mix`: φ > 0 (the win / tie sums are needed).
 */
interface Lottery { c0: Float64Array; cS: Float64Array; cW: Float64Array; cT: Float64Array; mix: boolean }

/** Constants of one responder's branch: the utility of every seat at each terminal type (PREFLOP.md §5.2). */
interface Branch {
  j: number;
  ip: boolean;
  threeBet: number | null;
  /** The opener's 4-bet to size over the 3-bet (null: 4-bet jam only). */
  fourBet: number | null;
  /** All-in showdowns (open jam, 4-bet jam, responder jam, 5-bet jam: same effective stacks): k wins, j wins, tie. */
  sd: [Float64Array, Float64Array, Float64Array];
  /** Called pots: single-raised (no stack-off), 3-bet, 4-bet. */
  srp: Lottery; tbp: Lottery; fbp: Lottery;
  /** Uncontested pots: k loses his open (3-bet / jam over the raise folded to), k wins the 3-bet (4-bet folded to), k loses his 4-bet (5-bet jam folded to). */
  kLosesOpen: Float64Array; kWins3bet: Float64Array; kLoses4bet: Float64Array;
  /** w × k's realized share of the current pot (SRP / 3-bet pot / 4-bet pot), indexed [h_k * N + x_j]; empty when absent. */
  wS: Float64Array;
  w3: Float64Array;
  w4: Float64Array;
}

/** Constants of the SB's limp branch (its all-ins use the Branch's `sd`). */
interface LimpBranch {
  /** The BB's raise over the limp (null: check or all-in only). */
  iso: number | null;
  /** The limped pot (the BB checks) and the raised pot (the limper calls). */
  pot: Lottery; isoPot: Lottery;
  /** The limper folds (loses 1bb); the BB folds his raise to the limper's all-in. */
  kLosesLimp: Float64Array; kWinsIso: Float64Array;
  /** w × k's realized share of the limped / raised pot, [h_k * N + x_j]; wI empty without a raise. */
  wL: Float64Array;
  wI: Float64Array;
}

/**
 * Payoffs of a sub-game (PREFLOP.md §9.5): the utility of every seat for final stacks (bb), with the winner / loser of
 * an all-in (bounties). chipEV (default, `linear`): the stacks themselves — a folded seat's utility never changes, so
 * the responders' fold values are constants and no continuation values are computed. ICM: non-linear, in
 * bb-equivalents (the caller's scale) so targets and EVs keep their bb meaning.
 */
export interface PreflopPayoff {
  util: (stacks: readonly number[], winner?: number, loser?: number) => Float64Array;
  linear: boolean;
}
export const CHIP_EV_PAYOFF: PreflopPayoff = { util: (s) => Float64Array.from(s), linear: true };

/** Options of an opener sub-game beyond the game: payoffs (default chipEV) and the opener's fold value per seat. */
export interface PreflopSubgameOptions {
  payoff?: PreflopPayoff;
  /**
   * Utility of every seat when opener k folds (the value of the sub-game of opener k + 1, or the BB walk after the SB;
   * PREFLOP.md §9.5). Default: each seat's utility of k folding with the stacks unchanged by k — exact in chipEV only.
   */
  foldValue?: ArrayLike<number>;
}

/** Vietnamese validation messages of an opener sub-game (the game and the opener k = 0 … n − 2); empty = valid. */
export function preflopOpenerErrors(g: PreflopGame, k: number): string[] {
  const errors = preflopGameErrors(g);
  if (!(Number.isInteger(k) && k >= 0 && k <= g.n - 2)) errors.push('Vị trí người open không hợp lệ');
  return errors;
}

/** The Study-facing infoset kinds of a result, per responder seat (PreflopOpenerResult minus `open`). */
export type PreflopSeatNode = 'vsJam' | 'vsRaise' | 'vs3bet' | 'vsResponderJam' | 'vs4bet' | 'vs4betRaise' | 'vs5bet'
  | 'vsLimp' | 'vsIso' | 'vsLimpJam' | 'vsLimpRaise';
export const PREFLOP_SEAT_NODES: PreflopSeatNode[] = ['vsJam', 'vsRaise', 'vs3bet', 'vsResponderJam', 'vs4bet', 'vs4betRaise', 'vs5bet', 'vsLimp', 'vsIso', 'vsLimpJam', 'vsLimpRaise'];

/**
 * A strategy profile of an opener sub-game in the result's layout: per infoset, one row per action (in the result's
 * action order), 169 classes each; seat-indexed for the responder infosets (null for j ≤ k or when absent).
 */
export type PreflopProfile = { open: ArrayLike<number>[] } & Record<PreflopSeatNode, (ArrayLike<number>[] | null)[]>;
/** Per responder infoset (seat-indexed): 1 = the class's row is unreached (not stored); null = every row is given. */
export type PreflopUnreached = Record<PreflopSeatNode, (Uint8Array | null)[]>;

/**
 * Solves the sub-game "folded to k" (k = 0 … n − 2). Deterministic (no sampling). Throws an Error with the Vietnamese
 * messages of preflopGameErrors on invalid input.
 */
export function solvePreflopOpener(
  m: TieEquityMatrix, g: PreflopGame, k: number,
  opts: { target?: number; maxIterations?: number; onProgress?: (it: number, cap: number, expl: number) => void } & PreflopSubgameOptions = {},
): PreflopOpenerResult {
  const sg = preflopSubgame(m, g, k, opts);
  const target = opts.target ?? PREFLOP_TARGET;
  const maxIt = opts.maxIterations ?? PREFLOP_MAX_ITERATIONS;
  const { evaluate, exploitability, average, openerSets, responderSets, accumulateOpener, accumulateResponders } = sg;
  let expl = Infinity;
  let t = 1;
  for (; t <= maxIt; t++) {
    // Alternating updates (QA P3-1a R-4: 1.3–4× fewer iterations than simultaneous ones, and no more 1,500-iteration
    // spikes at 18–19bb with classic antes): the opener against the responders' σ_t, then the responders against the
    // opener's σ_t+1. Same cost per iteration (each half evaluates one side).
    evaluate('cur', 'opener');
    for (const s of openerSets) updateRegrets(s);
    accumulateOpener(t);
    for (const s of openerSets) regretMatch(s);
    evaluate('cur', 'responders');
    for (const s of responderSets) updateRegrets(s);
    accumulateResponders(t);
    for (const s of responderSets) regretMatch(s);
    if (t % CHECK_EVERY === 0 || t === maxIt) {
      average();
      evaluate('avg');
      expl = exploitability();
      opts.onProgress?.(t, maxIt, expl);
      if (expl <= target) break;
    }
  }
  if (maxIt < 1) { average(); evaluate('avg'); }
  // QA dogfood 2026-12-10 P-1: the published continuations of classes that (almost) never reach a later decision are
  // best responses, not their stale own-reach averages (see publishBestResponses); EVs and exploitability follow.
  sg.publishBestResponses(null);
  evaluate('avg');
  expl = exploitability();
  // QA P3-1b P-4: convergence slivers (< 1% on an action > 0.05bb worse than the row's best) are removed when that
  // does not raise the exploitability.
  expl = sg.purifySlivers(expl);
  return sg.publish(expl, Math.max(0, Math.min(t, maxIt)), target, expl <= target);
}

/**
 * The EVs and exploitability of a given strategy profile of opener k's sub-game (the shipped grid, PREFLOP.md §8.4),
 * through the solver's own evaluation code (preflopSubgame). Rows marked in `unreached` (classes that never reach the
 * infoset), and every row below PREFLOP_REACH_EPS own reach (the solver's publishing rule, publishBestResponses), are
 * first filled with the PURE best response at that infoset — from the counterfactual values of a first evaluation
 * pass, ties to the first action (fold) — then the profile is evaluated again. Filling a row whose own
 * reach is 0 cannot change any reached EV or anyone else's values; it only defines the EV of an action a class never
 * takes as "this action + the best continuation". (On-demand solves keep the average strategy there instead: the two
 * differ only on untaken actions.) `iterations` / `target` are reported as given (the grid header's); converged means
 * the profile is within PREFLOP_TARGET.
 */
export function evaluatePreflopProfile(
  m: TieEquityMatrix, g: PreflopGame, k: number, profile: PreflopProfile, unreached: PreflopUnreached | null,
  meta: { iterations: number; target: number }, opts: PreflopSubgameOptions = {},
): PreflopOpenerResult {
  const sg = profileSubgame(m, g, k, profile, opts);
  sg.evaluate('avg');
  sg.publishBestResponses(unreached);
  sg.evaluate('avg');
  const expl = sg.exploitability();
  return sg.publish(expl, meta.iterations, meta.target, expl <= PREFLOP_TARGET);
}

/** Opener k's sub-game with `profile` as its average strategy (infosets the profile does not give stay uniform). */
function profileSubgame(m: TieEquityMatrix, g: PreflopGame, k: number, profile: PreflopProfile, opts: PreflopSubgameOptions) {
  const sg = preflopSubgame(m, g, k, opts);
  for (const s of sg.all) s.cur.forEach((c, a) => s.avg[a].set(c));
  const put = (v: View | null, rows: ArrayLike<number>[] | null | undefined) => {
    if (!v || !rows) return;
    if (rows.length !== v.slots.length) throw new Error('profile: wrong action count');
    v.slots.forEach((a, i) => v.s.avg[a].set(rows[i]));
  };
  put(sg.views.open, profile.open);
  for (const key of PREFLOP_SEAT_NODES) sg.views[key].forEach((v, j) => put(v, profile[key][j]));
  return sg;
}

/** A result's strategies as a profile (the result's layout is the profile's). */
export function resultProfile(res: PreflopOpenerResult): PreflopProfile {
  const rows = (s: PreflopNodeSolution | null) => (s ? s.freq : null);
  const out = { open: res.open.freq } as unknown as PreflopProfile;
  for (const key of PREFLOP_SEAT_NODES) out[key] = res[key].map(rows);
  return out;
}

/**
 * Every seat's value of reaching opener k's sub-game (folded to k) when it is played with `profile` (PREFLOP.md §9.5):
 * the fold value of opener k − 1 in a backward ICM solve. `opts.foldValue`: the value of k folding (the sub-game of
 * k + 1, or preflopWalkValue after the SB).
 */
export function preflopSeatValues(m: TieEquityMatrix, g: PreflopGame, k: number, profile: PreflopProfile, opts: PreflopSubgameOptions & { foldValue: ArrayLike<number> }): Float64Array {
  const sg = profileSubgame(m, g, k, profile, opts);
  sg.evaluate('avg');
  return sg.seatValues(opts.foldValue);
}

/** Every seat's utility when everyone folds to the BB (the SB's fold value). */
export function preflopWalkValue(g: PreflopGame, payoff: PreflopPayoff = CHIP_EV_PAYOFF): Float64Array {
  const mg = multiGame(g);
  return payoff.util(stealStacks(mg, g.n - 1, posts(mg)));
}

/**
 * The matrix's all-in equities stretched by γ (stretchEquity), per matrix and γ: most responders of a sub-game (and
 * every sub-game deeper than SPR 3) share one γ, so the 2 × 169² Math.pow per share table are paid once (QA P3-1b:
 * this was most of the cost of evaluating a shipped profile). A few γ values per matrix are kept.
 */
const stretchedCache = new WeakMap<TieEquityMatrix, ReturnType<typeof lru<number, Float64Array>>>();
function stretchedEquities(m: TieEquityMatrix, gamma: number): Float64Array {
  let byGamma = stretchedCache.get(m);
  if (!byGamma) stretchedCache.set(m, (byGamma = lru(8)));
  let eh = byGamma.get(gamma);
  if (!eh) byGamma.set(gamma, (eh = Float64Array.from(m.eq, (e) => stretchEquity(e, gamma))));
  return eh;
}

/**
 * Own reach (probability of the class's own earlier action) below which a later decision's published strategy is the
 * best response (QA dogfood 2026-12-10 P-1). One grid quantization step (1/200), so the shipped grid and a live solve
 * publish the same rows: a row the solver fills is either stored as that best response or rounds to 0 reach and is
 * filled again by the loader. That holds for an own reach that is one rounded frequency; the vs 5-bet rows' own reach is
 * a product of two (raise × 4-bet), so a few low-reach vs 5-bet rows near ε can be stored as an average by the grid
 * but refilled as the best response by a live solve, or the reverse (QA B-44a R-2; rows with near-zero reach only).
 */
export const PREFLOP_REACH_EPS = 0.005;

/**
 * QA P3-1b P-3: own reach below which the EVs SHOWN for an earlier action use the best-response continuation (the
 * published strategy of those rows is unchanged). Between PREFLOP_REACH_EPS and this, the own-reach average of a later
 * decision still carries the early uniform iterates (e.g. UTG 20bb 55 raising 0.5%: −0.45 shown vs −0.14 with the best
 * continuation). Applied by the solver and by evaluatePreflopProfile alike, so live solves and the grid agree.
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

/** An infoset as a result node: its action slots in the result's action order. */
interface View { s: Infoset; slots: number[] }
type NodeKey = 'open' | PreflopSeatNode;
const NODE_KEYS: readonly NodeKey[] = ['open', ...PREFLOP_SEAT_NODES];
/** Conditional EVs of the result's nodes, one row per action slot (seat-indexed for the responder nodes). */
type NodeEvs = { open: Float64Array[] } & Record<PreflopSeatNode, (Float64Array[] | null)[]>;

/**
 * Opener k's sub-game (PREFLOP.md §1.3): the branch constants, share tables, infosets and the evaluation of a profile,
 * shared by the solver (solvePreflopOpener) and the evaluation of a given profile (evaluatePreflopProfile).
 */
function preflopSubgame(m: TieEquityMatrix, g: PreflopGame, k: number, opts: PreflopSubgameOptions = {}) {
  const errors = preflopOpenerErrors(g, k);
  if (errors.length) throw new Error(errors.join('; '));
  const n = g.n;
  const allowRaise = g.allowRaise !== false;
  const rm = model(g);
  const { w, wWin, wTie, invRowW } = matrixTables(m);
  const ctx = terminalCtx(g, k);
  const { sz } = ctx;
  const { live, blind } = ctx.pg;
  const o = sz.open;
  const nc = n - 1 - k;
  const ts = (j: number, t: PfTerminal, outcome?: 'k' | 'j' | 'tie' | number) => terminalStacks(g, k, j, t, outcome, ctx);

  // --- Per responder constants and share tables (the SRP table only for a responder who may flat)
  const pay = opts.payoff ?? CHIP_EV_PAYOFF;
  const U = (stacks: readonly number[], winner?: number, loser?: number) => pay.util(stacks, winner, loser);
  const base = ctx.mg.stacks.map((s, p) => s - ctx.pg.ante[p] - blind[p]); // every seat folded (posts lost)
  const uSteal = U(ts(k, 'openJamSteal'));
  const foldK = opts.foldValue ? opts.foldValue[k] : U(base)[k];
  const canFlat = (j: number) => g.flats === 'all' || j === n - 1;
  const branches: Branch[] = [];
  let limp: LimpBranch | null = null; // hasLimp: the SB's sub-game, whose only responder (c = 0) is the BB
  for (let c = 0; c < nc; c++) {
    const j = k + 1 + c;
    const ip = inPosition(n, k, j);
    const tb = allowRaise ? sz.threeBet[j] : null;
    const fb = allowRaise ? sz.fourBet[j] : null;
    // An all-in on the effective stacks busts the shorter stack (equal stacks: the loser) — the bounty case.
    const bust = (winner: number, loser: number, st: number[]) => (st[loser] <= 1e-9 ? U(st, winner, loser) : U(st));
    const sk = ts(j, 'openJamShowdown', 'k'), sj = ts(j, 'openJamShowdown', 'j');
    const sd: Branch['sd'] = [bust(k, j, sk), bust(j, k, sj), U(ts(j, 'openJamShowdown', 'tie'))];
    const E = Math.min(live[k], live[j]);
    let dead = 0;
    for (let p = 0; p < n; p++) dead += ctx.pg.ante[p] + (p === k || p === j ? 0 : blind[p]);
    // A called pot where each put in `inv`: the lottery coefficients of every seat and (when the pot exists) the share table.
    // chipEV (linear payoffs): the all-in part folds into the share table (σ, calledPot), as one lottery over potEff —
    // no win / tie sums needed. Non-linear: the two parts keep their own endpoint utilities (a stack-off can bust).
    const folded = (phi: number) => pay.linear && phi > 0;
    const lottery = (inv: number, stackOff: boolean): Lottery => {
      const { phi, pot, potEff } = calledPot(rm, inv, E, dead, stackOff);
      const end = (kWins: boolean) => {
        const st = base.slice();
        st[k] = live[k] - inv + (kWins ? pot : 0);
        st[j] = live[j] - inv + (kWins ? 0 : pot);
        return U(st);
      };
      const uA = end(true), uB = end(false);
      const L: Lottery = { c0: new Float64Array(n), cS: new Float64Array(n), cW: new Float64Array(n), cT: new Float64Array(n), mix: phi > 0 && !folded(phi) };
      const icmSrp = !stackOff && !pay.linear ? calledPot(rm, inv, E, dead, true) : null;
      if (icmSrp && icmSrp.phi > 0) {
        // ICM single-raised pot (QA B-44b P-1; PREFLOP.md §9.5): chipEV keeps φ = 0 for SRPs (QA B-44a P-1), which left
        // a called SRP with no bust risk under ICM. Non-linear payoffs only: with the 3-bet pots' weight φ (commitSpr) the
        // chips behind go in, k winning the all-in pot with p' = (s·pot + E − inv) / potAI — the same mean chips as the
        // realized share s (chipEV unchanged by construction), only the variance (bust risk) is added. Linear in s.
        const { phi: ps, potAI } = icmSrp;
        const a0 = (E - inv) / potAI, aS = pot / potAI;
        for (let p = 0; p < n; p++) {
          const d = sd[0][p] - sd[1][p];
          L.c0[p] = (1 - ps) * uB[p] + ps * (sd[1][p] + a0 * d);
          L.cS[p] = (1 - ps) * (uA[p] - uB[p]) + ps * aS * d;
        }
        return L;
      }
      for (let p = 0; p < n; p++) {
        L.c0[p] = (1 - phi) * uB[p] + phi * sd[1][p];
        if (folded(phi)) { L.cS[p] = ((uA[p] - uB[p]) / pot) * potEff; continue; }
        L.cS[p] = (1 - phi) * (uA[p] - uB[p]);
        L.cW[p] = phi * (sd[0][p] - sd[1][p]);
        L.cT[p] = phi * (sd[2][p] - sd[1][p]);
      }
      return L;
    };
    // w × k's realized share of the current pot (chipEV with stack-off: × the effective share σ, see `folded`).
    const shareTable = (inv: number, stackOff: boolean) => {
      const { phi, pot, potAI, potEff, depth } = calledPot(rm, inv, E, dead, stackOff);
      const out = new Float64Array(N * N);
      const rK = new Float64Array(N), rJ = new Float64Array(N);
      for (let h = 0; h < N; h++) { rK[h] = realizationFactor(rm, h, !ip, depth); rJ[h] = realizationFactor(rm, h, ip, depth); }
      const eh = stretchedEquities(m, 1 + depth * (rm.gamma - 1));
      const eq = m.eq;
      if (folded(phi)) {
        const a = ((1 - phi) * pot) / potEff, bb = (phi * potAI) / potEff;
        for (let h = 0; h < N; h++) {
          const row = h * N;
          for (let x = 0; x < N; x++) out[row + x] = w[row + x] * (a * realizedShare(eh[row + x], rK[h], rJ[x]) + bb * eq[row + x]);
        }
      } else {
        for (let h = 0; h < N; h++) {
          const row = h * N;
          for (let x = 0; x < N; x++) out[row + x] = w[row + x] * realizedShare(eh[row + x], rK[h], rJ[x]);
        }
      }
      return out;
    };
    // Terminals that cannot happen (no raise / flat / 3-bet / 4-bet to size) get zero constants, not utilities (QA B-44b F-3:
    // under ICM each is a new stack multiset, 60–90 ms on a bubble). Never read.
    const Z = () => new Float64Array(n);
    const ZL = (): Lottery => ({ c0: Z(), cS: Z(), cW: Z(), cT: Z(), mix: false });
    const x3 = sz.threeBet[j] ?? threeBetSize(n, k, j, o);
    const y4 = sz.fourBet[j] ?? fourBetSize(n, k, j, x3);
    const flat = allowRaise && canFlat(j);
    branches.push({
      j, ip, threeBet: tb, fourBet: fb, sd,
      srp: flat ? lottery(o, false) : ZL(), tbp: tb !== null ? lottery(x3, true) : ZL(), fbp: fb !== null ? lottery(y4, true) : ZL(),
      kLosesOpen: allowRaise ? U(ts(j, 'threeBetFold')) : Z(),
      kWins3bet: tb !== null ? U(ts(j, 'fourBetJamFold')) : Z(),
      kLoses4bet: fb !== null ? U(ts(j, 'fiveBetFold')) : Z(),
      wS: flat ? shareTable(o, false) : new Float64Array(0),
      w3: tb !== null ? shareTable(tb, true) : new Float64Array(0),
      w4: fb !== null ? shareTable(fb, true) : new Float64Array(0),
    });
    if (hasLimp(g, k)) {
      const { iso } = sz;
      limp = {
        iso, pot: lottery(1, false), isoPot: iso !== null ? lottery(iso, false) : ZL(),
        kLosesLimp: U(ts(j, 'limpFold')), kWinsIso: iso !== null ? U(ts(j, 'isoFold')) : Z(),
        wL: shareTable(1, false), wI: iso !== null ? shareTable(iso, false) : new Float64Array(0),
      };
    }
  }
  const stealK = uSteal[k];

  // --- Infosets
  const root = infoset([true, allowRaise, true, ...(limp ? [true] : [])]);
  const vsJam = branches.map(() => infoset([true, true]));
  const vsRaise = branches.map((b) => infoset([true, canFlat(b.j), b.threeBet !== null, true]));
  const vs3 = branches.map((b) => infoset([true, true, true, b.fourBet !== null]));
  const vs4 = branches.map(() => infoset([true, true]));
  const vsRJ = branches.map(() => infoset([true, true]));
  const vs4R = branches.map(() => infoset([true, true, true]));
  const vs5 = branches.map(() => infoset([true, true]));
  // The limp branch: BB vs the limp, the limper vs the BB's raise / all-in, BB vs the limper's all-in over his raise.
  const lb = limp && {
    ...limp, b: branches[0],
    vsL: infoset([true, limp.iso !== null, true]), vsI: infoset([true, true, true]), vsLJ: infoset([true, true]), vsLR: infoset([true, true]),
  };
  const all = [root, ...vsJam, ...vsRaise, ...vs3, ...vs4, ...vsRJ, ...vs4R, ...vs5, ...(lb ? [lb.vsL, lb.vsI, lb.vsLJ, lb.vsLR] : [])];

  // --- Evaluation buffers. Opener side (per c, per h; sums over x of w·σ_responder); responder side (per c, per x).
  const nzx = new Int32Array(N);
  const RJ = new Float64Array((nc + 1) * N); // P(action reaches responder c | k holds h), open-jam branch
  const RR = new Float64Array((nc + 1) * N); // same, raise branch
  /**
   * Per responder c and opener class h, the masses of the responder's actions (Σ_x w(h, x)·σ(x)·…), from which every
   * seat's value of the branch follows (branchValue): vs the open jam a / k wins / tie; vs the raise the call (a, Σ
   * share), the jam (a, win, tie), the 3-bet (a, Σ share, win, tie), then his call of k's 4-bet jam (a, win, tie), of k's
   * 4-bet to size (a, Σ share, win, tie) and his 5-bet jam (a, win, tie).
   */
  const MASS = ['ja', 'jb', 'jt', 'ca', 'cs', 'ra', 'rb', 'rt', 'ta', 'ts', 'tw', 'tt', 'qa', 'qb', 'qt', 'fa', 'fs', 'fw', 'ft', 'va', 'vb', 'vt'] as const;
  type Mass = Record<(typeof MASS)[number], Float64Array>;
  const mass: Mass[] = branches.map(() => Object.fromEntries(MASS.map((key) => [key, new Float64Array(N)])) as Mass);
  const nonfoldR = Array.from({ length: nc }, () => new Float64Array(N));
  const evJam = new Float64Array(N), evRaise = new Float64Array(N), brRaise = new Float64Array(N);
  const acc = Array.from({ length: 19 }, () => new Float64Array(N));
  const accJ = Array.from({ length: 4 }, () => new Float64Array(N));
  // Non-linear payoffs: the value to responder c of folding when k holds h (later responders, else k wins the blinds).
  const contJ = Array.from({ length: nc }, () => new Float64Array(N));
  const contR = Array.from({ length: nc }, () => new Float64Array(N));
  const tailJ = new Float64Array(N), tailR = new Float64Array(N);

  const v4 = new Float64Array(N), vC4 = new Float64Array(N), vJ5 = new Float64Array(N);

  /** Σ_x tab(h, x)·v(x) for a, b, c over the non-zero x of v (one pass; full tables only: an empty one gives NaN and slows the kernel down). */
  const sums3 = (v: Float64Array, a: Float64Array, b: Float64Array, c: Float64Array, o0: Float64Array, o1: Float64Array, o2: Float64Array) => {
    let cnt = 0;
    for (let x = 0; x < N; x++) if (v[x] > 0) nzx[cnt++] = x;
    if (!cnt) { o0.fill(0); o1.fill(0); o2.fill(0); return; }
    for (let h = 0; h < N; h++) {
      const row = h * N;
      let s0 = 0, s1 = 0, s2 = 0;
      for (let i = 0; i < cnt; i++) { const x = nzx[i], vx = v[x], ix = row + x; s0 += a[ix] * vx; s1 += b[ix] * vx; s2 += c[ix] * vx; }
      o0[h] = s0; o1[h] = s1; o2[h] = s2;
    }
  };
  /** The same for a pot played after the flop: the mass and the shares. */
  const sums2 = (v: Float64Array, a: Float64Array, b: Float64Array, o0: Float64Array, o1: Float64Array) => {
    let cnt = 0;
    for (let x = 0; x < N; x++) if (v[x] > 0) nzx[cnt++] = x;
    if (!cnt) { o0.fill(0); o1.fill(0); return; }
    for (let h = 0; h < N; h++) {
      const row = h * N;
      let s0 = 0, s1 = 0;
      for (let i = 0; i < cnt; i++) { const x = nzx[i], vx = v[x], ix = row + x; s0 += a[ix] * vx; s1 += b[ix] * vx; }
      o0[h] = s0; o1[h] = s1;
    }
  };

  /**
   * The raise branch's masses of responder c, in two passes (F-2): the call and jam over the x that call or jam, then
   * everything after the 3-bet (the 3-bet itself, his call of k's 4-bet jam, of k's 4-bet to size, his 5-bet jam) over
   * the x that 3-bet, each loading w / wWin / wTie once (these used to be up to five passes over the same rows).
   */
  const raiseMasses = (c: number, vr: Float64Array[], call4: Float64Array, s4r: Float64Array[] | null) => {
    const b = branches[c], M = mass[c];
    const cl = vr[R_CALL], jm = vr[R_JAM], r3 = vr[R_3BET];
    const has3 = b.threeBet !== null, has4 = s4r !== null;
    const flat = b.wS.length > 0; // a responder who may not flat has no SRP table (his call is never played)
    const wS = flat ? b.wS : w;
    let cnt = 0;
    for (let x = 0; x < N; x++) if ((flat && cl[x] > 0) || jm[x] > 0) nzx[cnt++] = x;
    for (let h = 0; h < N; h++) {
      const row = h * N;
      let ca = 0, cs = 0, ra = 0, rb = 0, rt = 0;
      if (flat) {
        for (let i = 0; i < cnt; i++) {
          const x = nzx[i], ix = row + x, wv = w[ix], vc = cl[x], vj = jm[x];
          ca += wv * vc; cs += wS[ix] * vc;
          ra += wv * vj; rb += wWin[ix] * vj; rt += wTie[ix] * vj;
        }
      } else {
        for (let i = 0; i < cnt; i++) { const x = nzx[i], ix = row + x, vj = jm[x]; ra += w[ix] * vj; rb += wWin[ix] * vj; rt += wTie[ix] * vj; }
      }
      M.ca[h] = ca; M.cs[h] = cs; M.ra[h] = ra; M.rb[h] = rb; M.rt[h] = rt;
    }
    if (!has3) {
      for (const key of ['ta', 'ts', 'tw', 'tt', 'qa', 'qb', 'qt', 'fa', 'fs', 'fw', 'ft', 'va', 'vb', 'vt'] as const) M[key].fill(0);
      return;
    }
    const w3 = b.w3, w4 = has4 ? b.w4 : w, mix = b.tbp.mix || (has4 && b.fbp.mix);
    cnt = 0;
    for (let x = 0; x < N; x++) {
      const t3 = r3[x];
      v4[x] = t3 * call4[x];
      vC4[x] = has4 ? t3 * s4r![C_CALL][x] : 0;
      vJ5[x] = has4 ? t3 * s4r![V_JAM][x] : 0;
      if (t3 > 0) nzx[cnt++] = x;
    }
    for (let h = 0; h < N; h++) {
      const row = h * N;
      let ta = 0, tS = 0, tw = 0, tt = 0, qa = 0, qb = 0, qt = 0, fa = 0, fs = 0, fw = 0, ft = 0, va = 0, vb = 0, vt = 0;
      if (has4 && !mix) {
        for (let i = 0; i < cnt; i++) {
          const x = nzx[i], ix = row + x, wv = w[ix], ww = wWin[ix], wt = wTie[ix];
          const v3 = r3[x], vq = v4[x], vf = vC4[x], vv = vJ5[x];
          ta += wv * v3; tS += w3[ix] * v3;
          qa += wv * vq; qb += ww * vq; qt += wt * vq;
          fa += wv * vf; fs += w4[ix] * vf;
          va += wv * vv; vb += ww * vv; vt += wt * vv;
        }
      } else if (!has4 && !mix) {
        for (let i = 0; i < cnt; i++) {
          const x = nzx[i], ix = row + x, wv = w[ix], v3 = r3[x], vq = v4[x];
          ta += wv * v3; tS += w3[ix] * v3;
          qa += wv * vq; qb += wWin[ix] * vq; qt += wTie[ix] * vq;
        }
      } else if (has4) {
        for (let i = 0; i < cnt; i++) {
          const x = nzx[i], ix = row + x, wv = w[ix], ww = wWin[ix], wt = wTie[ix];
          const v3 = r3[x], vq = v4[x], vf = vC4[x], vv = vJ5[x];
          ta += wv * v3; tS += w3[ix] * v3; tw += ww * v3; tt += wt * v3;
          qa += wv * vq; qb += ww * vq; qt += wt * vq;
          fa += wv * vf; fs += w4[ix] * vf; fw += ww * vf; ft += wt * vf;
          va += wv * vv; vb += ww * vv; vt += wt * vv;
        }
      } else {
        for (let i = 0; i < cnt; i++) {
          const x = nzx[i], ix = row + x, wv = w[ix], ww = wWin[ix], wt = wTie[ix];
          const v3 = r3[x], vq = v4[x];
          ta += wv * v3; tS += w3[ix] * v3; tw += ww * v3; tt += wt * v3;
          qa += wv * vq; qb += ww * vq; qt += wt * vq;
        }
      }
      M.ta[h] = ta; M.ts[h] = tS; M.tw[h] = tw; M.tt[h] = tt; M.qa[h] = qa; M.qb[h] = qb; M.qt[h] = qt;
      M.fa[h] = fa; M.fs[h] = fs; M.fw[h] = fw; M.ft[h] = ft; M.va[h] = va; M.vb[h] = vb; M.vt[h] = vt;
    }
  };

  const lot = (L: Lottery, p: number, a: number, s: number, wn: number, t: number) => a * L.c0[p] + L.cS[p] * s + L.cW[p] * wn + L.cT[p] * t;
  const showdown = (b: Branch, p: number, a: number, wn: number, t: number) => wn * b.sd[0][p] + t * b.sd[2][p] + (a - wn - t) * b.sd[1][p];

  /**
   * Seat p's value of responder c's raise branch when k holds h (unnormalized: × W(h) and the reach of c), given the
   * opener's own later strategy `sg` — for k it is srpPart + laterPart; for the others their utility at each terminal.
   */
  const branchValue = (sg: (s: Infoset) => Float64Array[], c: number, h: number, p: number): number => {
    const b = branches[c], M = mass[c];
    let v = lot(b.srp, p, M.ca[h], M.cs[h], 0, 0);
    const rj = sg(vsRJ[c]);
    v += rj[C_FOLD][h] * M.ra[h] * b.kLosesOpen[p] + rj[C_CALL][h] * showdown(b, p, M.ra[h], M.rb[h], M.rt[h]);
    if (b.threeBet !== null) {
      const t3 = sg(vs3[c]), a = M.ta[h];
      v += t3[T_FOLD][h] * a * b.kLosesOpen[p] + t3[T_CALL][h] * lot(b.tbp, p, a, M.ts[h], M.tw[h], M.tt[h])
        + t3[T_JAM][h] * (showdown(b, p, M.qa[h], M.qb[h], M.qt[h]) + (a - M.qa[h]) * b.kWins3bet[p]);
      if (b.fourBet !== null) {
        const t5 = sg(vs5[c]);
        v += t3[T_4BET][h] * ((a - M.fa[h] - M.va[h]) * b.kWins3bet[p] + lot(b.fbp, p, M.fa[h], M.fs[h], M.fw[h], M.ft[h])
          + t5[C_FOLD][h] * M.va[h] * b.kLoses4bet[p] + t5[C_CALL][h] * showdown(b, p, M.va[h], M.vb[h], M.vt[h]));
      }
    }
    return v;
  };

  // --- The limp branch. Masses per limper class h: the BB's check (a, Σ share), all-in and iso-raise (a, win / tie or Σ
  // share), and his calls of the limper's all-in over the raise (q). Per BB class x: the conditional weight of each node.
  const limpBuf = () => Array.from({ length: 8 }, () => new Float64Array(N));
  const [LCa, LCs, LJa, LJb, LJt, LIa, LIs, LQa] = limpBuf();
  const [LQb, LQt, XA, XS, XJa, XJb, XJt, XIa] = limpBuf();
  const [XIs, XQa, XQb, XQt, brLimp] = limpBuf();
  const vQ = new Float64Array(N);
  const limpMasses = (sg: (s: Infoset) => Float64Array[]) => {
    if (!lb) return;
    const l = sg(lb.vsL), call = sg(lb.vsLR)[C_CALL];
    sums2(l[L_CHECK], w, lb.wL, LCa, LCs);
    sums3(l[L_JAM], w, wWin, wTie, LJa, LJb, LJt);
    if (lb.iso === null) return; // the raise's masses stay 0
    sums2(l[L_ISO], w, lb.wI, LIa, LIs);
    for (let x = 0; x < N; x++) vQ[x] = l[L_ISO][x] * call[x];
    sums3(vQ, w, wWin, wTie, LQa, LQb, LQt);
  };
  /** Seat p's value of the limp when k holds h (unnormalized: × W(h)), from the masses of the last limpMasses. */
  const limpValue = (sg: (s: Infoset) => Float64Array[], h: number, p: number): number => {
    const { b, pot, isoPot, kLosesLimp, kWinsIso, vsI, vsLJ } = lb!;
    const i = sg(vsI), j = sg(vsLJ);
    return lot(pot, p, LCa[h], LCs[h], 0, 0) + j[C_FOLD][h] * LJa[h] * kLosesLimp[p] + j[C_CALL][h] * showdown(b, p, LJa[h], LJb[h], LJt[h])
      + i[C_FOLD][h] * LIa[h] * kLosesLimp[p] + i[C_CALL][h] * lot(isoPot, p, LIa[h], LIs[h], 0, 0)
      + i[V_JAM][h] * (showdown(b, p, LQa[h], LQb[h], LQt[h]) + (LIa[h] - LQa[h]) * kWinsIso[p]);
  };
  /** The limper's counterfactual values (root limp, vs the BB's raise, vs his all-in) and the limp's best-response value. */
  const evaluateLimper = (sg: (s: Infoset) => Float64Array[]) => {
    if (!lb) return;
    limpMasses(sg);
    const { b, pot, isoPot, kLosesLimp, kWinsIso } = lb;
    const cfI = lb.vsI.cfv, cfJ = lb.vsLJ.cfv;
    for (let h = 0; h < N; h++) {
      const inv = invRowW[h];
      cfJ[C_FOLD][h] = inv * LJa[h] * kLosesLimp[k];
      cfJ[C_CALL][h] = inv * showdown(b, k, LJa[h], LJb[h], LJt[h]);
      cfI[C_FOLD][h] = inv * LIa[h] * kLosesLimp[k];
      cfI[C_CALL][h] = inv * lot(isoPot, k, LIa[h], LIs[h], 0, 0);
      cfI[V_JAM][h] = inv * (showdown(b, k, LQa[h], LQb[h], LQt[h]) + (LIa[h] - LQa[h]) * kWinsIso[k]);
      root.cfv[O_LIMP][h] = inv * limpValue(sg, h, k);
      brLimp[h] = inv * lot(pot, k, LCa[h], LCs[h], 0, 0) + best(lb.vsI, h) + best(lb.vsLJ, h);
    }
  };
  /** The BB's counterfactual values vs the limp and vs the limper's all-in over his raise. */
  const evaluateLimpBB = (sg: (s: Infoset) => Float64Array[], limps: Float64Array) => {
    if (!lb) return;
    const { b, pot, isoPot, kLosesLimp, kWinsIso, wL, wI, iso } = lb;
    const j = b.j, i = sg(lb.vsI), lj = sg(lb.vsLJ)[C_CALL], call = sg(lb.vsLR);
    for (const a of [XA, XS, XJa, XJb, XJt, XIa, XIs, XQa, XQb, XQt]) a.fill(0);
    for (let h = 0; h < N; h++) {
      const r = limps[h];
      if (!(r > 0)) continue;
      const row = h * N, rj = r * lj[h], rc = r * i[C_CALL][h], rq = r * i[V_JAM][h];
      for (let x = 0; x < N; x++) {
        const ix = row + x, wv = w[ix], ww = wWin[ix], wt = wTie[ix];
        XA[x] += wv * r; XS[x] += wL[ix] * r;
        XJa[x] += wv * rj; XJb[x] += ww * rj; XJt[x] += wt * rj;
        XIa[x] += wv * rc; XQa[x] += wv * rq; XQb[x] += ww * rq; XQt[x] += wt * rq;
      }
      if (iso !== null && rc > 0) for (let x = 0; x < N; x++) XIs[x] += wI[row + x] * rc;
    }
    const cf = lb.vsL.cfv, c4 = lb.vsLR.cfv;
    for (let x = 0; x < N; x++) {
      cf[L_CHECK][x] = lot(pot, j, XA[x], XS[x], 0, 0);
      cf[L_JAM][x] = (XA[x] - XJa[x]) * kLosesLimp[j] + showdown(b, j, XJa[x], XJb[x], XJt[x]);
      if (iso === null) continue;
      c4[C_FOLD][x] = XQa[x] * kWinsIso[j];
      c4[C_CALL][x] = showdown(b, j, XQa[x], XQb[x], XQt[x]);
      cf[L_ISO][x] = (XA[x] - XIa[x] - XQa[x]) * kLosesLimp[j] + lot(isoPot, j, XIa[x], XIs[x], 0, 0)
        + call[C_FOLD][x] * c4[C_FOLD][x] + call[C_CALL][x] * c4[C_CALL][x];
    }
  };

  /**
   * Non-linear payoffs: each responder's value of folding when k holds h, from the later responders' masses (backward,
   * per responder: tail = inv·branch value + P(the responder folds)·tail of the next one; after the last, k wins the
   * blinds). For the open jam and the raise.
   */
  const continuations = (sg: (s: Infoset) => Float64Array[]) => {
    for (let c = 0; c < nc; c++) {
      const p = branches[c].j;
      tailJ.fill(uSteal[p]);
      tailR.fill(uSteal[p]);
      for (let d = nc - 1; d > c; d--) {
        const bd = branches[d], M = mass[d];
        for (let h = 0; h < N; h++) {
          const inv = invRowW[h];
          tailJ[h] = inv * showdown(bd, p, M.ja[h], M.jb[h], M.jt[h]) + (1 - M.ja[h] * inv) * tailJ[h];
          if (allowRaise) tailR[h] = inv * branchValue(sg, d, h, p) + (1 - nonfoldR[d][h] * inv) * tailR[h];
        }
      }
      contJ[c].set(tailJ);
      contR[c].set(tailR);
    }
  };

  /**
   * Fills every infoset's counterfactual values for the profile `P` (cur or avg), plus the opener's root EVs
   * (evJam / evRaise) and, for the average profile (exploitability), brRaise (raise EV with the opener's best responses
   * at his later infosets).
   */
  const evaluate = (P: 'cur' | 'avg', side: 'both' | 'opener' | 'responders' = 'both') => {
    const sg = (s: Infoset) => s[P];
    if (side !== 'responders') evaluateOpener(sg, P === 'avg');
    if (side !== 'opener') {
      if (!pay.linear) continuations(sg);
      evaluateResponders(sg, sg(root));
    }
  };

  /** Every responder's masses (and nonfoldR) against the profile — evaluateOpener's first half. */
  const openerMasses = (sg: (s: Infoset) => Float64Array[]) => {
    for (let c = 0; c < nc; c++) {
      const M = mass[c];
      sums3(sg(vsJam[c])[C_CALL], w, wWin, wTie, M.ja, M.jb, M.jt);
      if (!allowRaise) continue;
      const vr = sg(vsRaise[c]);
      raiseMasses(c, vr, sg(vs4[c])[C_CALL], branches[c].fourBet !== null ? sg(vs4R[c]) : null);
      const nf = nonfoldR[c];
      for (let h = 0; h < N; h++) nf[h] = M.ca[h] + M.ra[h] + M.ta[h];
    }
  };

  /** The opener's counterfactual values (root, vs 3-bet, vs responder jam), the responders' reach RJ / RR and (withBr) brRaise. */
  const evaluateOpener = (sg: (s: Infoset) => Float64Array[], withBr: boolean) => {
    openerMasses(sg);
    if (allowRaise) for (let c = 0; c < nc; c++) {
      const b = branches[c], M = mass[c];
      const cf3 = vs3[c].cfv, cfRJ = vsRJ[c].cfv;
      for (let h = 0; h < N; h++) {
        cfRJ[C_FOLD][h] = M.ra[h] * b.kLosesOpen[k];
        cfRJ[C_CALL][h] = showdown(b, k, M.ra[h], M.rb[h], M.rt[h]);
      }
      if (b.threeBet === null) { for (const a of cf3) a.fill(0); continue; }
      for (let h = 0; h < N; h++) {
        const a = M.ta[h];
        cf3[T_FOLD][h] = a * b.kLosesOpen[k];
        cf3[T_CALL][h] = lot(b.tbp, k, a, M.ts[h], M.tw[h], M.tt[h]);
        cf3[T_JAM][h] = showdown(b, k, M.qa[h], M.qb[h], M.qt[h]) + (a - M.qa[h]) * b.kWins3bet[k];
      }
      if (b.fourBet === null) continue;
      // 4-bet to size: j folds (k wins the 3-bet), calls (4-bet pot) or 5-bet jams (k's vs-5-bet decision).
      const t5 = sg(vs5[c]), cf5 = vs5[c].cfv;
      for (let h = 0; h < N; h++) {
        const a = M.ta[h], aC = M.fa[h], a5 = M.va[h];
        cf5[C_FOLD][h] = a5 * b.kLoses4bet[k];
        cf5[C_CALL][h] = showdown(b, k, a5, M.vb[h], M.vt[h]);
        cf3[T_4BET][h] = (a - aC - a5) * b.kWins3bet[k] + lot(b.fbp, k, aC, M.fs[h], M.fw[h], M.ft[h])
          + t5[C_FOLD][h] * cf5[C_FOLD][h] + t5[C_CALL][h] * cf5[C_CALL][h];
      }
    }
    // Reach of each responder given h, and the opener's root values.
    for (let h = 0; h < N; h++) {
      const inv = invRowW[h];
      let pj = 1, pr = 1, ej = 0, er = 0, br = 0;
      for (let c = 0; c < nc; c++) {
        const b = branches[c], M = mass[c];
        const i = c * N + h;
        RJ[i] = pj; RR[i] = pr;
        const a = M.ja[h];
        ej += pj * inv * showdown(b, k, a, M.jb[h], M.jt[h]);
        pj *= 1 - a * inv;
        if (allowRaise) {
          const scale = pr * inv;
          const cf3 = vs3[c].cfv, cfRJ = vsRJ[c].cfv, t3 = sg(vs3[c]), rj = sg(vsRJ[c]);
          const srp = lot(b.srp, k, M.ca[h], M.cs[h], 0, 0);
          let later = rj[C_FOLD][h] * cfRJ[C_FOLD][h] + rj[C_CALL][h] * cfRJ[C_CALL][h];
          const has4 = b.fourBet !== null;
          if (b.threeBet !== null) {
            later += t3[T_FOLD][h] * cf3[T_FOLD][h] + t3[T_CALL][h] * cf3[T_CALL][h] + t3[T_JAM][h] * cf3[T_JAM][h];
            if (has4) later += t3[T_4BET][h] * cf3[T_4BET][h];
          }
          er += scale * (srp + later);
          // Best response: the SRP part + the best action at each of the opener's later infosets.
          if (withBr) {
            let br3 = 0;
            if (b.threeBet !== null) {
              br3 = Math.max(cf3[T_FOLD][h], cf3[T_CALL][h], cf3[T_JAM][h]);
              if (has4) {
                // The 4-bet with the best response at the opener's vs-5-bet decision.
                const t5 = sg(vs5[c]), cf5 = vs5[c].cfv;
                const v5 = t5[C_FOLD][h] * cf5[C_FOLD][h] + t5[C_CALL][h] * cf5[C_CALL][h];
                br3 = Math.max(br3, cf3[T_4BET][h] - v5 + Math.max(cf5[C_FOLD][h], cf5[C_CALL][h]));
              }
            }
            br += scale * (srp + (br3 + Math.max(cfRJ[C_FOLD][h], cfRJ[C_CALL][h])));
          }
          // Scale the opener's later counterfactual values by the opponents' reach (pr / W(h)).
          for (const a3 of cf3) a3[h] *= scale;
          for (const ar of cfRJ) ar[h] *= scale;
          if (has4) for (const a5 of vs5[c].cfv) a5[h] *= scale;
          pr *= 1 - nonfoldR[c][h] * inv;
        }
      }
      RJ[nc * N + h] = pj; RR[nc * N + h] = pr;
      evJam[h] = ej + pj * stealK;
      evRaise[h] = er + pr * stealK;
      brRaise[h] = br + pr * stealK;
    }
    root.cfv[O_FOLD].fill(foldK);
    root.cfv[O_JAM].set(evJam);
    root.cfv[O_RAISE].set(allowRaise ? evRaise : root.cfv[O_FOLD]);
    evaluateLimper(sg);
  };

  /** The responders' counterfactual values (vs open jam, vs raise, vs 4-bet jam) against the opener's profile. */
  const evaluateResponders = (sg: (s: Infoset) => Float64Array[], r0: Float64Array[]) => {
    const lin = pay.linear;
    if (lb) evaluateLimpBB(sg, r0[O_LIMP]);
    // Responder side: sums over h of w(h, x)·ρ(h)·(…), ρ = the opener's action × P(reach c | h).
    for (let c = 0; c < nc; c++) {
      const b = branches[c], j = b.j;
      // vs open jam (FJ: Σ w·ρ·the fold continuation, non-linear payoffs only).
      for (const a of accJ) a.fill(0);
      const cj0 = contJ[c];
      for (let h = 0; h < N; h++) {
        const r = r0[O_JAM][h] * RJ[c * N + h];
        if (!(r > 0)) continue;
        const row = h * N;
        const A0 = accJ[0], A1 = accJ[1], A2 = accJ[2];
        for (let x = 0; x < N; x++) { A0[x] += w[row + x] * r; A1[x] += wWin[row + x] * r; A2[x] += wTie[row + x] * r; }
        if (!lin) { const rf = r * cj0[h], A3 = accJ[3]; for (let x = 0; x < N; x++) A3[x] += w[row + x] * rf; }
      }
      const cj = vsJam[c].cfv;
      for (let x = 0; x < N; x++) {
        const a = accJ[0][x];
        cj[C_FOLD][x] = lin ? a * uSteal[j] : accJ[3][x];
        cj[C_CALL][x] = showdown(b, j, a, accJ[1][x], accJ[2][x]);
      }
      if (!allowRaise) continue;
      // vs raise (+ vs 4-bet jam, vs 4-bet to size).
      // One pass over x per opener class (QA P3-1a F-6). The complements are derived, not summed: the opener's vs-jam
      // fold = AR − call (his row sums to 1), his vs-3-bet fold = AR − call − jam − 4-bet.
      for (const a of acc) a.fill(0);
      const t3 = sg(vs3[c]), rj = sg(vsRJ[c]);
      const [AR, SR, C3, S3, J3, B3, T3, RJc, BRJ, TRJ, K4, S4, K5, B5, T5, W3c, T3c, W4, T4] = acc;
      const FR = accJ[3];
      if (!lin) FR.fill(0);
      const cr0 = contR[c];
      const has3 = b.threeBet !== null, has4 = b.fourBet !== null;
      const mix3 = has3 && b.tbp.mix, mix4 = has4 && b.fbp.mix;
      const w4 = b.w4, t3R = t3[T_4BET], t5C = sg(vs5[c])[C_CALL];
      const wS = b.wS, w3 = b.w3, hasS = wS.length > 0; // only a responder who may flat has an SRP table
      const rr0 = r0[O_RAISE], rjC = rj[C_CALL], t3C = t3[T_CALL], t3J = t3[T_JAM];
      for (let h = 0; h < N; h++) {
        const r = rr0[h] * RR[c * N + h];
        if (!(r > 0)) continue;
        const row = h * N;
        const rc = r * rjC[h];
        if (has3) {
          const c3 = r * t3C[h], j3 = r * t3J[h];
          for (let x = 0; x < N; x++) {
            const i = row + x, wv = w[i], ww = wWin[i], wt = wTie[i];
            AR[x] += wv * r;
            RJc[x] += wv * rc; BRJ[x] += ww * rc; TRJ[x] += wt * rc;
            C3[x] += wv * c3; S3[x] += w3[i] * c3;
            J3[x] += wv * j3; B3[x] += ww * j3; T3[x] += wt * j3;
          }
          if (mix3 && c3 > 0) for (let x = 0; x < N; x++) { W3c[x] += wWin[row + x] * c3; T3c[x] += wTie[row + x] * c3; }
          // The opener's 4-bet to size (K4: reach; S4: Σ w4; W4 / T4: all-in part of the called 4-bet pot; K5 / B5 /
          // T5: he calls the 5-bet jam), only for the hands that 4-bet at all.
          const r4 = has4 ? r * t3R[h] : 0;
          if (r4 > 0) {
            const r5 = r4 * t5C[h];
            if (r5 > 0) {
              for (let x = 0; x < N; x++) {
                const i = row + x, wv = w[i];
                K4[x] += wv * r4; S4[x] += w4[i] * r4;
                K5[x] += wv * r5; B5[x] += wWin[i] * r5; T5[x] += wTie[i] * r5;
              }
            } else {
              for (let x = 0; x < N; x++) { const i = row + x; K4[x] += w[i] * r4; S4[x] += w4[i] * r4; }
            }
            if (mix4) for (let x = 0; x < N; x++) { W4[x] += wWin[row + x] * r4; T4[x] += wTie[row + x] * r4; }
          }
        } else {
          for (let x = 0; x < N; x++) {
            const i = row + x, wv = w[i];
            AR[x] += wv * r;
            RJc[x] += wv * rc; BRJ[x] += wWin[i] * rc; TRJ[x] += wTie[i] * rc;
          }
        }
        if (hasS) for (let x = 0; x < N; x++) SR[x] += wS[row + x] * r;
        if (!lin) { const rf = r * cr0[h]; for (let x = 0; x < N; x++) FR[x] += w[row + x] * rf; }
      }
      const cr = vsRaise[c].cfv, c4 = vs4[c].cfv, s4 = sg(vs4[c]);
      const c4R = vs4R[c].cfv, s4R = sg(vs4R[c]);
      for (let x = 0; x < N; x++) {
        const RJf = AR[x] - RJc[x], F3 = AR[x] - C3[x] - J3[x] - K4[x];
        cr[R_FOLD][x] = lin ? AR[x] * uSteal[j] : FR[x];
        cr[R_CALL][x] = lot(b.srp, j, AR[x], SR[x], 0, 0);
        cr[R_JAM][x] = RJf * b.kLosesOpen[j] + showdown(b, j, RJc[x], BRJ[x], TRJ[x]);
        if (has3) {
          c4[C_CALL][x] = showdown(b, j, J3[x], B3[x], T3[x]);
          c4[C_FOLD][x] = J3[x] * b.kWins3bet[j];
          cr[R_3BET][x] = F3 * b.kLosesOpen[j] + lot(b.tbp, j, C3[x], S3[x], W3c[x], T3c[x])
            + s4[C_CALL][x] * c4[C_CALL][x] + s4[C_FOLD][x] * c4[C_FOLD][x];
          if (has4) {
            c4R[C_FOLD][x] = K4[x] * b.kWins3bet[j];
            c4R[C_CALL][x] = lot(b.fbp, j, K4[x], S4[x], W4[x], T4[x]);
            c4R[V_JAM][x] = (K4[x] - K5[x]) * b.kLoses4bet[j] + showdown(b, j, K5[x], B5[x], T5[x]);
            cr[R_3BET][x] += s4R[C_FOLD][x] * c4R[C_FOLD][x] + s4R[C_CALL][x] * c4R[C_CALL][x] + s4R[V_JAM][x] * c4R[V_JAM][x];
          }
        } else {
          c4[C_CALL][x] = c4[C_FOLD][x] = cr[R_3BET][x] = 0;
        }
      }
    }
  };

  /**
   * The value of reaching this sub-game (folded to k) for every seat under the average profile (evaluate('avg') must have
   * run last): Σ_h P(h)·[fold → foldValue, jam / raise → each seat's utility over the branches] — the next sub-game's
   * fold value in a backward solve (PREFLOP.md §9.5).
   */
  const seatValues = (foldValue: ArrayLike<number>): Float64Array => {
    const sg = (s: Infoset) => s.avg;
    const out = new Float64Array(n);
    const r0 = root.avg;
    for (let p = 0; p < n; p++) {
      let v = 0;
      for (let h = 0; h < N; h++) {
        const inv = invRowW[h];
        let pj = 1, pr = 1, vj = 0, vr = 0;
        const vl = lb ? inv * limpValue(sg, h, p) : 0;
        for (let c = 0; c < nc; c++) {
          const b = branches[c], M = mass[c];
          vj += pj * inv * showdown(b, p, M.ja[h], M.jb[h], M.jt[h]);
          pj *= 1 - M.ja[h] * inv;
          if (allowRaise) {
            vr += pr * inv * branchValue(sg, c, h, p);
            pr *= 1 - nonfoldR[c][h] * inv;
          }
        }
        vj += pj * uSteal[p];
        vr += pr * uSteal[p];
        v += (COMBOS[h] / HANDS) * (r0[O_FOLD][h] * foldValue[p] + r0[O_JAM][h] * vj + (allowRaise ? r0[O_RAISE][h] * vr : 0) + (lb ? r0[O_LIMP][h] * vl : 0));
      }
      out[p] = v;
    }
    return out;
  };

  const dot = (s: Infoset, P: 'cur' | 'avg', h: number) => {
    let v = 0;
    for (let a = 0; a < s.avail.length; a++) v += s[P][a][h] * s.cfv[a][h];
    return v;
  };
  const best = (s: Infoset, h: number) => {
    let v = -Infinity;
    for (let a = 0; a < s.avail.length; a++) if (s.avail[a] && s.cfv[a][h] > v) v = s.cfv[a][h];
    return v;
  };

  /** Exploitability of the average profile (evaluate('avg') must have run). */
  const exploitability = (): number => {
    let gain = 0;
    for (let h = 0; h < N; h++) {
      const brRoot = Math.max(foldK, evJam[h], allowRaise ? brRaise[h] : -Infinity, lb ? brLimp[h] : -Infinity);
      gain += (COMBOS[h] / HANDS) * (brRoot - dot(root, 'avg', h));
    }
    for (let c = 0; c < nc; c++) {
      const s = vsRaise[c], s4 = vs4[c], has3 = branches[c].threeBet !== null;
      for (let x = 0; x < N; x++) {
        let g2 = best(vsJam[c], x) - dot(vsJam[c], 'avg', x);
        if (allowRaise) {
          const cf = s.cfv;
          let br = Math.max(cf[R_FOLD][x], s.avail[R_CALL] ? cf[R_CALL][x] : -Infinity, cf[R_JAM][x]);
          if (has3) {
            let v3 = cf[R_3BET][x] - dot(s4, 'avg', x) + best(s4, x);
            if (branches[c].fourBet !== null) v3 += best(vs4R[c], x) - dot(vs4R[c], 'avg', x);
            br = Math.max(br, v3);
          }
          g2 += br - dot(s, 'avg', x);
        }
        gain += g2 / PAIRS;
      }
    }
    if (lb) for (let x = 0; x < N; x++) {
      const cf = lb.vsL.cfv;
      let br = Math.max(cf[L_CHECK][x], cf[L_JAM][x]);
      if (lb.iso !== null) br = Math.max(br, cf[L_ISO][x] - dot(lb.vsLR, 'avg', x) + best(lb.vsLR, x));
      gain += (br - dot(lb.vsL, 'avg', x)) / PAIRS;
    }
    return gain;
  };

  const average = () => {
    for (const s of all) ownReachAverage(s.acc, s.cur, s.avg);
  };

  const openerSets = [root, ...vs3, ...vsRJ, ...vs5, ...(lb ? [lb.vsI, lb.vsLJ] : [])];
  const responderSets = [...vsJam, ...vsRaise, ...vs4, ...vs4R, ...(lb ? [lb.vsL, lb.vsLR] : [])];
  const reach5 = new Float64Array(N);
  // Average strategies, weighted by t × own reach: the opener's raise probability for his later infosets, the 3-bet
  // probability for vs 4-bet.
  const accumulateOpener = (t: number) => {
    accumulateAverage(root.acc, root.cur, t, null);
    if (lb) for (const s of [lb.vsI, lb.vsLJ]) accumulateAverage(s.acc, s.cur, t, root.cur[O_LIMP]);
    if (allowRaise) for (let c = 0; c < nc; c++) {
      accumulateAverage(vs3[c].acc, vs3[c].cur, t, root.cur[O_RAISE]);
      accumulateAverage(vsRJ[c].acc, vsRJ[c].cur, t, root.cur[O_RAISE]);
      if (branches[c].fourBet === null) continue;
      for (let h = 0; h < N; h++) reach5[h] = root.cur[O_RAISE][h] * vs3[c].cur[T_4BET][h];
      accumulateAverage(vs5[c].acc, vs5[c].cur, t, reach5);
    }
  };
  const accumulateResponders = (t: number) => {
    if (lb) {
      accumulateAverage(lb.vsL.acc, lb.vsL.cur, t, null);
      accumulateAverage(lb.vsLR.acc, lb.vsLR.cur, t, lb.vsL.cur[L_ISO]);
    }
    for (let c = 0; c < nc; c++) {
      accumulateAverage(vsJam[c].acc, vsJam[c].cur, t, null);
      if (!allowRaise) continue;
      accumulateAverage(vsRaise[c].acc, vsRaise[c].cur, t, null);
      accumulateAverage(vs4[c].acc, vs4[c].cur, t, vsRaise[c].cur[R_3BET]);
      if (branches[c].fourBet !== null) accumulateAverage(vs4R[c].acc, vs4R[c].cur, t, vsRaise[c].cur[R_3BET]);
    }
  };

  // --- The result's nodes: infoset + action slots in the result's action order, per responder seat.
  const bySeat = <T>(f: (c: number) => T | null): (T | null)[] => Array.from({ length: n }, (_, j) => (j > k ? f(j - k - 1) : null));
  const has3 = (c: number) => allowRaise && branches[c].threeBet !== null;
  const has4 = (c: number) => allowRaise && branches[c].fourBet !== null;
  const views: { open: View } & Record<PreflopSeatNode, (View | null)[]> = {
    open: { s: root, slots: lb ? [O_FOLD, O_LIMP, O_RAISE, O_JAM] : allowRaise ? [O_FOLD, O_RAISE, O_JAM] : [O_FOLD, O_JAM] },
    vsJam: bySeat((c) => ({ s: vsJam[c], slots: [C_FOLD, C_CALL] })),
    vsRaise: bySeat((c) => (allowRaise ? { s: vsRaise[c], slots: [R_FOLD, R_CALL, R_3BET, R_JAM].filter((a) => vsRaise[c].avail[a]) } : null)),
    vs3bet: bySeat((c) => (has3(c) ? { s: vs3[c], slots: has4(c) ? [T_FOLD, T_CALL, T_4BET, T_JAM] : [T_FOLD, T_CALL, T_JAM] } : null)),
    vsResponderJam: bySeat((c) => (allowRaise ? { s: vsRJ[c], slots: [C_FOLD, C_CALL] } : null)),
    vs4bet: bySeat((c) => (has3(c) ? { s: vs4[c], slots: [C_FOLD, C_CALL] } : null)),
    vs4betRaise: bySeat((c) => (has4(c) ? { s: vs4R[c], slots: [C_FOLD, C_CALL, V_JAM] } : null)),
    vs5bet: bySeat((c) => (has4(c) ? { s: vs5[c], slots: [C_FOLD, C_CALL] } : null)),
    vsLimp: bySeat(() => lb && { s: lb.vsL, slots: lb.iso !== null ? [L_CHECK, L_ISO, L_JAM] : [L_CHECK, L_JAM] }),
    vsIso: bySeat(() => (lb && lb.iso !== null ? { s: lb.vsI, slots: [C_FOLD, C_CALL, V_JAM] } : null)),
    vsLimpJam: bySeat(() => lb && { s: lb.vsLJ, slots: [C_FOLD, C_CALL] }),
    vsLimpRaise: bySeat(() => (lb && lb.iso !== null ? { s: lb.vsLR, slots: [C_FOLD, C_CALL] } : null)),
  };

  /** Reach weights of responder c's infosets under the average profile (Σ_h w·the opener's action·reach, per x). */
  const reachWeights = (c: number) => {
    const r0 = root.avg;
    const AJ = new Float64Array(N), AR = new Float64Array(N), J3 = new Float64Array(N), K4 = new Float64Array(N);
    for (let h = 0; h < N; h++) {
      const rj = r0[O_JAM][h] * RJ[c * N + h], rr = r0[O_RAISE][h] * RR[c * N + h];
      if (!(rj > 0) && !(rr > 0)) continue;
      const row = h * N;
      const j3 = rr * vs3[c].avg[T_JAM][h], k4 = rr * vs3[c].avg[T_4BET][h];
      for (let x = 0; x < N; x++) { const wv = w[row + x]; AJ[x] += wv * rj; AR[x] += wv * rr; J3[x] += wv * j3; K4[x] += wv * k4; }
    }
    return { AJ, AR, J3, K4 };
  };

  /**
   * Conditional EVs (final stacks) of the result's `keys` nodes vs the average profile (evaluate('avg') must have run
   * last), one row per action slot of the view; seat-indexed (null where the view is) for the responder nodes. Only the
   * nodes asked for are computed (and the reach weights only when a responder node needs them).
   */
  const nodeEvs = <K extends NodeKey>(keys: readonly K[]): Pick<NodeEvs, K> => {
    const evs = ({ slots }: View, ev: (a: number, h: number) => number) => slots.map((a) => Float64Array.from({ length: N }, (_, h) => ev(a, h)));
    const cond = (s: Infoset, weight: (h: number) => number, fallback: number) => (a: number, h: number) => {
      const wt = weight(h);
      return wt > 0 ? s.cfv[a][h] / wt : fallback;
    };
    const reachW: ReturnType<typeof reachWeights>[] = [];
    const rw = (c: number) => (reachW[c] ??= reachWeights(c));
    // The opener's later infosets: cfvs were scaled by pr / W(h); the conditional weight is that scale × n3 / nRJ.
    const scaleOf = (c: number, h: number) => RR[c * N + h] * invRowW[h];
    const seat = (key: PreflopSeatNode, ev: (c: number) => (a: number, h: number) => number) =>
      bySeat((c) => { const v = views[key][k + 1 + c]; return v && evs(v, ev(c)); });
    const build: { [P in NodeKey]: () => NodeEvs[P] } = {
      open: () => evs(views.open, (a, h) => root.cfv[a][h]),
      vsJam: () => seat('vsJam', (c) => cond(vsJam[c], (x) => rw(c).AJ[x], uSteal[branches[c].j])),
      vsRaise: () => seat('vsRaise', (c) => cond(vsRaise[c], (x) => rw(c).AR[x], uSteal[branches[c].j])),
      vs3bet: () => seat('vs3bet', (c) => cond(vs3[c], (h) => scaleOf(c, h) * mass[c].ta[h], branches[c].kLosesOpen[k])),
      vs4bet: () => seat('vs4bet', (c) => cond(vs4[c], (x) => rw(c).J3[x], branches[c].kWins3bet[branches[c].j])),
      vsResponderJam: () => seat('vsResponderJam', (c) => cond(vsRJ[c], (h) => scaleOf(c, h) * mass[c].ra[h], branches[c].kLosesOpen[k])),
      vs4betRaise: () => seat('vs4betRaise', (c) => cond(vs4R[c], (x) => rw(c).K4[x], branches[c].kWins3bet[branches[c].j])),
      vs5bet: () => seat('vs5bet', (c) => cond(vs5[c], (h) => scaleOf(c, h) * mass[c].va[h], branches[c].kLoses4bet[k])),
      // The limp branch: XA / XQa are the BB's reach weights (evaluateLimpBB), LIa / LJa the limper's.
      vsLimp: () => seat('vsLimp', (c) => cond(lb!.vsL, (x) => XA[x], uSteal[branches[c].j])),
      vsIso: () => seat('vsIso', () => cond(lb!.vsI, (h) => invRowW[h] * LIa[h], lb!.kLosesLimp[k])),
      vsLimpJam: () => seat('vsLimpJam', () => cond(lb!.vsLJ, (h) => invRowW[h] * LJa[h], lb!.kLosesLimp[k])),
      vsLimpRaise: () => seat('vsLimpRaise', (c) => cond(lb!.vsLR, (x) => XQa[x], lb!.kWinsIso[branches[c].j])),
    };
    const out = {} as Pick<NodeEvs, K>;
    for (const key of keys) out[key] = build[key]() as Pick<NodeEvs, K>[K];
    return out;
  };

  /** Output: average strategies and conditional EVs (final stacks) vs the average profile (evaluate('avg') must have run last). */
  const result = (expl: number, iterations: number, target: number, converged: boolean): PreflopOpenerResult => {
    const ev = nodeEvs(NODE_KEYS);
    const node = ({ s, slots }: View, evs: Float64Array[], actions: PfAction[], sizes: number[]): PreflopNodeSolution => ({
      actions, sizes, freq: slots.map((a) => Float64Array.from(s.avg[a])), ev: evs,
    });
    const foldCall = (key: 'vsJam' | 'vs4bet' | 'vsResponderJam' | 'vs5bet' | 'vsLimpJam' | 'vsLimpRaise') => ev[key].map((e, j) => e && node(views[key][j]!, e, ['fold', 'call'], [0, 0]));
    const raiseActs: PfAction[] = ['fold', 'call', 'raise', 'allin'];
    return {
      n, k, labels: positionLabels(n), stackBb: g.stackBb,
      open: lb ? node(views.open, ev.open, ['fold', 'call', 'raise', 'allin'], [0, 1, o, live[k]])
        : node(views.open, ev.open, allowRaise ? ['fold', 'raise', 'allin'] : ['fold', 'allin'], allowRaise ? [0, o, live[k]] : [0, live[k]]),
      vsRaise: ev.vsRaise.map((e, j) => {
        if (!e) return null;
        const v = views.vsRaise[j]!, b = branches[j - k - 1];
        const sizes = [0, 0, b.threeBet ?? 0, live[b.j]];
        return node(v, e, v.slots.map((a) => raiseActs[a]), v.slots.map((a) => sizes[a]));
      }),
      vsJam: foldCall('vsJam'),
      vs3bet: ev.vs3bet.map((e, j) => {
        if (!e) return null;
        const y = branches[j - k - 1].fourBet;
        return y === null ? node(views.vs3bet[j]!, e, ['fold', 'call', 'allin'], [0, 0, live[k]])
          : node(views.vs3bet[j]!, e, ['fold', 'call', 'raise', 'allin'], [0, 0, y, live[k]]);
      }),
      vs4bet: foldCall('vs4bet'),
      vsResponderJam: foldCall('vsResponderJam'),
      vs4betRaise: ev.vs4betRaise.map((e, j) => e && node(views.vs4betRaise[j]!, e, ['fold', 'call', 'allin'], [0, 0, live[j]])),
      vs5bet: foldCall('vs5bet'),
      vsLimp: ev.vsLimp.map((e, j) => e && (sz.iso !== null ? node(views.vsLimp[j]!, e, ['call', 'raise', 'allin'], [0, sz.iso, live[j]])
        : node(views.vsLimp[j]!, e, ['call', 'allin'], [0, live[j]]))),
      vsIso: ev.vsIso.map((e, j) => e && node(views.vsIso[j]!, e, ['fold', 'call', 'allin'], [0, 0, live[k]])),
      vsLimpJam: foldCall('vsLimpJam'),
      vsLimpRaise: foldCall('vsLimpRaise'),
      exploitability: expl, iterations, converged, target,
    };
  };

  /**
   * QA dogfood 2026-12-10 P-1: the average strategy at a later decision is weighted by the class's own reach, so a class
   * that raised in the first (uniform) iterations and then stopped keeps those early continuations (BTN 25bb: 54s called
   * a reshove 35% at −4bb, its raise EV read −0.94bb instead of −0.34bb). Rows whose own reach is below
   * PREFLOP_REACH_EPS — the opener's vs 3-bet / vs responder jam rows (own reach: his raise) and the responder's vs
   * 4-bet rows (own reach: his 3-bet) — and the rows marked in `extra` are set to the pure best response to the
   * profile (counterfactual values of the last evaluate('avg'), ties to the first action). The EV of an action a class
   * (almost) never takes then means "this action + the best continuation". Changes the profile by < ε × reach on those
   * rows only; the caller evaluates again.
   */
  const publishBestResponses = (extra: PreflopUnreached | null, eps = PREFLOP_REACH_EPS, side: 'both' | 'opener' | 'responders' = 'both') => {
    // `adj` (slot a's extra value per class) lets a row's choice see a later fill: see the vs 3-bet rows below.
    const fill = (v: View | null, own: ArrayLike<number>, mask: Uint8Array | null | undefined, adj?: { a: number; d: Float64Array }) => {
      if (!v) return;
      const { s, slots } = v;
      const val = (a: number, h: number) => s.cfv[a][h] + (adj && adj.a === a ? adj.d[h] : 0);
      for (let h = 0; h < N; h++) {
        if (!(own[h] < eps) && !mask?.[h]) continue;
        let b = slots[0];
        for (const a of slots) if (val(a, h) > val(b, h)) b = a;
        for (const a of slots) s.avg[a][h] = a === b ? 1 : 0;
      }
    };
    if (!allowRaise) return;
    if (lb) {
      const j = k + 1;
      if (side !== 'responders') {
        fill(views.vsIso[j], root.avg[O_LIMP], extra?.vsIso[j]);
        fill(views.vsLimpJam[j], root.avg[O_LIMP], extra?.vsLimpJam[j]);
      }
      if (side !== 'opener') {
        fill(views.vsLimpRaise[j], lb.vsL.avg[L_ISO], extra?.vsLimpRaise[j]);
        fill(views.vsLimp[j], ONE, extra?.vsLimp[j]);
      }
    }
    const raise = root.avg[O_RAISE];
    for (let c = 0; c < nc; c++) {
      const j = k + 1 + c;
      if (side !== 'responders') {
        // Deepest first: the vs-5-bet rows (own reach: raise × 4-bet), then vs 3-bet. cf3[T_4BET] was computed with the
        // vs-5-bet rows before their fill (QA B-44a R-1: on the grid path all-zero rows, i.e. a 5-bet jam read as 0
        // chips), so the vs 3-bet choice values the 4-bet with the best continuation at vs 5-bet, as exploitability does.
        let adj: { a: number; d: Float64Array } | undefined;
        if (views.vs5bet[j]) {
          const t5 = vs5[c].avg, cf5 = vs5[c].cfv;
          const d = new Float64Array(N);
          for (let h = 0; h < N; h++) {
            d[h] = Math.max(cf5[C_FOLD][h], cf5[C_CALL][h]) - t5[C_FOLD][h] * cf5[C_FOLD][h] - t5[C_CALL][h] * cf5[C_CALL][h];
          }
          adj = { a: T_4BET, d };
          const own = Float64Array.from(raise, (r, h) => r * vs3[c].avg[T_4BET][h]);
          fill(views.vs5bet[j], own, extra?.vs5bet[j]);
        }
        fill(views.vs3bet[j], raise, extra?.vs3bet[j], adj);
        fill(views.vsResponderJam[j], raise, extra?.vsResponderJam[j]);
      }
      if (side === 'opener') continue;
      fill(views.vs4bet[j], vsRaise[c].avg[R_3BET], extra?.vs4bet[j]);
      fill(views.vs4betRaise[j], vsRaise[c].avg[R_3BET], extra?.vs4betRaise[j]);
      // Rows of the first decisions are only filled when the caller marks them (unstored grid rows).
      fill(views.vsJam[j], ONE, extra?.vsJam[j]);
      fill(views.vsRaise[j], ONE, extra?.vsRaise[j]);
    }
  };

  const snapshot = () => all.map((s) => s.avg.map((a) => Float64Array.from(a)));
  const restore = (snap: Float64Array[][]) => all.forEach((s, i) => s.avg.forEach((a, x) => a.set(snap[i][x])));
  /** Every result node's view with its conditional EVs (nodeEvs; seat-indexed nodes flattened). */
  const viewEvs = (): [View, Float64Array[]][] => {
    const ev = nodeEvs(NODE_KEYS);
    const out: [View, Float64Array[]][] = [[views.open, ev.open]];
    for (const key of PREFLOP_SEAT_NODES) views[key].forEach((v, j) => { const e = ev[key][j]; if (v && e) out.push([v, e]); });
    return out;
  };

  /**
   * QA P3-1b P-4 (up to PURIFY_PASSES passes): sets to 0 every published frequency in (0, PREFLOP_SLIVER_FREQ) on an action whose conditional EV is
   * more than PREFLOP_SLIVER_EV below the row's best (rows renormalized), then re-publishes the best-response rows and
   * re-evaluates. Kept only when the exploitability does not rise; returns the exploitability of the profile left in
   * place (evaluate('avg') has run on it).
   */
  const purifySlivers = (expl: number): number => {
    for (let pass = 0; pass < PURIFY_PASSES; pass++) {
      const e = purifyOnce(expl);
      if (e === null) break;
      expl = e;
    }
    return expl;
  };
  /** One purification pass: the new exploitability, or null when nothing was cut or the cut was undone. */
  const purifyOnce = (expl: number): number | null => {
    const snap = snapshot();
    let changed = false;
    for (const [{ s, slots }, ev] of viewEvs()) {
      for (let h = 0; h < N; h++) {
        let best = -Infinity;
        for (let i = 0; i < slots.length; i++) best = Math.max(best, ev[i][h]);
        let cut = false;
        for (let i = 0; i < slots.length; i++) {
          const f = s.avg[slots[i]][h];
          if (f > 0 && f < PREFLOP_SLIVER_FREQ && ev[i][h] < best - PREFLOP_SLIVER_EV) { s.avg[slots[i]][h] = 0; cut = true; }
        }
        if (!cut) continue;
        changed = true;
        let sum = 0;
        for (const a of slots) sum += s.avg[a][h];
        for (const a of slots) s.avg[a][h] /= sum;
      }
    }
    if (!changed) return null;
    evaluate('avg');
    publishBestResponses(null);
    evaluate('avg');
    const e2 = exploitability();
    if (e2 <= expl) return e2;
    restore(snap);
    evaluate('avg');
    return null;
  };

  /**
   * The result of the profile in place (evaluate('avg') must have run last) with the EVs as shown (QA P3-1b P-3): the
   * opener's open EVs with his best-response continuations (vs 3-bet / vs responder jam) on every row he raises less
   * than PREFLOP_DISPLAY_EPS, the responders' vs-raise EVs with theirs (vs 4-bet) below it in own 3-bet frequency — the
   * opponents' strategies unchanged in each case. Frequencies, the other nodes' EVs and the exploitability are those of
   * the profile. Leaves the subgame's profile modified (callers build one result per subgame).
   */
  const publish = (expl: number, iterations: number, target: number, converged: boolean): PreflopOpenerResult => {
    const res = result(expl, iterations, target, converged);
    if (!allowRaise) return res;
    const snap = snapshot();
    publishBestResponses(null, PREFLOP_DISPLAY_EPS, 'opener');
    evaluate('avg');
    const open = nodeEvs(['open']).open;
    restore(snap);
    // The responders' best responses are taken against the opener's own (restored) strategy, not the one just filled.
    evaluate('avg');
    publishBestResponses(null, PREFLOP_DISPLAY_EPS, 'responders');
    evaluate('avg');
    const resp = nodeEvs(['vsRaise', 'vsLimp']);
    const shown = (key: 'vsRaise' | 'vsLimp') => res[key].map((s, j) => (s && resp[key][j] ? { ...s, ev: resp[key][j]! } : s));
    return { ...res, open: { ...res.open, ev: open }, vsRaise: shown('vsRaise'), vsLimp: shown('vsLimp') };
  };

  return {
    all, views, evaluate, exploitability, average, openerSets, responderSets, accumulateOpener, accumulateResponders, publishBestResponses,
    purifySlivers, publish, seatValues, foldK,
  };
}
