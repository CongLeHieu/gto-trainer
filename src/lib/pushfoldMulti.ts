// Multiway push/fold Nash solver (short stacks, ≤ ~20bb) for a table of N = 2..9 seats.
//
// Game: the action folds to seat k (any seat from the first to act through the SB); k shoves all-in or folds. If k
// shoves, the later seats (in order, through the BB) each call or fold. ONE CALLER AT MOST: the first caller ends the
// action and every later seat folds (standard push/fold simplification). Bias: real overcalls / isolation do not
// exist here, so later seats never "squeeze" a caller out, a caller never has to fear a player behind who wakes up
// with a premium hand (call ranges come out slightly too wide, shoves into several players slightly too wide), and
// multiway all-ins are never evaluated.
// A responder whose posted blind already covers the confrontation (all-in on his blind, or a shover no bigger than
// that blind) has no decision: he is a FORCED caller (QA B-3 R-2).
//
// Money in the pot: SB 0.5bb, BB 1bb, antes (BB ante: the BB posts the ante amount; classic ante: every player posts it)
// are dead money that goes to the winner. A player who cannot cover blind + ante posts what he has (blind first).
// Confrontation k vs j: effective stack E = min(live stacks) (live = stack − ante); both put E in, the excess of the
// bigger stack is returned (side pot nobody contests), the winner also takes all antes and the folded players' blinds
// (each folded blind only up to E — the excess is returned too; a steal wins each blind up to the shover's live stack).
//
// Equity: shover class vs caller class from the shipped 169×169 all-in equity matrix, weighted by the exact number of
// non-overlapping combo pairs (card removal between the shover and each responder, used consistently for the
// responder's call AND fold values, QA B-3 R-3). Card removal between responders (the folded players' cards) is
// ignored. Ties (QA B-3 R-1): with the shipped tie matrix (equity-ties.json, `withTies`) a tie is its own outcome —
// the pot is split, nobody busts, no bounty is paid; P(win) = equity − P(tie)/2. Without it (tests of the bare matrix)
// equity is used as P(win), which is exact in chipEV without bounties.
//
// Payoffs:
//  - chipEV: the player's final stack in bb;
//  - ICM: Malmuth–Harville $EV (share of the prize pool) of the final stacks (icm.ts), including the rest of the
//    field; a busted player takes the lowest remaining place;
//  - ICM + FGS (`fgs` = d > 0): instead of the ICM equity of the final stacks, their value after d more hands of this
//    same push/fold game (button moved on, everyone playing its equilibrium), ICM only after the last one. See
//    `futureGame` for what is simplified;
//  - PKO / KO: when the winner busts the loser, the loser's bounty is added: the immediate cash part
//    (bountyValue().cash), at a price per buy-in that counts the bounties still on the heads (`poolLeft`). The part that
//    goes onto the winner's own head is in that price already: it is a prize the chips left will win.
//
// Solver: backward induction over the opening seat (SB first, then BTN, ... UTG). For a fixed opener the sub-game
// (opener + responders) is solved by best-response-driven regret iteration (CFR+: regret matching+ per hand class and
// decision, simultaneous updates, linearly weighted average strategy). Plain fictitious play (average of best
// responses) was tried first and is ~10× slower here (9-handed 10bb: exploitability 0.015bb after 3,000 iterations vs
// 0.0006bb after 300 with CFR+). Every CHECK_EVERY iterations the exploitability of the average strategies is measured
// exactly (sum over the sub-game's players of what a best response would gain, per time the action reaches the
// opener); the sub-game stops below the target, or at the iteration cap. Folding as opener is worth the value of the
// later sub-games (this is what makes ICM folds correct: a fold still changes your $EV when others play after you).
// ChipEV is a zero-sum-per-confrontation game and converges reliably; ICM is general-sum (no convergence guarantee),
// the reported exploitability says how close the result is.
import {
  forcedCaller, matrixTables, MatrixTables, positionLabels, posts, seatOrder, showdownStacks, stealStacks, tieStacks, TieEquityMatrix, TieMatrixData, withTies,
} from './chips';
import { HAND_CLASSES } from './hands';
import { bountyValue, FieldGroup, icmFinalEquity, paidOut, poolBuyIns, realisticField } from './icm';
import { isNum } from './num';
import { EquityMatrix, N_CLASSES } from './pushfold';
import { allSeated, AnteType, bountyMean, defaultBountyUnits, hasBounty, TournamentSettings } from './tournament';

export type PfMode = 'chipEV' | 'icm';

export interface MultiGame {
  /** Stacks in bb in action order: [first to act, ..., BTN, SB, BB] (heads-up: [SB/BTN, BB]). */
  stacks: number[];
  ante: { type: AnteType; amount: number };
  mode: PfMode;
  /** ICM: prize share per place (1st first). */
  payouts?: number[];
  /** ICM: the players not at this table (stacks in bb). */
  field?: FieldGroup[];
  /** ICM: hands played on before the ICM valuation (Future Game Simulation; 0 / absent = plain ICM). */
  fgs?: number;
  /** PKO / KO: bounty per seat in starting-bounty units (action order), and the utility of one buy-in. */
  bounty?: { units: number[]; share: number; progressive: number; buyIn: number };
}

/** Values of future games by futureKey (FGS), e.g. computed in parallel by the worker's pool (fgsPool.ts). */
export type FutureTable = Map<string, Float64Array>;

export interface MultiSolveOptions {
  /** Exploitability target per opening seat, in bb (ICM: bb-equivalent: prize-pool share per bb at this table). */
  target?: number;
  /** Iteration cap per opening seat. */
  maxIterations?: number;
  /** Progress: called after the payoffs (done = 1) and after every opening seat (done = 2 .. total). */
  onProgress?: (done: number, total: number) => void;
  /** Also return the EV margins of every decision against the final strategies (`margins`; Nash charts, B-4). */
  margins?: boolean;
  /** Also return the EV of every action against the final strategies (`evs`; Study view, B-5). */
  evs?: boolean;
  /** FGS: the values of (some of) futureGames, computed elsewhere with futureValue; the solve computes the missing ones. */
  future?: FutureTable;
  /**
   * Sub-game solve (DRILL-1): only the openers fromSeat..n−2 are solved; every earlier seat is FIXED TO FOLD (push[k]
   * all 0, no payoffs computed). Exact for the solved seats: the backward induction solves opener k from the payoffs
   * of k's own confrontations and the value of the later sub-games only, never from an earlier seat (folded hands
   * leave no card removal in this model), so their strategies / EVs are identical to a full solve's. Default 0 (full).
   */
  fromSeat?: number;
}

