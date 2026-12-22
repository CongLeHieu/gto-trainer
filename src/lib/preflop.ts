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
 * behind were never at risk; at SPR ≈ 1 they almost always go in. A called 3-bet / 4-bet pot (never a single-raised pot,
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
}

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
  /** k: fold / raise / allin (no raise when allowRaise is false). */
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
  if (!isNum(g.stackBb) || g.stackBb < PREFLOP_MIN_STACK || g.stackBb > PREFLOP_MAX_STACK) err.push(`Stack phải từ ${PREFLOP_MIN_STACK} đến ${PREFLOP_MAX_STACK}bb`);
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
/** A non-all-in 4-bet exists only when it is at most this share of the effective live stack (else: 4-bet jam only). */
export const FOUR_BET_MAX_SHARE = 0.4;

/**
 * Sizes of opener k's sub-game (PREFLOP.md §1.2 / §9.1): the open (setting; SB open = setting + 1 at n ≥ 3), the 3-bet
 * of each responder j (3× the open in position, 4× out of position, rounded to 0.5bb; null for j ≤ k or when it
 * exceeds a third of the effective live stack), the opener's 4-bet over that 3-bet (FOUR_BET_IP / FOUR_BET_OOP × the
 * 3-bet, rounded to 0.5bb; null without a 3-bet, with `fourBet: false` or above FOUR_BET_MAX_SHARE of the effective
 * live stack) and every seat's all-in (its live stack).
 */
export function preflopSizes(
  g: PreflopGame, k: number, { live } = posts(multiGame(g)),
): { open: number; threeBet: (number | null)[]; fourBet: (number | null)[]; allIn: number[] } {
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
  return { open, threeBet, fourBet, allIn: live };
}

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

/** Cache key of an opener sub-game (n, S, ante, open, realization, allowRaise, k). */
export function preflopKey(g: PreflopGame, k: number): string {
  return JSON.stringify([g.n, g.stackBb, g.ante.type, g.ante.amount, g.openBb, model(g), g.allowRaise !== false, g.flats ?? 'bb', g.fourBet !== false, k]);
}

/** Terminal types of an opener sub-game (PREFLOP.md §5.2). */
export type PfTerminal =
  | 'openJamSteal' | 'openJamShowdown' | 'raiseSteal' | 'srp' | 'threeBetFold' | 'threeBetPot'
  | 'fourBetJamFold' | 'fourBetJamShowdown' | 'responderJamFold' | 'responderJamShowdown'
  | 'fourBetFold' | 'fourBetPot' | 'fiveBetFold' | 'fiveBetShowdown';
