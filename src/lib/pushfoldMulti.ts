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
import { HAND_CLASSES } from './hands';
import { bountyValue, fieldCount, FieldGroup, icm, poolBuyIns, realisticField, tupleCount } from './icm';
import { isNum } from './num';
import { EquityMatrix, N_CLASSES } from './pushfold';
import { AnteType, hasBounty, TournamentSettings } from './tournament';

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

export interface MultiSolveOptions {
  /** Exploitability target per opening seat, in bb (ICM: bb-equivalent, see `chipValue`). */
  target?: number;
  /** Iteration cap per opening seat. */
  maxIterations?: number;
  /** Progress: called after the payoffs (done = 1) and after every opening seat (done = 2 .. total). */
  onProgress?: (done: number, total: number) => void;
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
  /** ICM: prize-pool share per bb (average $ value of a chip at this table) used to express ICM values in bb. 1 in chipEV. */
  chipValue: number;
  /** ICM: some payoff evaluation was approximate (table players merged into the field, see icm.ts). */
  icmApprox: boolean;
}

export const MAX_SEATS = 9;
export const MAX_STACK_BB = 100;
export const DEFAULT_TARGET = 0.002;
export const DEFAULT_MAX_ITERATIONS = 1000;
/**
 * PKO: share of the "onto your own head" part of a won bounty that is counted as value now (QA B-3 P-3). That part is
 * only collected when someone busts you (or when you win the event); 0.5 is a conventional middle between ignoring it
 * (0) and counting it at face value (1).
 */
export const TOHEAD_FACTOR = 0.5;
const SB = 0.5;
const BB = 1;
const N = N_CLASSES;
const COMBOS = HAND_CLASSES.map((h) => h.combos.length);
/** Hands and hand pairs: 1326 starting hands, 1225 for the second player. */
const HANDS = 1326;
const PAIRS = 1326 * 1225;
const EPS = 1e-9;
/** Exploitability is measured every CHECK_EVERY iterations (it costs one iteration). */
const CHECK_EVERY = 10;