/**
 * EV margins (bb; ICM: bb-equivalent) against the final average strategies: push[k][class] = EV(shove) − EV(fold) of
 * opener k; call[k][j][class] = EV(call) − EV(fold) of seat j facing k's shove, everyone in between folded ([] for
 * j ≤ k (empty); +Infinity for a forced caller). At an exact equilibrium a mixed hand has margin 0, a pure one its sign.
 * Typed arrays: a chart worker posts them back with their buffers transferred.
 */
export interface MultiMargins {
  push: Float64Array[];
  call: Float64Array[][];
}

/**
 * EVs of every action against the final average strategies (Study view, B-5), in the payoff unit (chipEV: final stack in
 * bb; ICM: share of the prize pool; PKO bounty value included), per class: push[k] = EV(shove) of opener k, pushFold[k] =
 * EV(fold) of k (same for every hand: the value of the later sub-games); call[k][j] / callFold[k][j] = EV(call) /
 * EV(fold) of seat j facing k's shove (card removal vs k's range; [] for j ≤ k; NaN for a forced caller, who has no
 * decision; one shared read-only array). Typed arrays handed over from the sub-game solves (no copies). `chipValue`: payoff units per bb at this table (1 in chipEV), the unit of the margins / exploitability.
 * `pushRaw` / `callRaw`: the unrounded average strategies (the published `push` / `call` are rounded to 3 decimals; a
 * call of 0.9996 published as 1 would make a node look unreachable or reachable by rounding, QA B-5 P-2).
 * `outcome[k][j]` = [utility of j when j beats k, when k beats j, when they tie] (payoff units, bounty included; [] for
 * j ≤ k): the break-even equity of j's call (QA B-5 P-3).
 */
export interface MultiEvs {
  push: Float64Array[];
  pushFold: number[];
  call: Float64Array[][];
  callFold: Float64Array[][];
  chipValue: number;
  pushRaw: Float64Array[];
  callRaw: Float64Array[][];
  outcome: number[][][];
}

export interface MultiPushFoldResult {
  n: number;
  labels: string[];
  mode: PfMode;
  /** forced[k][j]: seat j (> k) has no decision facing k's shove (already all-in for the effective stack). */
  forced: boolean[][];
  /** push[k][class] = shove frequency of opening seat k when folded to. */
  push: number[][];
  /** call[k][j][class] = call frequency of seat j (> k) facing k's shove, everyone in between folded ([] for j ≤ k). */
  call: number[][][];
  /** Probability that the action folds to seat k (given the strategies of the earlier seats). */
  reach: number[];
  /** Exploitability per opening seat (bb or bb-equivalent; per time the action reaches that seat). */
  exploitabilityBySeat: number[];
  /** Overall exploitability per hand dealt: Σ_k reach[k] × exploitabilityBySeat[k]. */
  exploitability: number;
  iterations: number[];
  /** Every opening seat reached the target (else the iteration cap stopped it). */
  converged: boolean;
  target: number;
  /**
   * First opening seat solved (MultiSolveOptions.fromSeat; 0 = full solve). The seats before it are fixed to fold:
   * push 0, call 0, exploitability 0, 0 iterations, no EVs / margins (empty arrays); `reach` is then the reach under
   * that profile (1 through fromSeat), not the equilibrium reach.
   */
  fromSeat: number;
  /** Only with the `margins` option. */
  margins?: MultiMargins;
  /** Only with the `evs` option. */
  evs?: MultiEvs;
}

export const MAX_SEATS = 9;
export const MAX_STACK_BB = 100;
/** Default exploitability target per opening seat (bb; the Push/Fold tab) and iteration cap per opening seat. */
export const DEFAULT_TARGET = 0.002;
const DEFAULT_MAX_ITERATIONS = 1000;
/**
 * Tight target (bb per opening seat) and iteration cap of every Nash chart solve (nashChart.ts) and Study solve
 * (study.ts): 10× tighter than the default, at 0.002 the margins of boundary hands were still off by ~0.01bb.
 */
export const CHART_TARGET = 0.0002;
export const CHART_MAX_ITERATIONS = 3000;
const N = N_CLASSES;
const COMBOS = HAND_CLASSES.map((h) => h.combos.length);
/** Hands and hand pairs: 1326 starting hands, 1225 for the second player. */
const HANDS = 1326;
const PAIRS = 1326 * 1225;
const EPS = 1e-9;
/** Exploitability is measured every CHECK_EVERY iterations (it costs one iteration). */
const CHECK_EVERY = 10;

/** Vietnamese validation messages; empty = valid. */
export function multiGameErrors(g: MultiGame): string[] {
  const err: string[] = [];
  const n = Array.isArray(g.stacks) ? g.stacks.length : 0;
  if (n < 2 || n > MAX_SEATS) err.push(`Cần từ 2 đến ${MAX_SEATS} người ở bàn`);
  else if (!g.stacks.every((s) => isNum(s) && s > 0 && s <= MAX_STACK_BB)) err.push(`Mỗi stack phải lớn hơn 0 và không quá ${MAX_STACK_BB}bb`);
  if (!g.ante || !['bb', 'classic', 'none'].includes(g.ante.type) || !isNum(g.ante.amount) || g.ante.amount < 0 || g.ante.amount > 2) {
    err.push('Ante không hợp lệ');
  }
  if (g.mode !== 'chipEV' && g.mode !== 'icm') err.push('Chế độ phải là chipEV hoặc ICM');
  if (g.mode === 'icm' && (!Array.isArray(g.payouts) || !g.payouts.length)) err.push('ICM cần bảng trả thưởng');
  if (g.fgs !== undefined && !(Number.isInteger(g.fgs) && g.fgs >= 0 && g.fgs <= fgsMaxHands(n))) err.push(`FGS: số ván tính trước phải từ 0 đến ${fgsMaxHands(n)}`);
  if (g.bounty) {
    const b = g.bounty;
    if (!Array.isArray(b.units) || b.units.length !== n || !b.units.every((u) => isNum(u) && u >= 0)) err.push('Bounty mỗi ghế không hợp lệ');
    if (![b.share, b.progressive, b.buyIn].every((x) => isNum(x) && x >= 0)) err.push('Thiết lập bounty không hợp lệ');
  }
  return err;
}

