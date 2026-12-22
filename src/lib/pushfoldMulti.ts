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
//  - PKO / KO: when the winner busts the loser, the loser's bounty is added: the immediate cash part
//    (bountyValue().cash) plus TOHEAD_FACTOR × the part that goes onto the winner's own head (only collected later,
//    by whoever busts him; QA B-3 P-3).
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
import { bountyValue, fieldCount, FieldGroup, fieldGroups, groupLevels, icmSortedEquity, poolBuyIns, realisticField, tupleCount } from './icm';
import { isNum } from './num';
import { EquityMatrix, N_CLASSES } from './pushfold';
import { allSeated, AnteType, defaultBountyUnits, hasBounty, TournamentSettings } from './tournament';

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
  /** PKO / KO: bounty per seat in starting-bounty units (action order), and the utility of one buy-in. */
  bounty?: { units: number[]; share: number; progressive: number; buyIn: number };
}

/** A precomputed ICM payoff table (DRILL-1 B-22: computed in parallel by the worker's ICM pool, icmPool.ts). */
export interface IcmTable {
  /** Equity per sorted final-stack multiset (stackKey of icmOutcomes' lists → icmEvalSorted's eq). */
  table: Map<string, number[]>;
  /** Some evaluation was approximate (merged). */
  approx: boolean;
}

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
  /**
   * ICM: the payoff table of every outcome (icmOutcomes keys), computed elsewhere with icmEvalSorted at icmBudget (same
   * values, so the solve is identical); the solve then makes no ICM evaluation of its own.
   */
  icm?: IcmTable;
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
  /** ICM: some payoff evaluation was approximate (table players merged into the field, see icm.ts). */
  icmApprox: boolean;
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
/**
 * PKO: share of the "onto your own head" part of a won bounty that is counted as value now (QA B-3 P-3). That part is
 * only collected when someone busts you (or when you win the event); 0.5 is a conventional middle between ignoring it
 * (0) and counting it at face value (1).
 */
export const TOHEAD_FACTOR = 0.5;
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

/** ICM evaluation cache (by sorted stacks) and whether any evaluation had to merge players (icm.ts 'merged'). */
interface IcmCtx { cache: Map<string, number[]>; approx: boolean; budget?: number }

const newIcmCtx = (g: MultiGame, pre?: IcmTable): IcmCtx => ({
  cache: pre ? new Map(pre.table) : new Map(), approx: pre?.approx ?? false, budget: g.mode === 'icm' ? icmStateCap(g) : undefined,
});

/** Cache key of a sorted stack multiset (busted = 0). */
export const stackKey = (sorted: readonly number[]) => sorted.map((x) => x.toFixed(9)).join(',');

/**
 * ICM equity of a sorted final-stack multiset (busted = 0; the cache-miss body of icmUtilities): busted players get the
 * average payout of the places they take. `budget`: icmBudget(g).
 */
export const icmEvalSorted = (g: Pick<MultiGame, 'payouts' | 'field'>, sorted: readonly number[], budget: number | undefined): { eq: number[]; approx: boolean } =>
  icmSortedEquity(sorted, g.payouts!, g.field, budget);

/** ICM equity per table player (busted players: average payout of the places they take), cached by stack multiset. */
function icmUtilities(g: MultiGame, final: number[], ctx: IcmCtx): number[] {
  const n = final.length;
  const order = final.map((_, p) => p).sort((a, b) => final[a] - final[b]);
  const sorted = order.map((p) => (final[p] > EPS ? final[p] : 0));
  const key = stackKey(sorted);
  let eqSorted = ctx.cache.get(key);
  if (!eqSorted) {
    const r = icmEvalSorted(g, sorted, ctx.budget);
    if (r.approx) ctx.approx = true;
    eqSorted = r.eq;
    ctx.cache.set(key, eqSorted);
  }
  const u = new Array<number>(n);
  order.forEach((p, i) => (u[p] = eqSorted![i]));
  return u;
}

/** What busting a player carrying `units` bounties is worth, in buy-ins: cash + TOHEAD_FACTOR × the to-head part (P-3). */
function bountyWorth(units: number, bounty: { share: number; progressive: number }): number {
  const v = bountyValue(units, bounty);
  return v.cash + TOHEAD_FACTOR * v.toHead;
}