/** Position names in action order for an N-handed table. */
export function positionLabels(n: number): string[] {
  if (n === 2) return ['SB', 'BB'];
  if (n <= 6) return ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'].slice(6 - n);
  return ['UTG', ...Array.from({ length: n - 7 }, (_, i) => `UTG+${i + 1}`), 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'];
}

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

/** Chips each seat posts before the cards are dealt (blind first, then ante, capped by the stack) and its live stack. */
export function posts(g: MultiGame): { blind: number[]; ante: number[]; live: number[] } {
  const n = g.stacks.length;
  const blind = g.stacks.map((s, p) => Math.min(s, p === n - 1 ? BB : p === n - 2 ? SB : 0));
  const ante = g.stacks.map((s, p) => {
    const a = g.ante.type === 'classic' ? g.ante.amount : g.ante.type === 'bb' && p === n - 1 ? g.ante.amount : 0;
    return Math.min(s - blind[p], a);
  });
  return { blind, ante, live: g.stacks.map((s, p) => s - ante[p]) };
}

/**
 * Final stacks when everyone folds to seat k's shove (k = last seat: the BB's walk). k wins every ante and each other
 * blind up to his own live stack (the excess of a bigger blind is returned; R-2).
 */
export function stealStacks(g: MultiGame, k: number): number[] {
  const { blind, ante, live } = posts(g);
  const taken = blind.map((b, p) => (p === k ? b : Math.min(b, live[k])));
  const dead = taken.reduce((a, b) => a + b, 0) + ante.reduce((a, b) => a + b, 0);
  return g.stacks.map((s, p) => (p === k ? s - ante[p] - blind[p] + dead : s - ante[p] - taken[p]));
}

/** Confrontation k vs j: effective stack, the dead money in the pot and what each folded player lost. */
function confrontation(g: MultiGame, k: number, j: number): { e: number; dead: number; lost: number[] } {
  const { blind, ante, live } = posts(g);
  const e = Math.min(live[k], live[j]);
  // Folded players lose their ante and their blind up to E (the excess of a bigger blind is returned).
  const lost = g.stacks.map((_, p) => ante[p] + (p === k || p === j ? 0 : Math.min(blind[p], e)));
  return { e, dead: lost.reduce((a, b) => a + b, 0), lost };
}

/** Final stacks after the all-in of opener k vs caller j, won by `winner` (k or j). */
export function showdownStacks(g: MultiGame, k: number, j: number, winner: number): number[] {
  const { ante } = posts(g);
  const { e, dead, lost } = confrontation(g, k, j);
  const loser = winner === k ? j : k;
  return g.stacks.map((s, p) => (p === winner ? s - ante[p] + e + dead : p === loser ? s - ante[p] - e : s - lost[p]));
}

/** Final stacks after the all-in of opener k vs caller j when they tie: the pot is split, nobody busts (R-1). */
export function tieStacks(g: MultiGame, k: number, j: number): number[] {
  const { ante } = posts(g);
  const { dead, lost } = confrontation(g, k, j);
  return g.stacks.map((s, p) => (p === k || p === j ? s - ante[p] + dead / 2 : s - lost[p]));
}

/**
 * Seat j has no decision facing k's shove: his posted blind already covers the effective stack (he is all-in on his
 * blind, or k's live stack is no bigger than his blind). He is a forced caller (R-2).
 */
export function forcedCaller(g: MultiGame, k: number, j: number): boolean {
  const { blind, live } = posts(g);
  return blind[j] > 0 && blind[j] >= Math.min(live[k], live[j]) - EPS;
}

/** ICM evaluation cache (by sorted stacks) and whether any evaluation had to merge players (icm.ts 'merged'). */
interface IcmCtx { cache: Map<string, number[]>; approx: boolean; budget?: number }

/** ICM equity per table player (busted players: average payout of the places they take), cached by stack multiset. */
function icmUtilities(g: MultiGame, final: number[], ctx: IcmCtx): number[] {
  const cache = ctx.cache;
  const n = final.length;
  const payouts = g.payouts!;
  const others = fieldCount(g.field);
  const order = final.map((_, p) => p).sort((a, b) => final[a] - final[b]);
  const sorted = order.map((p) => (final[p] > EPS ? final[p] : 0));
  const key = sorted.map((x) => x.toFixed(9)).join(',');
  let eqSorted = cache.get(key);
  if (!eqSorted) {
    eqSorted = new Array<number>(n).fill(0);
    const busted = sorted.filter((x) => x === 0).length;
    const total = n + others;
    let pay = 0;
    for (let place = total - busted; place < total; place++) pay += payouts[place] ?? 0;
    for (let i = 0; i < busted; i++) eqSorted[i] = pay / busted;
    const alive = sorted.slice(busted);
    if (alive.length + others >= 2) {
      const r = icm(alive, payouts, g.field, { stateBudget: ctx.budget });
      if (r.method !== 'exact') ctx.approx = true;
      r.equity.forEach((e, i) => (eqSorted![busted + i] = e));
    }
    else if (alive.length === 1) eqSorted[n - 1] = payouts[0] ?? 0;
    cache.set(key, eqSorted);
  }
  const u = new Array<number>(n);
  order.forEach((p, i) => (u[p] = eqSorted![i]));
  return u;
}

/** Utility of every table player for final stacks (+ the loser's bounty cash to the winner when the loser busted). */
function utilities(g: MultiGame, final: number[], ctx: IcmCtx, winner = -1, loser = -1): Float64Array {
  const u = Float64Array.from(g.mode === 'chipEV' ? final : icmUtilities(g, final, ctx));
  if (g.bounty && winner >= 0 && final[loser] <= EPS) {
    const v = bountyValue(g.bounty.units[loser], g.bounty);
    u[winner] += (v.cash + TOHEAD_FACTOR * v.toHead) * g.bounty.buyIn;
  }
  return u;
}

export interface Payoffs {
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

/** Utilities of every outcome (fold-around steals, the BB walk, both results of every shover/caller all-in). */
export function payoffs(g: MultiGame): Payoffs {
  const n = g.stacks.length;
  const ctx: IcmCtx = { cache: new Map(), approx: false, budget: g.mode === 'icm' ? icmStateCap(g) : undefined };
  const steal = Array.from({ length: n }, (_, k) => utilities(g, stealStacks(g, k), ctx));
  const kw: Float64Array[][] = [];
  const jw: Float64Array[][] = [];
  const tw: Float64Array[][] = [];
  const forced: boolean[][] = [];
  const none = new Float64Array(0);
  for (let k = 0; k < n - 1; k++) {
    kw.push([]); jw.push([]); tw.push([]); forced.push([]);
    for (let j = 0; j < n; j++) {
      forced[k].push(j > k && forcedCaller(g, k, j));
      if (j <= k) { kw[k].push(none); jw[k].push(none); tw[k].push(none); continue; }
      kw[k].push(utilities(g, showdownStacks(g, k, j, k), ctx, k, j));
      jw[k].push(utilities(g, showdownStacks(g, k, j, j), ctx, j, k));
      tw[k].push(utilities(g, tieStacks(g, k, j), ctx));
    }
  }
  return { steal, kw, jw, tw, forced, icmApprox: ctx.approx };
}

/** Shape of src/lib/equity-ties.json: upper triangle with the diagonal (i ≤ j, row-major) of round(P(tie) × scale). */
export interface TieMatrixData {
  samplesPerPair: number;
  scale: number;
  tie: number[];
}

/** Equity matrix plus the all-in tie probability per class pair (169×169, symmetric). */
export type TieEquityMatrix = EquityMatrix & { tie?: Float32Array };

/** Adds the shipped tie matrix (equity-ties.json) to an equity matrix: ties then split the pot in the solver (R-1). */
export function withTies(m: EquityMatrix, data: TieMatrixData): TieEquityMatrix {
  if (data.tie.length !== (N * (N + 1)) / 2) throw new Error('equity-ties.json has the wrong size');
  const tie = new Float32Array(N * N);
  let p = 0;
  for (let i = 0; i < N; i++) for (let j = i; j < N; j++) tie[i * N + j] = tie[j * N + i] = data.tie[p++] / data.scale;
  return { ...m, tie };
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
  const steps = n;
  const P = payoffs(g);
  opts.onProgress?.(1, steps);
  let chipValue = 1;
  if (g.mode === 'icm') {
    const base = utilities(g, g.stacks, { cache: new Map(), approx: false, budget: icmStateCap(g) });
    chipValue = base.reduce((a, b) => a + b, 0) / g.stacks.reduce((a, b) => a + b, 0);
    if (!(chipValue > 0)) chipValue = 1;
  }
  // P(k wins) and P(tie) per class pair: equity = P(win) + P(tie)/2 (tie clamped so both P(win), P(lose) ≥ 0).
  const win = new Float64Array(N * N);
  const tie = new Float64Array(N * N);
  for (let i = 0; i < N * N; i++) {
    const e = m.eq[i];
    const t = Math.min(m.tie ? m.tie[i] : 0, 2 * Math.min(e, 1 - e));
    tie[i] = t;
    win[i] = e - t / 2;
  }
  const w = Float64Array.from(m.w);
  const rowW = new Float64Array(N);
  for (let h = 0; h < N; h++) for (let x = 0; x < N; x++) rowW[h] += w[h * N + x];

  const push: number[][] = new Array(n - 1);
  const call: number[][][] = new Array(n - 1);
  const explBy = new Array<number>(n - 1);
  const iterations = new Array<number>(n - 1);
  let converged = true;
  let V = P.steal[n - 1]; // value of "folded to seat k + 1" for every player; starts at the BB walk
  for (let k = n - 2; k >= 0; k--) {
    const r = solveSubgame(k, n, P, V, win, tie, w, rowW, target * chipValue, maxIt);
    push[k] = Array.from(r.push, round3);
    call[k] = Array.from({ length: n }, (_, j) => (j > k ? Array.from(r.call[j - k - 1], round3) : []));
    explBy[k] = r.expl / chipValue;
    iterations[k] = r.iterations;
    converged &&= r.converged;
    V = r.value;
    opts.onProgress?.(n - k, steps);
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
    exploitability: expl, iterations, converged, target, chipValue, icmApprox: P.icmApprox,
  };
}

const round3 = (x: number) => Math.round(x * 1000) / 1000;

interface SubgameResult {
  push: Float64Array;
  call: Float64Array[];
  expl: number;
  iterations: number;
  converged: boolean;
  /** Value for every player of reaching this opener (folded to k). */
  value: Float64Array;
}

/** Solves "folded to k": k shoves or folds, seats k+1..n−1 call or fold (first caller only). */
function solveSubgame(
  k: number, n: number, P: Payoffs, Vnext: Float64Array, win: Float64Array, tie: Float64Array, w: Float64Array,
  rowW: Float64Array, target: number, maxIt: number,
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
  const foldK = Vnext[k];
  const uSteal = P.steal[k];
  const kw = P.kw[k], jw = P.jw[k], tw = P.tw[k];
  const forced = Array.from({ length: nc }, (_, c) => P.forced[k][k + 1 + c]);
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
          const wc = w[row + x] * cl[x];
          a += wc;
          b += wc * win[row + x];
          t += wc * tie[row + x];
        }
        A[c * N + h] = a / rowW[h];
        B[c * N + h] = b / rowW[h];
        T[c * N + h] = t / rowW[h];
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
    for (let c = 0; c < nc; c++) {
      const j = k + 1 + c;
      const ec = evCall[c], rw = reachW[c], fv = foldV[c];
      let cnt = 0;
      for (let h = 0; h < N; h++) if (push[h] * R[c * N + h] > 0) nz[cnt++] = h;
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
        const om = COMBOS[h] * push[h] * R[c * N + h];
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
          const om = push[h] * R[c * N + h] * w[hx];
          t += om;
          qw += om * win[hx];
          qt += om * tie[hx];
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
    for (let c = 0; c < nc; c++) {
      if (forced[c]) continue;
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
  const avg = new Float64Array(N);
  const avgCall = Array.from({ length: nc }, () => new Float64Array(N));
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
    for (let c = 0; c < nc; c++) {
      if (forced[c]) continue;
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
    for (let h = 0; h < N; h++) avg[h] += (cur[h] - avg[h]) * a;
    for (let c = 0; c < nc; c++) for (let x = 0; x < N; x++) avgCall[c][x] += (curCall[c][x] - avgCall[c][x]) * a;
    for (let h = 0; h < N; h++) cur[h] = strat(rq[h], rf[h]);
    for (let c = 0; c < nc; c++) if (!forced[c]) for (let x = 0; x < N; x++) curCall[c][x] = strat(cq[c][x], cf[c][x]);
    if (t % CHECK_EVERY === 0 || t === maxIt) {
      expl = exploitability(avg, avgCall);
      if (expl <= target) break;
    }
  }
  const iterations = Math.min(t, maxIt);
  const push = avg, call = avgCall;
  evaluate(push, call); // A, B, T, R of the final strategies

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
  return { push, call, expl, iterations, converged: expl <= target, value };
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
export const SOLVER_WORK_BUDGET = 1.6e8;

/**
 * DP states of the exact ICM engine for t table players and these field groups: 2^t × #(placed counts per group,
 * Σ < k). Closed form per group pair; may stop counting (returning a value > cap) once the count exceeds `cap` (F-1).
 */
export function icmStates(t: number, groups: FieldGroup[], paid: number, cap = Infinity): number {
  const counts = groups.filter((g) => g.count > 0).map((g) => g.count);
  const k = Math.min(paid, t + counts.reduce((a, c) => a + c, 0));
  return 2 ** t * tupleCount(counts, k - 1, cap / 2 ** t);
}

/** Distinct sorted final stacks (busted = 0) of every outcome the solver evaluates, plus the starting stacks. */
function outcomeStacks(g: MultiGame): number[][] {
  const n = g.stacks.length;
  const out = [g.stacks];
  for (let k = 0; k < n; k++) out.push(stealStacks(g, k));
  for (let k = 0; k < n - 1; k++) {
    for (let j = k + 1; j < n; j++) out.push(showdownStacks(g, k, j, k), showdownStacks(g, k, j, j), tieStacks(g, k, j));
  }
  const seen = new Map<string, number[]>();
  for (const f of out) {
    const sorted = f.map((x) => (x > EPS ? x : 0)).sort((a, b) => a - b);
    seen.set(sorted.map((x) => x.toFixed(9)).join(','), sorted);
  }
  return [...seen.values()];
}

/**
 * ICM work of one solve in units of "one evaluation with every seat alive": Σ over the distinct outcome multisets of
 * 2^(alive − n) (busted players leave the DP; the payoffs are cached by multiset).
 */
export function icmEvaluations(g: MultiGame): number {
  const n = g.stacks.length;
  return outcomeStacks(g).reduce((a, f) => a + 2 ** (f.filter((x) => x > 0).length - n), 0);
}

/** ICM DP states allowed per payoff evaluation of this game: the work budget shared by its distinct evaluations. */
export const icmStateCap = (g: MultiGame): number => Math.min(SOLVER_STATE_BUDGET, SOLVER_WORK_BUDGET / Math.max(1, icmEvaluations(g)));

const fieldMemo = new Map<string, FieldGroup[]>();

/**
 * The field model used by the solver's ICM payoffs (QA B-3 P-1). An evaluation may use `cap` DP states. If the exact
 * DP with every table seat explicit fits with the given groups, they are used as they are; else the two groups with
 * the biggest stacks are merged (chips preserved) while at least 2 groups remain — the SHORTEST group is never merged
 * away, the short stacks of the field drive the bubble pressure — and the finest variant that fits exactly is used
 * (exact payoffs on one model, no per-evaluation noise in EV differences). If none fits, the given groups are kept and
 * icm.ts merges table seats into the field per evaluation within the cap (labelled approximate; the field's stack
 * shape matters more than exact seats, QA B-2). Merging down to ONE average group is never chosen: it removes the
 * field's short stacks and roughly doubled bubble call ranges (BB vs SB 17.3% instead of 9.8%). Memoised; the state
 * counts are closed-form with an early exit (F-1).
 */
export function solverField(groups: FieldGroup[], t: number, paid: number, cap = SOLVER_STATE_BUDGET): FieldGroup[] {
  const gs0 = groups.filter((g) => g.count > 0).map((g) => ({ count: g.count, stack: g.stack })).sort((a, b) => a.stack - b.stack);
  const key = `${JSON.stringify(gs0)}|${t}|${paid}|${cap}`;
  let best = fieldMemo.get(key);
  if (!best) {
    best = gs0;
    for (let gs = gs0; gs.length >= 2 || gs === gs0;) {
      if (icmStates(t, gs, paid, cap) <= cap) { best = gs; break; }
      if (gs.length <= 2) break;
      const x = gs[gs.length - 2], y = gs[gs.length - 1];
      gs = [...gs.slice(0, -2), { count: x.count + y.count, stack: (x.count * x.stack + y.count * y.stack) / (x.count + y.count) }];
    }
    if (fieldMemo.size >= 64) fieldMemo.delete(fieldMemo.keys().next().value!);
    fieldMemo.set(key, best);
  }
  return best.map((g) => ({ ...g }));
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

/** Seat (0-based) of each position in action order for a table of n with the button at seat index b. */
export function seatOrder(n: number, b: number): number[] {
  return Array.from({ length: n }, (_, p) => (n === 2 ? b + p : b + 3 + p) % n);
}

/**
 * Builds the solver game from the tournament settings: table size (or the settings' per-seat stacks), antes,
 * button seat; ICM: payouts, players left and the "realistic" field of the other players at the settings' average
 * stack (see icm.ts realisticField, merged by `solverField`); PKO / KO: bounty per seat (settings bounties, default 1)
 * and the value of one buy-in in the mode's unit (chipEV: bb per buy-in = chips in play / prize pool, ICM: share of
 * the pool).
 */
export function gameFromSettings(s: TournamentSettings, c: PfChoice): SettingsGame {
  const errors: string[] = [];
  const useSettings = c.stackSource === 'settings' && Array.isArray(s.stacks) && s.stacks.length >= 2;
  const bySeat = useSettings ? s.stacks!.slice() : Array<number>(s.tableSize).fill(c.uniformBb);
  const n = bySeat.length;
  const b = Number.isInteger(s.buttonSeat) && s.buttonSeat >= 1 && s.buttonSeat <= n ? s.buttonSeat - 1 : 0;
  const order = seatOrder(n, b);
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
    const share = s.bounty.share;
    const pool = poolBuyIns(s.fieldSize, share);
    const chips = s.playersLeft * s.avgStackBb;
    const buyIn = c.mode === 'icm' ? 1 / pool : chips / pool;
    game.bounty = { units: order.map((i) => s.bounties?.[i] ?? 1), share, progressive: s.bounty.progressive, buyIn };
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
  const v = bountyValue(1, s.bounty);
  const bb = ((v.cash + TOHEAD_FACTOR * v.toHead) * s.playersLeft * s.avgStackBb) / poolBuyIns(s.fieldSize, s.bounty.share);
  return Number.isFinite(bb) ? bb : null;
}