// Position labels, seat order, chip accounting (posts / steal / showdown / tie stacks, forced callers) and the
// combo-pair tables of the equity matrix: lib/chips.ts, shared with the preflop solver, which then does not load this
// chunk's solver code (QA P3-1a F-10). Re-exported for existing callers.
export { forcedCaller, matrixTables, positionLabels, posts, seatOrder, showdownStacks, stealStacks, tieStacks, withTies };
export type { MatrixTables, TieEquityMatrix, TieMatrixData };

/** Payoff evaluation caches of one solve: ICM equities by stack multiset, FGS values by futureKey (FGS: with the matrix). */
interface PayoffCtx {
  icm: Map<string, number[]>; future: FutureTable; mt?: MatrixTables;
  /** Inside the value of a future hand: the hands below are at least two away (futureStop). */
  deep?: boolean;
}

const newCtx = (mt?: MatrixTables, future?: FutureTable): PayoffCtx => ({ icm: new Map(), future: new Map(future), mt });

/** Cache key of a stack list. */
const stackKey = (stacks: readonly number[]) => stacks.map((x) => x.toFixed(9)).join(',');

/** ICM equity per table player (busted players: average payout of the places they take), cached by stack multiset. */
function icmUtilities(g: MultiGame, final: number[], ctx: PayoffCtx): number[] {
  const order = final.map((_, p) => p).sort((a, b) => final[a] - final[b]);
  const sorted = order.map((p) => (final[p] > EPS ? final[p] : 0));
  const key = stackKey(sorted);
  let eq = ctx.icm.get(key);
  if (!eq) ctx.icm.set(key, (eq = icmFinalEquity(sorted, g.payouts!, g.field)));
  const u = new Array<number>(final.length);
  order.forEach((p, i) => (u[p] = eq![i]));
  return u;
}

// --- FGS -------------------------------------------------------------------------------------------------------------

/**
 * Exploitability target (bb per opening seat) and iteration cap of the future hands' solves: only their VALUES are used.
 * Looser at 7+ seats, where there are > 80 of them (QA B-68 R-2: this hand's EV
 * differences move by ≈ 0.01bb either way; 0.02 at 5-6 seats moved them by up to 0.08bb),
 * and for the hands after the next one, which weigh less and are thousands.
 */
const futureStop = (n: number, next: boolean) => (next && n <= 6 ? { target: 0.005, iterations: 200 } : { target: 0.02, iterations: 60 });

/** The next hand after the final stacks of a hand: its game, and the player of the finished hand in each of its seats. */
interface FutureGame { game: MultiGame; players: number[] }

/**
 * The next hand (FGS): the busted players leave, the big blind moves to the next player still in, blinds and antes stay the same,
 * the other tables do not play (their stacks and the number of players left change only through this table), nobody is moved
 * to another table, and a missing small blind is posted by the player before the big blind (no dead button). null when
 * the table has fewer than 2 players left (the rest is plain ICM).
 */
function futureGame(g: MultiGame, final: readonly number[], units?: number[]): FutureGame | null {
  const alive = final.map((_, p) => p).filter((p) => final[p] > EPS);
  if (alive.length < 2) return null;
  const players = [...alive.slice(1), alive[0]]; // the first to act posts the next big blind
  return {
    players,
    game: {
      ...g, stacks: players.map((p) => final[p]), fgs: g.fgs! - 1,
      ...(g.bounty && units ? { bounty: { ...g.bounty, units: players.map((p) => units[p]) } } : {}),
    },
  };
}

/** Bounties on every head after a hand: the winner of a bust-out carries the progressive part of the loser's (PKO). */
function unitsAfter(g: MultiGame, final: readonly number[], winner: number, loser: number): number[] | undefined {
  if (!g.bounty) return undefined;
  const u = g.bounty.units.slice();
  if (winner >= 0 && final[loser] <= EPS) u[winner] += u[loser] * Math.min(1, g.bounty.progressive);
  return u;
}

/** Key of a future game within one solve (payouts, field, antes and buy-in are the solve's). */
export const futureKey = (g: MultiGame): string => `${g.fgs}|${stackKey(g.stacks)}|${g.bounty ? stackKey(g.bounty.units) : ''}`;

/**
 * Value of a game for every seat before its cards are dealt (payoff units), every seat playing the (loose) equilibrium.
 * `deep`: it is at least two hands away (futureStop).
 */
export function futureValue(mt: MatrixTables, g: MultiGame, future?: FutureTable, deep = false): Float64Array {
  return gameValue(g, { icm: new Map(), future: future ?? new Map(), mt, deep });
}

function gameValue(g: MultiGame, ctx: PayoffCtx): Float64Array {
  const key = futureKey(g);
  let v = ctx.future.get(key);
  if (!v) {
    const n = g.stacks.length;
    const P = payoffs(g, { ...ctx, deep: true });
    const { target, iterations } = futureStop(n, !ctx.deep);
    const stop = target * tableChipValue(g, ctx);
    v = P.steal[n - 1];
    for (let k = n - 2; k >= 0; k--) v = solveSubgame(k, n, P, v, ctx.mt!, stop, iterations, false).value;
    ctx.future.set(key, v);
  }
  return v;
}

/** FGS utilities of final stacks: the value of the next hand; busted players keep the places they took. */
function futureUtilities(g: MultiGame, final: number[], units: number[] | undefined, ctx: PayoffCtx): number[] {
  const u = icmUtilities(g, final, ctx);
  const next = futureGame(g, final, units);
  if (next) {
    const v = gameValue(next.game, ctx);
    next.players.forEach((p, i) => { u[p] = v[i]; });
  }
  return u;
}

/** Every distinct next hand the solve of `g` (from opener `fromSeat`) needs the value of; [] without FGS. */
export function futureGames(g: MultiGame, fromSeat = 0): MultiGame[] {
  const out = new Map<string, MultiGame>();
  if (hasFgs(g)) {
    forEachOutcome(g, fromSeat, (final, winner, loser) => {
      const next = futureGame(g, final, unitsAfter(g, final, winner, loser));
      if (next) out.set(futureKey(next.game), next.game);
    });
  }
  return [...out.values()];
}

/**
 * Work estimate of a future game's value: shover / caller pairs to solve, over every hand still to be played (a hand of n
 * seats ends in ≈ 3n(n − 1)/2 + n ways). One pair takes ≈ 2 ms.
 */
export function futureWork(g: MultiGame): number {
  const n = g.stacks.length;
  const pairs = (n * (n - 1)) / 2;
  return pairs * (3 * pairs + n + 1) ** (g.fgs ?? 0);
}