/**
 * What busting a player carrying `units` bounties is worth in the game's payoff units (chipEV: bb; ICM: share of the
 * prize pool), exactly as the solver adds it; 0 without bounties (QA B-6 P-2: the drill shows this, not bountyBb).
 */
export function bountyPayoff(g: Pick<MultiGame, 'bounty'>, units: number): number {
  return g.bounty ? bountyWorth(units, g.bounty) * g.bounty.buyIn : 0;
}

/** Utility of every table player for final stacks (+ the loser's bounty cash to the winner when the loser busted). */
function utilities(g: MultiGame, final: number[], ctx: IcmCtx, winner = -1, loser = -1): Float64Array {
  const u = Float64Array.from(g.mode === 'chipEV' ? final : icmUtilities(g, final, ctx));
  if (g.bounty && winner >= 0 && final[loser] <= EPS) u[winner] += bountyWorth(g.bounty.units[loser], g.bounty) * g.bounty.buyIn;
  return u;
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
  /** Some ICM evaluation merged table players into the field (very large payout tables). */
  icmApprox: boolean;
}

/**
 * Utilities of every outcome (fold-around steals, the BB walk, both results of every shover/caller all-in). With
 * `fromSeat` only the outcomes of openers ≥ fromSeat (and the BB walk) are computed; the others are empty arrays.
 */
export function payoffs(g: MultiGame, ctx = newIcmCtx(g), fromSeat = 0): Payoffs {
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
  return { steal, kw, jw, tw, forced, icmApprox: ctx.approx };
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
  const ctx = newIcmCtx(g, opts.icm);
  const P = payoffs(g, ctx, from);
  opts.onProgress?.(1, total);
  // ICM: prize-pool share per bb (average $ value of a chip at this table) expresses ICM values in bb; 1 in chipEV.
  let chipValue = 1;
  if (g.mode === 'icm') {
    const base = utilities(g, g.stacks, ctx);
    chipValue = base.reduce((a, b) => a + b, 0) / g.stacks.reduce((a, b) => a + b, 0);
    if (!(chipValue > 0)) chipValue = 1;
  }
  const mt = matrixTables(m);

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
    exploitability: expl, iterations, converged, target, icmApprox: P.icmApprox, fromSeat: from,
    ...(opts.margins ? { margins: { push: mPush, call: mCall } } : {}),
    ...(opts.evs ? { evs } : {}),
  };
}

/** The first opener a solve with `fromSeat` solves: clamped to 0..n − 2 (integer). */
export const subgameFrom = (n: number, fromSeat: number | undefined): number =>
  Math.max(0, Math.min(n - 2, Math.floor(isNum(fromSeat) ? fromSeat : 0)));

/**
 * The first opener of a solve that will be stored in the worker cache over `cached` (the entry under the same game key;
 * undefined: none): at most the cached entry's, so a drill sub-game solve never evicts a fuller solve (QA DRILL-1 R-2:
 * the next Push/Fold / Study request would re-solve the whole game). A solve that is not stored (`store` false) solves
 * only what it needs.
 */
export const cachedSolveFrom = (need: number | undefined, cached: number | undefined, store: boolean): number | undefined =>
  store && cached !== undefined ? Math.min(cached, need ?? 0) : need;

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

/** Max ICM DP states of one payoff evaluation (every table seat stays explicit, see `solverField`). */
export const SOLVER_STATE_BUDGET = 1 << 22;
/**
 * Max ICM DP states summed over all payoff evaluations of one solve (the distinct outcome stack multisets, see
 * `icmEvaluations`). At ≈ 30 ns per state this keeps the payoffs of the worst case (9 distinct stacks) near 5 s; uniform
 * stacks share most evaluations and can afford a finer field (QA B-3 P-1 / F-2).
 */
const SOLVER_WORK_BUDGET = 1.6e8;

/**
 * DP states of the exact ICM engine for t table players and these field groups: 2^t × #(placed counts per group,
 * Σ < k). Closed form per group pair; may stop counting (returning a value > cap) once the count exceeds `cap` (F-1).
 */
export function icmStates(t: number, groups: FieldGroup[], paid: number, cap = Infinity): number {
  const k = Math.min(paid, t + fieldCount(groups));
  return 2 ** t * tupleCount(fieldGroups(groups).map((g) => g.count), k - 1, cap / 2 ** t);
}