export const PF_TERMINALS: PfTerminal[] = [
  'openJamSteal', 'openJamShowdown', 'raiseSteal', 'srp', 'threeBetFold', 'threeBetPot', 'fourBetJamFold', 'fourBetJamShowdown',
  'responderJamFold', 'responderJamShowdown', 'fourBetFold', 'fourBetPot', 'fiveBetFold', 'fiveBetShowdown',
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
 * `outcome`: showdowns: 'k' | 'j' | 'tie' (winner); called pots ('srp', 'threeBetPot', 'fourBetPot'): k's effective
 * share σ of the pot (0..1; calledPot: the stack-off mixture).
 * Uncontested pots: the winner takes back his own chips plus everything else posted. Folded seats keep stack − ante −
 * blind. Showdowns / steals: pushfoldMulti's accounting (excess of a bigger stack returned). `ctx`: terminalCtx(g, k).
 */
export function terminalStacks(
  g: PreflopGame, k: number, j: number, t: PfTerminal, outcome: 'k' | 'j' | 'tie' | number = 'k', { mg, pg, sz }: TerminalCtx = terminalCtx(g, k),
): number[] {
  const { blind, ante, live } = pg;
  if (t === 'openJamSteal' || t === 'raiseSteal') return stealStacks(mg, k, pg);
  if (t === 'openJamShowdown' || t === 'fourBetJamShowdown' || t === 'responderJamShowdown' || t === 'fiveBetShowdown') {
    return outcome === 'tie' ? tieStacks(mg, k, j, pg) : showdownStacks(mg, k, j, outcome === 'j' ? j : k, pg);
  }
  const x = sz.threeBet[j] ?? threeBetSize(g.n, k, j, sz.open);
  const y = sz.fourBet[j] ?? fourBetSize(g.n, k, j, x);
  // Dead money of a k vs j pot: every ante + the blinds of the other (folded) seats.
  let dead = 0;
  for (let p = 0; p < g.n; p++) dead += ante[p] + (p === k || p === j ? 0 : blind[p]);
  const out = mg.stacks.map((s, p) => s - ante[p] - blind[p]);
  const uncontested = (w: number, l: number, lost: number) => { out[l] = live[l] - lost; out[w] = live[w] + lost + dead; };
  const called = (inv: number, stackOff = true) => {
    const share = typeof outcome === 'number' ? outcome : 0.5;
    const { invEff, potEff } = calledPot(model(g), inv, Math.min(live[k], live[j]), dead, stackOff);
    out[k] = live[k] - invEff + share * potEff;
    out[j] = live[j] - invEff + (1 - share) * potEff;
  };
  if (t === 'srp') called(sz.open, false);
  else if (t === 'threeBetPot') called(x);
  else if (t === 'threeBetFold') uncontested(j, k, sz.open);
  else if (t === 'fourBetPot') called(y);
  else if (t === 'fourBetJamFold' || t === 'fourBetFold') uncontested(k, j, x);
  else if (t === 'fiveBetFold') uncontested(j, k, y);
  else uncontested(j, k, sz.open); // responderJamFold
  return out;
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
const O_FOLD = 0, O_RAISE = 1, O_JAM = 2; // opener root
const R_FOLD = 0, R_CALL = 1, R_3BET = 2, R_JAM = 3; // responder vs raise
const C_FOLD = 0, C_CALL = 1; // two-way call / fold infosets
const T_FOLD = 0, T_CALL = 1, T_JAM = 2, T_4BET = 3; // opener vs 3-bet (slot 3, the 4-bet to size, added in batch 2)
const V_JAM = 2; // responder vs 4-bet to size: C_FOLD | C_CALL | V_JAM (5-bet jam)

/** Constants of one responder's branch (final stacks of k and j at each terminal type). */
interface Branch {
  j: number;
  ip: boolean;
  threeBet: number | null;
  /** The opener's 4-bet to size over the 3-bet (null: 4-bet jam only). */
  fourBet: number | null;
  /** Showdown final stacks: [k wins, j wins, tie] for k and for j. */
  sdK: [number, number, number];
  sdJ: [number, number, number];
  /** Called pots: final stacks of k / j at k's share 0, and the pot (final_k = k0 + share·pot, final_j = j0 − share·pot). */
  srpK0: number; srpJ0: number; srpPot: number;
  tbpK0: number; tbpJ0: number; tbpPot: number;
  /** Uncontested pots. */
  kLosesOpen: number; jWinsOpen: number; // 3-bet folded to / jam over the raise folded to
  kWins3bet: number; jLoses3bet: number; // 4-bet (jam or to size) folded to
  kLoses4bet: number; jWins4bet: number; // 5-bet jam folded to
  /** Called 4-bet pot (as the other called pots). */
  fbpK0: number; fbpJ0: number; fbpPot: number;
  foldJ: number;
  /** w × k's realized share (SRP / 3-bet pot), indexed [h_k * N + x_j]. */
  wS: Float64Array;
  w3: Float64Array;
  /** Same for the 4-bet pot (empty without a 4-bet to size). */
  w4: Float64Array;
}

/** Vietnamese validation messages of an opener sub-game (the game and the opener k = 0 … n − 2); empty = valid. */
export function preflopOpenerErrors(g: PreflopGame, k: number): string[] {
  const errors = preflopGameErrors(g);
  if (!(Number.isInteger(k) && k >= 0 && k <= g.n - 2)) errors.push('Vị trí người open không hợp lệ');
  return errors;
}

/** The Study-facing infoset kinds of a result, per responder seat (PreflopOpenerResult minus `open`). */
export type PreflopSeatNode = 'vsJam' | 'vsRaise' | 'vs3bet' | 'vsResponderJam' | 'vs4bet' | 'vs4betRaise' | 'vs5bet';
export const PREFLOP_SEAT_NODES: PreflopSeatNode[] = ['vsJam', 'vsRaise', 'vs3bet', 'vsResponderJam', 'vs4bet', 'vs4betRaise', 'vs5bet'];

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
  opts: { target?: number; maxIterations?: number; onProgress?: (it: number, cap: number, expl: number) => void } = {},
): PreflopOpenerResult {
  const sg = preflopSubgame(m, g, k);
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
  meta: { iterations: number; target: number },
): PreflopOpenerResult {
  const sg = preflopSubgame(m, g, k);
  const { views } = sg;
  // Infosets the profile does not give (e.g. vs 3-bet without a 3-bet) keep the solver's untouched uniform strategy.
  for (const s of sg.all) s.cur.forEach((c, a) => s.avg[a].set(c));
  const put = (v: View | null, rows: ArrayLike<number>[] | null | undefined) => {
    if (!v || !rows) return;
    if (rows.length !== v.slots.length) throw new Error('profile: wrong action count');
    v.slots.forEach((a, i) => v.s.avg[a].set(rows[i]));
  };
  put(views.open, profile.open);
  for (const key of PREFLOP_SEAT_NODES) views[key].forEach((v, j) => put(v, profile[key][j]));
  sg.evaluate('avg');
  sg.publishBestResponses(unreached);
  sg.evaluate('avg');
  const expl = sg.exploitability();
  return sg.publish(expl, meta.iterations, meta.target, expl <= PREFLOP_TARGET);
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
function preflopSubgame(m: TieEquityMatrix, g: PreflopGame, k: number) {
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
  const foldK = live[k] - blind[k]; // a folded opener keeps stack − ante − blind
  const ts = (j: number, t: PfTerminal, outcome?: 'k' | 'j' | 'tie' | number) => terminalStacks(g, k, j, t, outcome, ctx);
  const steal = ts(k, 'openJamSteal');
  const stealK = steal[k];

  // --- Per responder constants and share tables (the SRP table only for a responder who may flat)
  const canFlat = (j: number) => g.flats === 'all' || j === n - 1;
  const branches: Branch[] = [];
  for (let c = 0; c < nc; c++) {
    const j = k + 1 + c;
    const ip = inPosition(n, k, j);
    const tb = allowRaise ? sz.threeBet[j] : null;
    const fb = allowRaise ? sz.fourBet[j] : null;
    const sk = ts(j, 'openJamShowdown', 'k'), sj = ts(j, 'openJamShowdown', 'j'), st = ts(j, 'openJamShowdown', 'tie');
    const s0 = ts(j, 'srp', 0), s1 = ts(j, 'srp', 1);
    const t0 = ts(j, 'threeBetPot', 0), t1 = ts(j, 'threeBetPot', 1);
    const tf = ts(j, 'threeBetFold');
    const ff = ts(j, 'fourBetJamFold');
    const f5 = ts(j, 'fiveBetFold');
    const q0 = ts(j, 'fourBetPot', 0), q1 = ts(j, 'fourBetPot', 1);
    const E = Math.min(live[k], live[j]);
    let dead = 0;
    for (let p = 0; p < n; p++) dead += ctx.pg.ante[p] + (p === k || p === j ? 0 : blind[p]);
    // w × k's effective share σ (calledPot): the realized share of the current pot, mixed with the all-in equity at low SPR.
    const tables = (inv: number, stackOff = true) => {
      const { phi, pot, potAI, potEff, depth } = calledPot(rm, inv, E, dead, stackOff);
      const out = new Float64Array(N * N);
      const rK = new Float64Array(N), rJ = new Float64Array(N);
      for (let h = 0; h < N; h++) { rK[h] = realizationFactor(rm, h, !ip, depth); rJ[h] = realizationFactor(rm, h, ip, depth); }
      const eh = stretchedEquities(m, 1 + depth * (rm.gamma - 1));
      const eq = m.eq;
      if (phi > 0) {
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
    const srpPot = s1[k] - s0[k];
    const tbpPot = t1[k] - t0[k];
    const fbpPot = q1[k] - q0[k];
    branches.push({
      j, ip, threeBet: tb, fourBet: fb,
      sdK: [sk[k], sj[k], st[k]], sdJ: [sk[j], sj[j], st[j]],
      srpK0: s0[k], srpJ0: s0[j], srpPot, tbpK0: t0[k], tbpJ0: t0[j], tbpPot,
      kLosesOpen: tf[k], jWinsOpen: tf[j], kWins3bet: ff[k], jLoses3bet: ff[j],
      kLoses4bet: f5[k], jWins4bet: f5[j], fbpK0: q0[k], fbpJ0: q0[j], fbpPot,
      foldJ: steal[j],
      wS: allowRaise && canFlat(j) ? tables(o, false) : new Float64Array(0),
      w3: tb !== null ? tables(tb) : new Float64Array(0),
      w4: fb !== null ? tables(fb) : new Float64Array(0),
    });
  }

  // --- Infosets
  const root = infoset([true, allowRaise, true]);
  const vsJam = branches.map(() => infoset([true, true]));
  const vsRaise = branches.map((b) => infoset([true, canFlat(b.j), b.threeBet !== null, true]));
  const vs3 = branches.map((b) => infoset([true, true, true, b.fourBet !== null]));
  const vs4 = branches.map(() => infoset([true, true]));
  const vsRJ = branches.map(() => infoset([true, true]));
  const vs4R = branches.map(() => infoset([true, true, true]));
  const vs5 = branches.map(() => infoset([true, true]));
  const all = [root, ...vsJam, ...vsRaise, ...vs3, ...vs4, ...vsRJ, ...vs4R, ...vs5];

  // --- Evaluation buffers. Opener side (per c, per h; sums over x of w·σ_responder); responder side (per c, per x).
  const nzx = new Int32Array(N);
  const RJ = new Float64Array((nc + 1) * N); // P(action reaches responder c | k holds h), open-jam branch
  const RR = new Float64Array((nc + 1) * N); // same, raise branch
  const aJ = Array.from({ length: nc }, () => new Float64Array(N * 3)); // [a, b, t] per h, vs open jam calls
  // Opener's raise value per responder c (unscaled): the SRP part and the part of his later infosets (vs 3-bet, vs jam).
  const srpPart = Array.from({ length: nc }, () => new Float64Array(N));
  const laterPart = Array.from({ length: nc }, () => new Float64Array(N));
  const nonfoldR = Array.from({ length: nc }, () => new Float64Array(N));
  const evJam = new Float64Array(N), evRaise = new Float64Array(N), brRaise = new Float64Array(N);
  const n3 = Array.from({ length: nc }, () => new Float64Array(N));
  const n5 = Array.from({ length: nc }, () => new Float64Array(N)); // Σ_x w·3-bet·5-bet jam (the opener's vs-5-bet weight)
  const nRJ = Array.from({ length: nc }, () => new Float64Array(N));
  const acc = Array.from({ length: 15 }, () => new Float64Array(N));
  const accJ = Array.from({ length: 3 }, () => new Float64Array(N));

  /**
   * Sparse sums over x of tab(h, x)·v(x) for every h, for two tables (`c` null) or three, in ONE pass over the non-zero
   * x (QA P3-1a F-6; same summation order per table as separate passes, so bit-identical). An empty table (a
   * responder who may not flat has no SRP share table) contributes 0 (QA P3-1a R-5: never read out of bounds → NaN).
   */
  const sums = (v: Float64Array, a: ArrayLike<number>, b: ArrayLike<number>, c: ArrayLike<number> | null, out: Float64Array[]) => {
    let cnt = 0;
    for (let x = 0; x < N; x++) if (v[x] > 0) nzx[cnt++] = x;
    const o0 = out[0], o1 = out[1], o2 = out[2];
    if (!cnt || a.length < N * N || b.length < N * N || (c && c.length < N * N)) {
      o0.fill(0); o1.fill(0); o2.fill(0);
      return;
    }
    for (let h = 0; h < N; h++) {
      const row = h * N;
      let s0 = 0, s1 = 0, s2 = 0;
      if (c) {
        for (let i = 0; i < cnt; i++) { const x = nzx[i], vx = v[x], ix = row + x; s0 += a[ix] * vx; s1 += b[ix] * vx; s2 += c[ix] * vx; }
      } else {
        for (let i = 0; i < cnt; i++) { const x = nzx[i], vx = v[x], ix = row + x; s0 += a[ix] * vx; s1 += b[ix] * vx; }
      }
      o0[h] = s0; o1[h] = s1; o2[h] = s2;
    }
  };
  const tmp = Array.from({ length: 3 }, () => new Float64Array(N));
  const tmp2 = Array.from({ length: 3 }, () => new Float64Array(N));
  const tmp3 = Array.from({ length: 3 }, () => new Float64Array(N));
  const tmp4 = Array.from({ length: 3 }, () => new Float64Array(N));
  const v4 = new Float64Array(N), vC4 = new Float64Array(N), vJ5 = new Float64Array(N);

  /**
   * Fills every infoset's counterfactual values for the profile `P` (cur or avg), plus the opener's root EVs
   * (evJam / evRaise) and, for the average profile (exploitability), brRaise (raise EV with the opener's best responses
   * at his later infosets).
   */
  const evaluate = (P: 'cur' | 'avg', side: 'both' | 'opener' | 'responders' = 'both') => {
    const sg = (s: Infoset) => s[P];
    if (side !== 'responders') evaluateOpener(sg, P === 'avg');
    if (side !== 'opener') evaluateResponders(sg, sg(root));
  };

  /** The opener's counterfactual values (root, vs 3-bet, vs responder jam), the responders' reach RJ / RR and (withBr) brRaise. */
  const evaluateOpener = (sg: (s: Infoset) => Float64Array[], withBr: boolean) => {
    // Opener side.
    for (let c = 0; c < nc; c++) {
      const b = branches[c];
      // vs open jam: responder's call.
      const callJ = sg(vsJam[c])[C_CALL];
      sums(callJ, w, wWin, wTie, tmp);
      const aj = aJ[c];
      for (let h = 0; h < N; h++) { aj[h * 3] = tmp[0][h]; aj[h * 3 + 1] = tmp[1][h]; aj[h * 3 + 2] = tmp[2][h]; }
      if (!allowRaise) continue;
      const vr = sg(vsRaise[c]), t3 = sg(vs3[c]), rj = sg(vsRJ[c]);
      const cf3 = vs3[c].cfv, cfRJ = vsRJ[c].cfv;
      // Call: n and Σ w·share.
      sums(vr[R_CALL], w, b.wS, null, tmp);
      const sp = srpPart[c], nf = nonfoldR[c];
      for (let h = 0; h < N; h++) { sp[h] = tmp[0][h] * b.srpK0 + b.srpPot * tmp[1][h]; nf[h] = tmp[0][h]; }
      // Responder's jam over the raise: k calls (showdown) or folds.
      sums(vr[R_JAM], w, wWin, wTie, tmp);
      for (let h = 0; h < N; h++) {
        const a = tmp[0][h], bw = tmp[1][h], tt = tmp[2][h];
        nRJ[c][h] = a;
        nf[h] += a;
        cfRJ[C_FOLD][h] = a * b.kLosesOpen;
        cfRJ[C_CALL][h] = bw * b.sdK[0] + tt * b.sdK[2] + (a - bw - tt) * b.sdK[1];
      }
      // 3-bet: k folds / calls (3-bet pot) / jams (j calls: showdown, folds: k wins x).
      if (b.threeBet !== null) {
        const r3 = vr[R_3BET];
        sums(r3, w, b.w3, null, tmp);
        for (let x = 0; x < N; x++) v4[x] = r3[x] * sg(vs4[c])[C_CALL][x];
        sums(v4, w, wWin, wTie, tmp2);
        for (let h = 0; h < N; h++) {
          const a = tmp[0][h], s3 = tmp[1][h];
          const a4 = tmp2[0][h], b4 = tmp2[1][h], tt4 = tmp2[2][h];
          n3[c][h] = a;
          nf[h] += a;
          cf3[T_FOLD][h] = a * b.kLosesOpen;
          cf3[T_CALL][h] = a * b.tbpK0 + b.tbpPot * s3;
          cf3[T_JAM][h] = b4 * b.sdK[0] + tt4 * b.sdK[2] + (a4 - b4 - tt4) * b.sdK[1] + (a - a4) * b.kWins3bet;
        }
        if (b.fourBet !== null) {
          // 4-bet to size: j folds (k wins the 3-bet), calls (4-bet pot) or 5-bet jams (k's vs-5-bet decision).
          const s4r = sg(vs4R[c]), t5 = sg(vs5[c]), cf5 = vs5[c].cfv;
          for (let x = 0; x < N; x++) { vC4[x] = r3[x] * s4r[C_CALL][x]; vJ5[x] = r3[x] * s4r[V_JAM][x]; }
          sums(vC4, w, b.w4, null, tmp3);
          sums(vJ5, w, wWin, wTie, tmp4);
          for (let h = 0; h < N; h++) {
            const a = tmp[0][h], aC = tmp3[0][h], s4 = tmp3[1][h];
            const a5 = tmp4[0][h], b5 = tmp4[1][h], tt5 = tmp4[2][h];
            n5[c][h] = a5;
            cf5[C_FOLD][h] = a5 * b.kLoses4bet;
            cf5[C_CALL][h] = b5 * b.sdK[0] + tt5 * b.sdK[2] + (a5 - b5 - tt5) * b.sdK[1];
            cf3[T_4BET][h] = (a - aC - a5) * b.kWins3bet + aC * b.fbpK0 + b.fbpPot * s4
              + t5[C_FOLD][h] * cf5[C_FOLD][h] + t5[C_CALL][h] * cf5[C_CALL][h];
          }
        }
      } else {
        n3[c].fill(0);
        for (const a of cf3) a.fill(0);
      }
      const lp = laterPart[c];
      for (let h = 0; h < N; h++) {
        lp[h] = t3[T_FOLD][h] * cf3[T_FOLD][h] + t3[T_CALL][h] * cf3[T_CALL][h] + t3[T_JAM][h] * cf3[T_JAM][h]
          + rj[C_FOLD][h] * cfRJ[C_FOLD][h] + rj[C_CALL][h] * cfRJ[C_CALL][h];
      }
      if (b.fourBet !== null) for (let h = 0; h < N; h++) lp[h] += t3[T_4BET][h] * cf3[T_4BET][h];
    }
    // Reach of each responder given h, and the opener's root values.
    for (let h = 0; h < N; h++) {
      const inv = invRowW[h];
      let pj = 1, pr = 1, ej = 0, er = 0, br = 0;
      for (let c = 0; c < nc; c++) {
        const b = branches[c];
        const i = c * N + h;
        RJ[i] = pj; RR[i] = pr;
        const aj = aJ[c];
        const a = aj[h * 3], bw = aj[h * 3 + 1], tt = aj[h * 3 + 2];
        ej += pj * inv * (bw * b.sdK[0] + tt * b.sdK[2] + (a - bw - tt) * b.sdK[1]);
        pj *= 1 - a * inv;
        if (allowRaise) {
          const scale = pr * inv;
          er += scale * (srpPart[c][h] + laterPart[c][h]);
          const cf3 = vs3[c].cfv, cfRJ = vsRJ[c].cfv;
          // Best response: the SRP part + the best action at each of the opener's later infosets.
          const has4 = b.fourBet !== null;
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
            br += scale * (srpPart[c][h] + (br3 + Math.max(cfRJ[C_FOLD][h], cfRJ[C_CALL][h])));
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
  };

  /** The responders' counterfactual values (vs open jam, vs raise, vs 4-bet jam) against the opener's profile. */
  const evaluateResponders = (sg: (s: Infoset) => Float64Array[], r0: Float64Array[]) => {
    // Responder side: sums over h of w(h, x)·ρ(h)·(…), ρ = the opener's action × P(reach c | h).
    for (let c = 0; c < nc; c++) {
      const b = branches[c];
      // vs open jam.
      for (const a of accJ) a.fill(0);
      for (let h = 0; h < N; h++) {
        const r = r0[O_JAM][h] * RJ[c * N + h];
        if (!(r > 0)) continue;
        const row = h * N;
        const A0 = accJ[0], A1 = accJ[1], A2 = accJ[2];
        for (let x = 0; x < N; x++) { A0[x] += w[row + x] * r; A1[x] += wWin[row + x] * r; A2[x] += wTie[row + x] * r; }
      }
      const cj = vsJam[c].cfv;
      for (let x = 0; x < N; x++) {
        const a = accJ[0][x], bw = accJ[1][x], tt = accJ[2][x];
        cj[C_FOLD][x] = a * b.foldJ;
        cj[C_CALL][x] = bw * b.sdJ[0] + tt * b.sdJ[2] + (a - bw - tt) * b.sdJ[1];
      }
      if (!allowRaise) continue;
      // vs raise (+ vs 4-bet jam).
      // One pass over x per opener class (QA P3-1a F-6). The complements are derived, not summed: the opener's vs-jam
      // fold = AR − call (his row sums to 1), his vs-3-bet fold = AR − call − jam.
      for (const a of acc) a.fill(0);
      const t3 = sg(vs3[c]), rj = sg(vsRJ[c]);
      const [AR, SR, C3, S3, J3, B3, T3, RJc, BRJ, TRJ, K4, S4, K5, B5, T5] = acc;
      const has3 = b.threeBet !== null, has4 = b.fourBet !== null;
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
          // The opener's 4-bet to size (K4: reach; S4: Σ w4; K5 / B5 / T5: he calls the 5-bet jam), only for the
          // hands that 4-bet at all.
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
          }
        } else {
          for (let x = 0; x < N; x++) {
            const i = row + x, wv = w[i];
            AR[x] += wv * r;
            RJc[x] += wv * rc; BRJ[x] += wWin[i] * rc; TRJ[x] += wTie[i] * rc;
          }
        }
        if (hasS) for (let x = 0; x < N; x++) SR[x] += wS[row + x] * r;
      }
      const cr = vsRaise[c].cfv, c4 = vs4[c].cfv, s4 = sg(vs4[c]);
      const c4R = vs4R[c].cfv, s4R = sg(vs4R[c]);
      for (let x = 0; x < N; x++) {
        const RJf = AR[x] - RJc[x], F3 = AR[x] - C3[x] - J3[x] - K4[x];
        cr[R_FOLD][x] = AR[x] * b.foldJ;
        cr[R_CALL][x] = AR[x] * b.srpJ0 - b.srpPot * SR[x];
        cr[R_JAM][x] = RJf * b.jWinsOpen + BRJ[x] * b.sdJ[0] + TRJ[x] * b.sdJ[2] + (RJc[x] - BRJ[x] - TRJ[x]) * b.sdJ[1];
        if (has3) {
          c4[C_CALL][x] = B3[x] * b.sdJ[0] + T3[x] * b.sdJ[2] + (J3[x] - B3[x] - T3[x]) * b.sdJ[1];
          c4[C_FOLD][x] = J3[x] * b.jLoses3bet;
          cr[R_3BET][x] = F3 * b.jWinsOpen + C3[x] * b.tbpJ0 - b.tbpPot * S3[x] + s4[C_CALL][x] * c4[C_CALL][x] + s4[C_FOLD][x] * c4[C_FOLD][x];
          if (has4) {
            c4R[C_FOLD][x] = K4[x] * b.jLoses3bet;
            c4R[C_CALL][x] = K4[x] * b.fbpJ0 - b.fbpPot * S4[x];
            c4R[V_JAM][x] = (K4[x] - K5[x]) * b.jWins4bet + B5[x] * b.sdJ[0] + T5[x] * b.sdJ[2] + (K5[x] - B5[x] - T5[x]) * b.sdJ[1];
            cr[R_3BET][x] += s4R[C_FOLD][x] * c4R[C_FOLD][x] + s4R[C_CALL][x] * c4R[C_CALL][x] + s4R[V_JAM][x] * c4R[V_JAM][x];
          }
        } else {
          c4[C_CALL][x] = c4[C_FOLD][x] = cr[R_3BET][x] = 0;
        }
      }
    }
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
      const brRoot = Math.max(foldK, evJam[h], allowRaise ? brRaise[h] : -Infinity);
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
    return gain;
  };

  const average = () => {
    for (const s of all) ownReachAverage(s.acc, s.cur, s.avg);
  };

  const openerSets = [root, ...vs3, ...vsRJ, ...vs5];
  const responderSets = [...vsJam, ...vsRaise, ...vs4, ...vs4R];
  const reach5 = new Float64Array(N);
  // Average strategies, weighted by t × own reach: the opener's raise probability for his later infosets, the 3-bet
  // probability for vs 4-bet.
  const accumulateOpener = (t: number) => {
    accumulateAverage(root.acc, root.cur, t, null);
    if (allowRaise) for (let c = 0; c < nc; c++) {
      accumulateAverage(vs3[c].acc, vs3[c].cur, t, root.cur[O_RAISE]);
      accumulateAverage(vsRJ[c].acc, vsRJ[c].cur, t, root.cur[O_RAISE]);
      if (branches[c].fourBet === null) continue;
      for (let h = 0; h < N; h++) reach5[h] = root.cur[O_RAISE][h] * vs3[c].cur[T_4BET][h];
      accumulateAverage(vs5[c].acc, vs5[c].cur, t, reach5);
    }
  };
  const accumulateResponders = (t: number) => {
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
    open: { s: root, slots: allowRaise ? [O_FOLD, O_RAISE, O_JAM] : [O_FOLD, O_JAM] },
    vsJam: bySeat((c) => ({ s: vsJam[c], slots: [C_FOLD, C_CALL] })),
    vsRaise: bySeat((c) => (allowRaise ? { s: vsRaise[c], slots: [R_FOLD, R_CALL, R_3BET, R_JAM].filter((a) => vsRaise[c].avail[a]) } : null)),
    vs3bet: bySeat((c) => (has3(c) ? { s: vs3[c], slots: has4(c) ? [T_FOLD, T_CALL, T_4BET, T_JAM] : [T_FOLD, T_CALL, T_JAM] } : null)),
    vsResponderJam: bySeat((c) => (allowRaise ? { s: vsRJ[c], slots: [C_FOLD, C_CALL] } : null)),
    vs4bet: bySeat((c) => (has3(c) ? { s: vs4[c], slots: [C_FOLD, C_CALL] } : null)),
    vs4betRaise: bySeat((c) => (has4(c) ? { s: vs4R[c], slots: [C_FOLD, C_CALL, V_JAM] } : null)),
    vs5bet: bySeat((c) => (has4(c) ? { s: vs5[c], slots: [C_FOLD, C_CALL] } : null)),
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
      vsJam: () => seat('vsJam', (c) => cond(vsJam[c], (x) => rw(c).AJ[x], branches[c].foldJ)),
      vsRaise: () => seat('vsRaise', (c) => cond(vsRaise[c], (x) => rw(c).AR[x], branches[c].foldJ)),
      vs3bet: () => seat('vs3bet', (c) => cond(vs3[c], (h) => scaleOf(c, h) * n3[c][h], branches[c].kLosesOpen)),
      vs4bet: () => seat('vs4bet', (c) => cond(vs4[c], (x) => rw(c).J3[x], branches[c].jLoses3bet)),
      vsResponderJam: () => seat('vsResponderJam', (c) => cond(vsRJ[c], (h) => scaleOf(c, h) * nRJ[c][h], branches[c].kLosesOpen)),
      vs4betRaise: () => seat('vs4betRaise', (c) => cond(vs4R[c], (x) => rw(c).K4[x], branches[c].jLoses3bet)),
      vs5bet: () => seat('vs5bet', (c) => cond(vs5[c], (h) => scaleOf(c, h) * n5[c][h], branches[c].kLoses4bet)),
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
    const foldCall = (key: 'vsJam' | 'vs4bet' | 'vsResponderJam' | 'vs5bet') => ev[key].map((e, j) => e && node(views[key][j]!, e, ['fold', 'call'], [0, 0]));
    const raiseActs: PfAction[] = ['fold', 'call', 'raise', 'allin'];
    return {
      n, k, labels: positionLabels(n), stackBb: g.stackBb,
      open: node(views.open, ev.open, allowRaise ? ['fold', 'raise', 'allin'] : ['fold', 'allin'], allowRaise ? [0, o, live[k]] : [0, live[k]]),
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
    const resp = nodeEvs(['vsRaise']).vsRaise;
    return { ...res, open: { ...res.open, ev: open }, vsRaise: res.vsRaise.map((s, j) => (s && resp[j] ? { ...s, ev: resp[j]! } : s)) };
  };

  return {
    all, views, evaluate, exploitability, average, openerSets, responderSets, accumulateOpener, accumulateResponders, publishBestResponses,
    purifySlivers, publish,
  };
}