const hasFgs = (g: MultiGame): boolean => g.mode === 'icm' && (g.fgs ?? 0) > 0;

/** What busting a player carrying `units` bounties is worth, in buy-ins: what he is paid now. */
function bountyWorth(units: number, bounty: { share: number; progressive: number }): number {
  return bountyValue(units, bounty).cash;
}

/**
 * What busting a player carrying `units` bounties is worth in the game's payoff units (chipEV: bb; ICM: share of the
 * prize pool), exactly as the solver adds it; 0 without bounties (QA B-6 P-2: the drill shows this, not bountyBb).
 */
export function bountyPayoff(g: Pick<MultiGame, 'bounty'>, units: number): number {
  return g.bounty ? bountyWorth(units, g.bounty) * g.bounty.buyIn : 0;
}

/** Utility of every table player for final stacks (+ the loser's bounty cash to the winner when the loser busted). */
function utilities(g: MultiGame, final: number[], ctx: PayoffCtx, winner = -1, loser = -1): Float64Array {
  const u = Float64Array.from(g.mode === 'chipEV' ? final
    : hasFgs(g) ? futureUtilities(g, final, unitsAfter(g, final, winner, loser), ctx) : icmUtilities(g, final, ctx));
  if (g.bounty && winner >= 0 && final[loser] <= EPS) u[winner] += bountyWorth(g.bounty.units[loser], g.bounty) * g.bounty.buyIn;
  return u;
}

/** Payoff units per bb at this table: the prize-pool share of an average chip in ICM, 1 in chipEV. */
function tableChipValue(g: MultiGame, ctx: PayoffCtx): number {
  if (g.mode !== 'icm') return 1;
  const base = icmUtilities(g, g.stacks, ctx);
  const v = base.reduce((a, b) => a + b, 0) / g.stacks.reduce((a, b) => a + b, 0);
  return v > 0 ? v : 1;
}

/**
 * The game's utility of final stacks for callers outside the push/fold solver (the preflop ICM sub-games, PREFLOP.md
 * §9.5), in bb-equivalents: payoff units divided by `chipValue` (the prize-pool share of a bb at this table, as the
 * solver uses for its margins; 1 in chipEV). ICM evaluations are cached by stack multiset. Plain ICM
 * (no FGS).
 */
export function gameUtility(g: MultiGame): {
  util: (final: readonly number[], winner?: number, loser?: number) => Float64Array; chipValue: number;
} {
  g = { ...g, fgs: 0 }; // plain ICM: the next hands need the matrix
  const ctx = newCtx();
  const chipValue = tableChipValue(g, ctx);
  const util = (final: readonly number[], winner = -1, loser = -1) => {
    const u = utilities(g, final as number[], ctx, winner, loser);
    if (chipValue !== 1) for (let p = 0; p < u.length; p++) u[p] /= chipValue;
    return u;
  };
  return { util, chipValue };
}

interface Payoffs {
  /** steal[k][p]: utility of p when everyone folds to k's shove (k = n − 1: BB walk). */
  steal: Float64Array[];
  /** kw[k][j][p]: k beats j; jw[k][j][p]: j beats k; tw[k][j][p]: they tie (split pot). */
  kw: Float64Array[][];
  jw: Float64Array[][];
  tw: Float64Array[][];
  /** forced[k][j]: j must call k's shove (see forcedCaller). */
  forced: boolean[][];
}

/** Calls `f` for every way a hand can end from opener `fromSeat` on: its final stacks and the all-in's winner / loser (−1: none). */
function forEachOutcome(g: MultiGame, fromSeat: number, f: (final: number[], winner: number, loser: number) => void) {
  const n = g.stacks.length;
  const pg = posts(g);
  for (let k = fromSeat; k < n; k++) f(stealStacks(g, k, pg), -1, -1);
  for (let k = fromSeat; k < n - 1; k++) {
    for (let j = k + 1; j < n; j++) {
      f(showdownStacks(g, k, j, k, pg), k, j);
      f(showdownStacks(g, k, j, j, pg), j, k);
      f(tieStacks(g, k, j, pg), -1, -1);
    }
  }
}

/**
 * Utilities of every outcome (fold-around steals, the BB walk, both results of every shover/caller all-in). With
 * `fromSeat` only the outcomes of openers ≥ fromSeat (and the BB walk) are computed; the others are empty arrays.
 */
export function payoffs(g: MultiGame, ctx = newCtx(), fromSeat = 0): Payoffs {
  const n = g.stacks.length;
  const pg = posts(g);
  const none = new Float64Array(0);
  const steal = Array.from({ length: n }, (_, k) => (k >= fromSeat || k === n - 1 ? utilities(g, stealStacks(g, k, pg), ctx) : none));
  const kw: Float64Array[][] = [];
  const jw: Float64Array[][] = [];
  const tw: Float64Array[][] = [];
  const forced: boolean[][] = [];
  for (let k = 0; k < n - 1; k++) {
    kw.push([]); jw.push([]); tw.push([]); forced.push([]);
    for (let j = 0; j < n; j++) {
      forced[k].push(j > k && forcedCaller(g, k, j, pg));
      if (j <= k || k < fromSeat) { kw[k].push(none); jw[k].push(none); tw[k].push(none); continue; }
      kw[k].push(utilities(g, showdownStacks(g, k, j, k, pg), ctx, k, j));
      jw[k].push(utilities(g, showdownStacks(g, k, j, j, pg), ctx, j, k));
      tw[k].push(utilities(g, tieStacks(g, k, j, pg), ctx));
    }
  }
  return { steal, kw, jw, tw, forced };
}

/**
 * Solves the multiway push/fold game. Deterministic (no sampling). Throws an Error with a Vietnamese message on
 * invalid input.
 */