/**
 * Distinct sorted final stacks (busted = 0) of every outcome the solver evaluates, plus the starting stacks. With
 * `fromSeat`: only the outcomes a sub-game solve from that opener evaluates (payoffs' `fromSeat`).
 */
export function icmOutcomes(g: MultiGame, fromSeat = 0): number[][] {
  const n = g.stacks.length;
  const pg = posts(g);
  const out = [g.stacks];
  for (let k = fromSeat; k < n; k++) out.push(stealStacks(g, k, pg));
  for (let k = fromSeat; k < n - 1; k++) {
    for (let j = k + 1; j < n; j++) out.push(showdownStacks(g, k, j, k, pg), showdownStacks(g, k, j, j, pg), tieStacks(g, k, j, pg));
  }
  const seen = new Map<string, number[]>();
  for (const f of out) {
    const sorted = f.map((x) => (x > EPS ? x : 0)).sort((a, b) => a - b);
    seen.set(stackKey(sorted), sorted);
  }
  return [...seen.values()];
}

/**
 * ICM work of one solve in units of "one evaluation with every seat alive": Σ over the distinct outcome multisets of
 * 2^(alive − n) (busted players leave the DP; the payoffs are cached by multiset).
 */
function icmEvaluations(g: MultiGame): number {
  const n = g.stacks.length;
  return icmOutcomes(g).reduce((a, f) => a + 2 ** (f.filter((x) => x > 0).length - n), 0);
}

/** ICM DP states allowed per payoff evaluation of this game: the work budget shared by its distinct evaluations. */
const icmStateCap = (g: MultiGame): number => Math.min(SOLVER_STATE_BUDGET, SOLVER_WORK_BUDGET / Math.max(1, icmEvaluations(g)));
/** The ICM state budget of one payoff evaluation of this game (icmEvalSorted's `budget`; DRILL-1 B-22). */
export const icmBudget = icmStateCap;

/** Alive players (stack > 0) of a sorted outcome. */
const aliveOf = (sorted: readonly number[]): number => sorted.reduce((a, x) => a + (x > 0 ? 1 : 0), 0);

/**
 * Estimated DP states of the solve's ICM payoffs (B-22: below POOL_MIN_STATES the worker evaluates inline, spawning
 * helpers costs more than it saves): Σ over the outcomes of min(budget, icmStates(alive, field, paid)).
 */
export function icmWorkStates(g: MultiGame, lists: readonly number[][] = icmOutcomes(g), budget = icmBudget(g)): number {
  const paid = g.payouts?.length ?? 0;
  return lists.reduce((a, f) => a + Math.min(budget, icmStates(aliveOf(f), g.field ?? [], paid, budget)), 0);
}

/**
 * The outcome lists in the order the ICM pool hands them out (DRILL-1 B-22): estimated cost first (DP states
 * min(budget, icmStates(alive)), then 2^alive), so the long evaluations start early and the short ones fill the tail.
 * Pure; a sorted copy.
 */
export function poolOrder(g: MultiGame, lists: readonly number[][], budget = icmBudget(g)): number[][] {
  const paid = g.payouts?.length ?? 0;
  const cost = new Map(lists.map((f) => [f, Math.min(budget, icmStates(aliveOf(f), g.field ?? [], paid, budget)) + 2 ** aliveOf(f)]));
  return [...lists].sort((a, b) => cost.get(b)! - cost.get(a)!);
}

/**
 * Makespan of list scheduling (each job, in order, to the worker free first), the pool's pull schedule: the ICM
 * payoff phase with `workers` threads when job i takes times[i] (bench drill.payoffs.split3.max). Pure.
 */
export function listScheduleMakespan(times: readonly number[], workers: number): number {
  const free = new Array<number>(Math.max(1, Math.floor(workers))).fill(0);
  for (const t of times) {
    let j = 0;
    for (let i = 1; i < free.length; i++) if (free[i] < free[j]) j = i;
    free[j] += t;
  }
  return Math.max(...free);
}