export function solveMultiPushFold(m: TieEquityMatrix, g: MultiGame, opts: MultiSolveOptions = {}): MultiPushFoldResult {
  const errors = multiGameErrors(g);
  if (errors.length) throw new Error(errors.join('; '));
  const target = opts.target ?? DEFAULT_TARGET;
  const maxIt = opts.maxIterations ?? DEFAULT_MAX_ITERATIONS;
  const n = g.stacks.length;
  const from = subgameFrom(n, opts.fromSeat);
  const total = n - from;
  const mt = matrixTables(m);
  const ctx = newCtx(mt, opts.future);
  const P = payoffs(g, ctx, from);
  opts.onProgress?.(1, total);
  // ICM: prize-pool share per bb (average $ value of a chip at this table) expresses ICM values in bb; 1 in chipEV.
  const chipValue = tableChipValue(g, ctx);

  const push: number[][] = new Array(n - 1);
  const call: number[][][] = new Array(n - 1);
  const explBy = new Array<number>(n - 1);
  const iterations = new Array<number>(n - 1);
  const mPush: Float64Array[] = new Array(n - 1);
  const mCall: Float64Array[][] = new Array(n - 1);
  const evs: MultiEvs = {
    push: new Array(n - 1), pushFold: new Array(n - 1), call: new Array(n - 1), callFold: new Array(n - 1), chipValue,
    pushRaw: new Array(n - 1), callRaw: new Array(n - 1), outcome: new Array(n - 1),
  };
  let converged = true;
  // Seats before `from`: fixed to fold (no EVs / margins).
  for (let k = 0; k < from; k++) {
    push[k] = new Array<number>(N).fill(0);
    call[k] = Array.from({ length: n }, (_, j) => (j > k ? new Array<number>(N).fill(0) : []));
    explBy[k] = 0;
    iterations[k] = 0;
    mPush[k] = EMPTY;
    mCall[k] = Array.from({ length: n }, () => EMPTY);
    evs.push[k] = EMPTY; evs.pushFold[k] = NaN; evs.call[k] = []; evs.callFold[k] = []; evs.pushRaw[k] = EMPTY; evs.callRaw[k] = []; evs.outcome[k] = [];
  }
  let V = P.steal[n - 1]; // value of "folded to seat k + 1" for every player; starts at the BB walk
  for (let k = n - 2; k >= from; k--) {
    const r = solveSubgame(k, n, P, V, mt, target * chipValue, maxIt, !!opts.margins, !!opts.evs);
    push[k] = Array.from(r.push, round3);
    call[k] = Array.from({ length: n }, (_, j) => (j > k ? Array.from(r.call[j - k - 1], round3) : []));
    explBy[k] = r.expl / chipValue;
    iterations[k] = r.iterations;
    converged &&= r.converged;
    if (r.pushMargin && r.callMargin) {
      const cm = r.callMargin;
      for (const a of [r.pushMargin, ...cm]) for (let h = 0; h < N; h++) a[h] /= chipValue;
      mPush[k] = r.pushMargin;
      mCall[k] = Array.from({ length: n }, (_, j) => (j > k ? cm[j - k - 1] : new Float64Array(0)));
    }
    if (r.evs) {
      const e = r.evs;
      const bySeat = (a: Float64Array[]) => Array.from({ length: n }, (_, j) => (j > k ? a[j - k - 1] : EMPTY));
      evs.push[k] = e.push;
      evs.pushFold[k] = e.fold;
      evs.call[k] = bySeat(e.call);
      evs.callFold[k] = bySeat(e.callFold);
      evs.pushRaw[k] = r.push;
      evs.callRaw[k] = bySeat(r.call);
      evs.outcome[k] = Array.from({ length: n }, (_, j) => (j > k ? [P.jw[k][j][j], P.kw[k][j][j], P.tw[k][j][j]] : []));
    }
    V = r.value;
    opts.onProgress?.(n - k, total);
  }
  const reach: number[] = [];
  let rch = 1;
  let expl = 0;
  for (let k = 0; k < n - 1; k++) {
    reach.push(rch);
    expl += rch * explBy[k];
    let p = 0;
    for (let h = 0; h < N; h++) p += COMBOS[h] * push[k][h];
    rch *= 1 - p / HANDS;
  }
  reach.push(rch);
  return {
    n, labels: positionLabels(n), mode: g.mode, forced: P.forced, push, call, reach, exploitabilityBySeat: explBy,
    exploitability: expl, iterations, converged, target, fromSeat: from,
    ...(opts.margins ? { margins: { push: mPush, call: mCall } } : {}),
    ...(opts.evs ? { evs } : {}),
  };
}

/** The first opener a solve with `fromSeat` solves: clamped to 0..n − 2 (integer). */
export const subgameFrom = (n: number, fromSeat: number | undefined): number =>
  Math.max(0, Math.min(n - 2, Math.floor(isNum(fromSeat) ? fromSeat : 0)));

/** The solve a drill request needs (drillSolvePlan): its first opener and the candidates it covers, in drill order. */
export interface DrillSolvePlan<T> { fromSeat: number; nodes: T[] }

/**
 * Which sub-game a drill request solves (DRILL-1): the first candidate (the designated node) stays first; the others
 * are ordered by the extra solving they need — those inside its sub-game (opener ≥ its opener) first, in their given
 * order, then the nearest earlier openers first (stable). The solve starts at the lowest opener among the first `count`
 * of that order (`count` hands are wanted) and drills every candidate it covers: a node needs its opener's sub-game
 * only (an open: the hero; a call: the shover), so later-position nodes no longer pay for the early deep seats' CFR and
 * ICM payoffs. Pure (worker-side).
 */
export function drillSolvePlan<T extends { opener: number }>(candidates: readonly T[], count: number): DrillSolvePlan<T> {
  if (!candidates.length) return { fromSeat: 0, nodes: [] };
  const d = candidates[0].opener;
  const extra = (x: T) => Math.max(0, d - x.opener);
  const ordered = [candidates[0], ...candidates.slice(1).map((x, i) => ({ x, i })).sort((a, b) => extra(a.x) - extra(b.x) || a.i - b.i).map((e) => e.x)];
  const fromSeat = Math.min(...ordered.slice(0, Math.max(1, count)).map((x) => x.opener));
  return { fromSeat, nodes: ordered.filter((x) => x.opener >= fromSeat) };
}

/** Published precision of the strategies (3 decimals). */
export const round3 = (x: number) => Math.round(x * 1000) / 1000;
const EMPTY = new Float64Array(0);
/** EVs of a forced caller (no decision): shared, never written. */
const NAN_ROW = new Float64Array(N).fill(NaN);

interface SubgameResult {
  push: Float64Array;
  call: Float64Array[];
  expl: number;
  iterations: number;
  converged: boolean;
  /** Value for every player of reaching this opener (folded to k). */
  value: Float64Array;
  /**
   * Only when asked for: EV(shove) − EV(fold) of k per class, and EV(call) − EV(fold) per responder (+Infinity:
   * forced), vs the result.
   */
  pushMargin?: Float64Array;
  callMargin?: Float64Array[];
  /** Only when asked for: EV of each action (payoff units) vs the result; NaN call EVs for forced callers. */
  evs?: { push: Float64Array; fold: number; call: Float64Array[]; callFold: Float64Array[] };
}

/** Solves "folded to k": k shoves or folds, seats k+1..n−1 call or fold (first caller only). */
function solveSubgame(
  k: number, n: number, P: Payoffs, Vnext: Float64Array, { win, tie, w, wWin, wTie, invRowW }: MatrixTables, target: number, maxIt: number,
  margins: boolean, withEvs = false,
): SubgameResult {
  const nc = n - 1 - k; // responders k+1..n−1 (index c ↔ seat k+1+c)
  // A[c][h] = P(responder c calls | k holds h), B[c][h] = P(calls and k wins | h), T[c][h] = P(calls and tie | h);
  // R[c][h] = P(action reaches c | h).
  const A = new Float64Array(nc * N);
  const B = new Float64Array(nc * N);
  const T = new Float64Array(nc * N);
  const R = new Float64Array(nc * N);
  const evPush = new Float64Array(N);
  const evCall = Array.from({ length: nc }, () => new Float64Array(N));
  const foldV = Array.from({ length: nc }, () => new Float64Array(N)); // responder c's fold value holding x
  const reachW = Array.from({ length: nc }, () => new Float64Array(N)); // Σ_h ω(h) w(h, x): weight of reaching c with x
  const cont = new Float64Array(N); // responder c's value of folding when k holds h
  const pr = new Float64Array(N); // push[h] × R[c][h]: k shoves h and the action reaches c
  const foldK = Vnext[k];
  const uSteal = P.steal[k];
  const kw = P.kw[k], jw = P.jw[k], tw = P.tw[k];
  const forced = Array.from({ length: nc }, (_, c) => P.forced[k][k + 1 + c]);
  // Responders with a decision (forced callers always call: no regrets, no call / fold values needed). Indexed loops
  // over it: `for…of` here made the solve ~10% slower in V8.
  const decides = Int32Array.from(forced.flatMap((f, c) => (f ? [] : [c])));
  const nz = new Int32Array(N);

  /** Utility of player p when responder c (seat j) calls k holding h (reached): k wins b, ties t, loses a − b − t. */
  const callU = (j: number, p: number, a: number, b: number, t: number) => b * kw[j][p] + t * tw[j][p] + (a - b - t) * jw[j][p];

  /** EVs of every action at every decision of this sub-game against the strategy profile (push, call). */
  const evaluate = (push: Float64Array, call: Float64Array[]) => {
    for (let c = 0; c < nc; c++) {
      const cl = call[c];
      let cnt = 0;
      for (let x = 0; x < N; x++) if (cl[x] > 0) nz[cnt++] = x;
      for (let h = 0; h < N; h++) {
        let a = 0, b = 0, t = 0;
        const row = h * N;
        for (let i = 0; i < cnt; i++) {
          const x = nz[i];
          const hx = row + x, s = cl[x];
          a += w[hx] * s;
          b += wWin[hx] * s;
          t += wTie[hx] * s;
        }
        const inv = invRowW[h];
        A[c * N + h] = a * inv;
        B[c * N + h] = b * inv;
        T[c * N + h] = t * inv;
      }
    }
    for (let h = 0; h < N; h++) {
      let reachP = 1, ev = 0;
      for (let c = 0; c < nc; c++) {
        const i = c * N + h;
        R[i] = reachP;
        ev += reachP * callU(k + 1 + c, k, A[i], B[i], T[i]);
        reachP *= 1 - A[i];
      }
      evPush[h] = ev + reachP * uSteal[k];
    }
    for (let di = 0; di < decides.length; di++) {
      const c = decides[di];
      const j = k + 1 + c;
      const ec = evCall[c], rw = reachW[c], fv = foldV[c];
      let cnt = 0;
      for (let h = 0; h < N; h++) if ((pr[h] = push[h] * R[c * N + h]) > 0) nz[cnt++] = h;
      // j's value of folding when k holds h: later responders may still call k, else k steals.
      let tot = 0, avgFold = 0;
      for (let i = 0; i < cnt; i++) {
        const h = nz[i];
        let reachP = 1, v = 0;
        for (let d = c + 1; d < nc; d++) {
          const x = d * N + h;
          v += reachP * callU(k + 1 + d, j, A[x], B[x], T[x]);
          reachP *= 1 - A[x];
        }
        cont[h] = v + reachP * uSteal[j];
        const om = COMBOS[h] * pr[h];
        tot += om;
        avgFold += om * cont[h];
      }
      avgFold = tot > 0 ? avgFold / tot : uSteal[j]; // for hands x that never face the shove
      const uk = kw[j][j], uj = jw[j][j], ut = tw[j][j]; // j's utility when k wins / j wins / they tie
      for (let x = 0; x < N; x++) {
        let t = 0, qw = 0, qt = 0, qf = 0;
        for (let i = 0; i < cnt; i++) {
          const h = nz[i];
          const hx = h * N + x;
          const p = pr[h];
          const om = p * w[hx];
          t += om;
          qw += p * wWin[hx];
          qt += p * wTie[hx];
          qf += om * cont[h];
        }
        rw[x] = t;
        // Card removal: k's range given that j holds x, for the call AND the fold value (R-3).
        fv[x] = t > 0 ? qf / t : avgFold;
        ec[x] = t > 0 ? (qw * uk + qt * ut + (t - qw - qt) * uj) / t : fv[x];
      }
    }
  };

  /** Exploitability of (push, call): Σ over the sub-game's players of what a best response gains. */
  const exploitability = (push: Float64Array, call: Float64Array[]): number => {
    evaluate(push, call);
    let gain = 0;
    for (let h = 0; h < N; h++) {
      const ev = evPush[h];
      gain += (COMBOS[h] / HANDS) * (Math.max(ev, foldK) - (push[h] * ev + (1 - push[h]) * foldK));
    }
    for (let di = 0; di < decides.length; di++) {
      const c = decides[di];
      const fv = foldV[c], cl = call[c];
      for (let x = 0; x < N; x++) {
        const e = evCall[c][x], f = fv[x];
        gain += (reachW[c][x] / PAIRS) * (Math.max(e, f) - (cl[x] * e + (1 - cl[x]) * f));
      }
    }
    return gain;
  };

  // CFR+ (regret matching+, linear averaging), simultaneous updates. Two actions per decision: regrets of "shove" /
  // "call" (q) and of "fold" (r), the current strategy is q+ / (q+ + r+). Forced callers always call.
  const cur = new Float64Array(N);
  const curCall = Array.from({ length: nc }, () => new Float64Array(N));
  const push = new Float64Array(N); // average strategies (the result)
  const call = Array.from({ length: nc }, () => new Float64Array(N));
  const rq = new Float64Array(N), rf = new Float64Array(N);
  const cq = Array.from({ length: nc }, () => new Float64Array(N));
  const cf = Array.from({ length: nc }, () => new Float64Array(N));
  const strat = (q: number, f: number) => (q + f > 0 ? q / (q + f) : 0.5);
  cur.fill(0.5);
  curCall.forEach((c, i) => c.fill(forced[i] ? 1 : 0.5));
  let wsum = 0;
  let expl = Infinity;
  let t = 1;
  for (; t <= maxIt; t++) {
    evaluate(cur, curCall);
    for (let h = 0; h < N; h++) {
      const ev = evPush[h], s = cur[h];
      const v = s * ev + (1 - s) * foldK;
      rq[h] = Math.max(0, rq[h] + ev - v);
      rf[h] = Math.max(0, rf[h] + foldK - v);
    }
    for (let di = 0; di < decides.length; di++) {
      const c = decides[di];
      const fv = foldV[c], cl = curCall[c], q = cq[c], r = cf[c], ec = evCall[c], rw = reachW[c];
      for (let x = 0; x < N; x++) {
        const e = ec[x], f = fv[x], s = cl[x], wt = rw[x];
        const v = s * e + (1 - s) * f;
        q[x] = Math.max(0, q[x] + wt * (e - v));
        r[x] = Math.max(0, r[x] + wt * (f - v));
      }
    }
    // Linear averaging of the strategies played this iteration, then the next strategies.
    wsum += t;
    const a = t / wsum;
    for (let h = 0; h < N; h++) push[h] += (cur[h] - push[h]) * a;
    for (let c = 0; c < nc; c++) for (let x = 0; x < N; x++) call[c][x] += (curCall[c][x] - call[c][x]) * a;
    for (let h = 0; h < N; h++) cur[h] = strat(rq[h], rf[h]);
    for (let di = 0; di < decides.length; di++) {
      const c = decides[di];
      for (let x = 0; x < N; x++) curCall[c][x] = strat(cq[c][x], cf[c][x]);
    }
    // The loop always ends right after this check (t === maxIt at the latest): A, B, T, R then hold the final strategies.
    if (t % CHECK_EVERY === 0 || t === maxIt) {
      expl = exploitability(push, call);
      if (expl <= target) break;
    }
  }
  if (maxIt < 1) evaluate(push, call); // no iteration ran
  const iterations = Math.min(t, maxIt);

  // Value of reaching k for every player under the final strategies.
  const value = new Float64Array(n);
  for (let h = 0; h < N; h++) {
    const f = COMBOS[h] / HANDS;
    const ps = push[h];
    for (let p = 0; p < n; p++) value[p] += f * (1 - ps) * Vnext[p];
    if (!ps) continue;
    let reachP = 1;
    for (let c = 0; c < nc; c++) {
      const j = k + 1 + c;
      const i = c * N + h;
      for (let p = 0; p < n; p++) value[p] += f * ps * reachP * callU(j, p, A[i], B[i], T[i]);
      reachP *= 1 - A[i];
    }
    for (let p = 0; p < n; p++) value[p] += f * ps * reachP * uSteal[p];
  }
  const r: SubgameResult = { push, call, expl, iterations, converged: expl <= target, value };
  if (margins) {
    // evaluate() last ran on the final average strategies (the exploitability check), so these EVs are against them.
    r.pushMargin = Float64Array.from(evPush, (e) => e - foldK);
    r.callMargin = Array.from({ length: nc }, (_, c) => (forced[c] ? new Float64Array(N).fill(Infinity) : Float64Array.from(evCall[c], (e, x) => e - foldV[c][x])));
  }
  if (withEvs) {
    // evaluate() buffers, not reused after this point: handed over as they are.
    r.evs = {
      push: evPush, fold: foldK,
      call: evCall.map((e, c) => (forced[c] ? NAN_ROW : e)),
      callFold: foldV.map((f, c) => (forced[c] ? NAN_ROW : f)),
    };
  }
  return r;
}