/**
 * The field model used by the solver's ICM payoffs (QA B-3 P-1). An evaluation may use `cap` DP states. If the exact
 * DP with every table seat explicit fits with the given groups, they are used as they are; else the two groups with
 * the biggest stacks are merged (chips preserved) while at least 2 groups remain — the SHORTEST group is never merged
 * away, the short stacks of the field drive the bubble pressure — and the finest variant that fits exactly is used
 * (exact payoffs on one model, no per-evaluation noise in EV differences). If none fits, the given groups are kept and
 * icm.ts merges table seats into the field per evaluation within the cap (labelled approximate; the field's stack
 * shape matters more than exact seats, QA B-2). Merging down to ONE average group is never chosen: it removes the
 * field's short stacks and roughly doubled bubble call ranges (BB vs SB 17.3% instead of 9.8%). The state counts are
 * closed-form with an early exit (F-1), cheap enough to run on every settings change.
 */
export function solverField(groups: FieldGroup[], t: number, paid: number, cap = SOLVER_STATE_BUDGET): FieldGroup[] {
  // icm.ts groupLevels: the non-empty groups sorted by stack, then the two biggest merged one by one.
  const levels = groupLevels(groups.map((g) => ({ n: g.count, s: g.stack }))).map((l) => l.groups.map(({ n, s }) => ({ count: n, stack: s })));
  return levels.find((gs, i) => (i === 0 || gs.length >= 2) && icmStates(t, gs, paid, cap) <= cap) ?? levels[0];
}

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
}

export interface SettingsGame {
  game: MultiGame;
  /** Seat number (1-based, as in the settings) of each position in action order. */
  seats: number[];
  /** ICM: players not at the table and how many field groups the solver uses (of `realisticGroups` non-empty ones). */
  others: number;
  fieldGroups: number;
  realisticGroups: number;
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

/** PKO / KO: bb per buy-in = chips in play / non-bounty prize pool. */
const bbPerBuyIn = (s: TournamentSettings, share: number): number => (s.playersLeft * s.avgStackBb) / poolBuyIns(s.fieldSize, share);

/**
 * Builds the solver game from the tournament settings: table size (or the settings' per-seat stacks), antes,
 * button seat; ICM: payouts, players left and the "realistic" field of the other players at the settings' average
 * stack (see icm.ts realisticField, merged by `solverField`); PKO / KO: bounty per seat (settings bounties, default 1)
 * and the value of one buy-in in the mode's unit (chipEV: bb per buy-in = chips in play / prize pool, ICM: share of
 * the pool). Uses stackChoice(s, c): the mode is the one given (callers pass effectiveChoice for the UI's choice).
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
  let realistic = 0;
  if (c.mode === 'icm') {
    const okLeft = Number.isInteger(s.playersLeft) && s.playersLeft >= n;
    // Only places 1..playersLeft can still be taken: the rest of the table is irrelevant (and would bloat the key).
    game.payouts = okLeft ? s.payouts.slice(0, s.playersLeft) : s.payouts;
    if (!okLeft) errors.push(`Số người còn lại (${s.playersLeft}) phải ≥ số người ở bàn (${n})`);
    else {
      others = s.playersLeft - n;
      const raw = others > 0 ? realisticField(others, s.avgStackBb) : [];
      const field = raw.length ? solverField(raw, n, game.payouts.length, icmStateCap(game)) : [];
      game.field = field;
      groups = field.length;
      realistic = raw.length;
    }
  }
  if (c.pko && hasBounty(s.eventType) && s.bounty) {
    const { share, progressive } = s.bounty;
    const buyIn = c.mode === 'icm' ? 1 / poolBuyIns(s.fieldSize, share) : bbPerBuyIn(s, share);
    // Missing per-seat bounties: the stage's mean bounty (B-61), not 1 (mid ≈ 1.41×, final table ≈ 11×).
    const dflt = defaultBountyUnits(s);
    game.bounty = { units: order.map((i) => s.bounties?.[i] ?? dflt), share, progressive, buyIn };
  }
  errors.push(...multiGameErrors(game));
  return { game, seats: order.map((i) => i + 1), others, fieldGroups: groups, realisticGroups: realistic, errors };
}

/**
 * PKO / KO: what busting a player with a 1× (starting) bounty is worth in the solver, in bb: (cash + TOHEAD_FACTOR ×
 * to-head part) × bb per buy-in (chips in play / non-bounty prize pool). null for other events.
 */
export function bountyBb(s: TournamentSettings): number | null {
  if (!hasBounty(s.eventType) || !s.bounty) return null;
  const bb = bountyWorth(1, s.bounty) * bbPerBuyIn(s, s.bounty.share);
  return Number.isFinite(bb) ? bb : null;
}