// ---------------------------------------------------------------------------------------------
// From the tournament settings
// ---------------------------------------------------------------------------------------------

/** 64-bit-ish FNV-1a hash of a number list (two 32-bit lanes over the float64 bits) + its length. */
function hashNumbers(a: number[]): string {
  const f = Float64Array.from(a);
  const u = new Uint32Array(f.buffer);
  let h1 = 0x811c9dc5, h2 = 0x01000193 ^ a.length;
  for (let i = 0; i < u.length; i++) {
    h1 = Math.imul(h1 ^ u[i], 0x01000193);
    h2 = Math.imul(h2 ^ u[i] ^ (i << 7), 0x5bd1e995);
  }
  return `${a.length}:${(h1 >>> 0).toString(36)}${(h2 >>> 0).toString(36)}`;
}

/** Compact cache key of a game (the payout table, up to tens of thousands of places, enters as a hash; R-4 / F-1). */
export function gameKey(g: MultiGame): string {
  return JSON.stringify({ ...g, payouts: g.payouts && hashNumbers(g.payouts) });
}

export interface PfChoice {
  mode: PfMode;
  /** 'uniform': every seat holds `uniformBb`; 'settings': the per-seat stacks of the tournament settings. */
  stackSource: 'uniform' | 'settings';
  uniformBb: number;
  /** PKO / KO events: add the bounty cash (ignored for other events). */
  pko: boolean;
  /** ICM: hands played on before the ICM valuation (FGS), at most fgsMaxHands of the table; 0 / absent = plain ICM. */
  fgs?: number;
}

/** Most FGS hands offered for a table of n seats: every extra hand multiplies the solves by the outcomes of a hand. */
export const fgsMaxHands = (n: number): number => (n <= 3 ? 3 : n <= 5 ? 2 : 1);

export interface SettingsGame {
  game: MultiGame;
  /** Seat number (1-based, as in the settings) of each position in action order. */
  seats: number[];
  /** ICM: players not at the table and the number of stack groups that model them. */
  others: number;
  fieldGroups: number;
  errors: string[];
}

/** The settings hold per-seat stacks (at least 2). */
/** 0-based seat of each position (action order) at the settings' table of n seats: button `buttonSeat`, else seat 1. */
export const settingsSeatOrder = (s: Pick<TournamentSettings, 'buttonSeat'>, n: number): number[] =>
  seatOrder(n, Number.isInteger(s.buttonSeat) && s.buttonSeat >= 1 && s.buttonSeat <= n ? s.buttonSeat - 1 : 0);

export const hasSeatStacks = (s: TournamentSettings): boolean => Array.isArray(s.stacks) && s.stacks.length >= 2;

/**
 * The stack source / PKO actually used: 'settings' without per-seat stacks falls back to uniform stacks, and with
 * uniform stacks (chosen or fallen back) PKO is off (QA B-3 P-2 / B-61: uniform stacks + PKO = everyone covers
 * everyone, "shove any two"). Returns `c` itself when it applies.
 */
function stackChoice<C extends PfChoice>(s: TournamentSettings, c: C): C {
  if (c.stackSource === 'settings' && !hasSeatStacks(s)) return { ...c, stackSource: 'uniform', pko: false };
  return c.stackSource === 'uniform' && c.pko ? { ...c, pko: false } : c;
}

/**
 * The choice actually used (what the controls show): stackChoice, and ICM falls back to chipEV in a satellite where
 * everyone left has a seat (allSeated, B-20: every action has the same $EV). Returns `c` itself when it applies. A
 * stored choice keeps its mode (it applies again when the settings change): edits patch the stored mode back in.
 */
export function effectiveChoice<C extends PfChoice>(s: TournamentSettings, c: C): C {
  const e = stackChoice(s, c);
  return e.mode === 'icm' && allSeated(s) ? { ...e, mode: 'chipEV' } : e;
}

/** PKO / KO: what the players left still play for, in buy-ins: the prizes not paid yet and the bounties on their heads. */
function poolLeft(s: TournamentSettings, b: { share: number; progressive: number }): { prizes: number; heads: number } {
  return { prizes: poolBuyIns(s.fieldSize, b.share) * (1 - paidOut(s.payouts, s.playersLeft, s.fieldSize).share), heads: b.share * bountyMean(s.fieldSize, s.playersLeft, b.progressive) * s.playersLeft };
}

/**
 * PKO / KO: bb per buy-in of bounty cash = chips in play / everything still to be won, bounties included: a chip wins later bounties too, so
 * it is worth more than its share of the prizes and a bounty is worth fewer chips (GTO Wizard's price; QA realism-8 P-1, before that 2–3 times
 * too much). The last factor: a bounty paid leaves less for the chips left, of which the winner has about two average stacks. Heads-up that is
 * everything, the winner takes both heads whoever busts when, and the bounty changes nothing.
 */
function bbPerBuyIn(s: TournamentSettings, b: { share: number; progressive: number }): number {
  const { prizes, heads } = poolLeft(s, b);
  return ((s.playersLeft * s.avgStackBb) / (prizes + heads)) * Math.max(0, 1 - 2 / s.playersLeft);
}

/** The same in ICM, as a share of the whole prize pool: the $EV of the stacks leaves the later bounties out, so the bounty is scaled down instead. */
function poolPerBuyIn(s: TournamentSettings, b: { share: number; progressive: number }): number {
  const { prizes, heads } = poolLeft(s, b);
  return (prizes / (prizes + heads) / poolBuyIns(s.fieldSize, b.share)) * Math.max(0, 1 - 2 / s.playersLeft);
}

/**
 * Builds the solver game from the tournament settings: table size (or the settings' per-seat stacks), antes,
 * button seat; ICM: payouts, players left and the "realistic" field of the other players at the settings' average
 * stack (see icm.ts realisticField); PKO / KO: bounty per seat (settings bounties, default 1)
 * and the value of one buy-in in the mode's unit (chipEV: bbPerBuyIn, ICM: poolPerBuyIn). Uses stackChoice(s, c): the mode is the one given (callers pass effectiveChoice for the UI's choice).
 */
export function gameFromSettings(s: TournamentSettings, choice: PfChoice): SettingsGame {
  const errors: string[] = [];
  const c = stackChoice(s, choice);
  const bySeat = c.stackSource === 'settings' ? s.stacks!.slice() : Array<number>(s.tableSize).fill(c.uniformBb);
  const n = bySeat.length;
  const order = settingsSeatOrder(s, n);
  const game: MultiGame = { stacks: order.map((i) => bySeat[i]), ante: { ...s.ante }, mode: c.mode };
  let others = 0;
  let groups = 0;
  if (c.mode === 'icm') {
    if (c.fgs) game.fgs = Math.min(c.fgs, fgsMaxHands(n));
    const okLeft = Number.isInteger(s.playersLeft) && s.playersLeft >= n;
    // Only places 1..playersLeft can still be taken: the rest of the table is irrelevant (and would bloat the key).
    game.payouts = okLeft ? s.payouts.slice(0, s.playersLeft) : s.payouts;
    if (!okLeft) errors.push(`Số người còn lại (${s.playersLeft}) phải ≥ số người ở bàn (${n})`);
    else {
      others = s.playersLeft - n;
      game.field = others > 0 ? realisticField(others, s.avgStackBb) : [];
      groups = game.field.length;
    }
  }
  if (c.pko && hasBounty(s.eventType) && s.bounty) {
    const { share, progressive } = s.bounty;
    const buyIn = c.mode === 'icm' ? poolPerBuyIn(s, s.bounty) : bbPerBuyIn(s, s.bounty);
    // Missing per-seat bounties: the stage's mean bounty (B-61), not 1 (mid ≈ 1.41×, final table ≈ 11×).
    const dflt = defaultBountyUnits(s);
    game.bounty = { units: order.map((i) => s.bounties?.[i] ?? dflt), share, progressive, buyIn };
  }
  errors.push(...multiGameErrors(game));
  return { game, seats: order.map((i) => i + 1), others, fieldGroups: groups, errors };
}

/**
 * PKO / KO: what busting a player with a 1× (starting) bounty is worth in the solver, in bb: the cash paid now × bb per
 * buy-in (bbPerBuyIn). null for other events.
 */
export function bountyBb(s: TournamentSettings): number | null {
  if (!hasBounty(s.eventType) || !s.bounty) return null;
  const bb = bountyWorth(1, s.bounty) * bbPerBuyIn(s, s.bounty);
  return Number.isFinite(bb) ? bb : null;
}
