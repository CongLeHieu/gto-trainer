// Multiway push/fold Nash solver (short stacks, ≤ ~20bb) for a table of N = 2..9 seats.
//
// Game: the action folds to seat k (any seat from the first to act through the SB); k shoves all-in or folds. If k
// shoves, the later seats (in order, through the BB) each call or fold. ONE CALLER AT MOST: the first caller ends the
// action and every later seat folds (standard push/fold simplification). Bias: real overcalls / isolation do not
// exist here, so later seats never "squeeze" a caller out, a caller never has to fear a player behind who wakes up
// with a premium hand (call ranges come out slightly too wide, shoves into several players slightly too wide), and
// multiway all-ins are never evaluated.
//
// Money in the pot: SB 0.5bb, BB 1bb, antes (BB ante: the BB posts the ante amount; classic ante: every player posts it)
// are dead money that goes to the winner. A player who cannot cover blind + ante posts what he has (blind first).
// Confrontation k vs j: effective stack E = min(live stacks) (live = stack − ante); both put E in, the excess of the
// bigger stack is returned (side pot nobody contests), the winner also takes all antes and the folded players' blinds.
//
// Equity: shover class vs caller class from the shipped 169×169 all-in equity matrix, weighted by the exact number of
// non-overlapping combo pairs (card removal between the shover and each responder). Card removal between responders
// (the folded players' cards) is ignored, as is a tie's exact split for ICM (equity = P(win) + P(tie)/2 is used as
// the probability of winning).
//
// Payoffs:
//  - chipEV: the player's final stack in bb;
//  - ICM: Malmuth–Harville $EV (share of the prize pool) of the final stacks (icm.ts), including the rest of the
//    field; a busted player takes the lowest remaining place;
//  - PKO / KO: when the winner busts the loser, the immediate cash part of the loser's bounty is added
//    (bountyValue().cash; the part that goes onto the winner's own head is NOT counted, as in the ICM tab).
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
import { bountyValue, fieldCount, FieldGroup, icm, poolBuyIns, realisticField } from './icm';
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
}

export interface MultiPushFoldResult {
  n: number;
  labels: string[];
  mode: PfMode;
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

/** Final stacks when everyone folds to seat k's shove (k = last seat: the BB's walk). */
export function stealStacks(g: MultiGame, k: number): number[] {
  const { blind, ante } = posts(g);
  const dead = blind.reduce((a, b) => a + b, 0) + ante.reduce((a, b) => a + b, 0);
  return g.stacks.map((s, p) => (p === k ? s - ante[p] - blind[p] + dead : s - ante[p] - blind[p]));
}

/** Final stacks after the all-in of opener k vs caller j, won by `winner` (k or j). */
export function showdownStacks(g: MultiGame, k: number, j: number, winner: number): number[] {
  const { blind, ante, live } = posts(g);
  const e = Math.min(live[k], live[j]);
  let dead = 0;
  for (let p = 0; p < g.stacks.length; p++) dead += ante[p] + (p === k || p === j ? 0 : blind[p]);
  const loser = winner === k ? j : k;
  return g.stacks.map((s, p) => (p === winner ? s - ante[p] + e + dead : p === loser ? s - ante[p] - e : s - ante[p] - blind[p]));
}

/** ICM evaluation cache (by sorted stacks) and whether any evaluation had to merge players (icm.ts 'merged'). */
interface IcmCtx { cache: Map<string, number[]>; approx: boolean }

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
      const r = icm(alive, payouts, g.field);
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
    u[winner] += bountyValue(g.bounty.units[loser], g.bounty).cash * g.bounty.buyIn;
  }
  return u;
}

export interface Payoffs {
  /** steal[k][p]: utility of p when everyone folds to k's shove (k = n − 1: BB walk). */
  steal: Float64Array[];
  /** kw[k][j][p]: k beats j; jw[k][j][p]: j beats k. */
  kw: Float64Array[][];
  jw: Float64Array[][];
  /** Some ICM evaluation merged table players into the field (very large payout tables). */
  icmApprox: boolean;
}

/** Utilities of every outcome (fold-around steals, the BB walk, both results of every shover/caller all-in). */
export function payoffs(g: MultiGame): Payoffs {
  const n = g.stacks.length;
  const ctx: IcmCtx = { cache: new Map(), approx: false };
  const steal = Array.from({ length: n }, (_, k) => utilities(g, stealStacks(g, k), ctx));
  const kw: Float64Array[][] = [];
  const jw: Float64Array[][] = [];
  for (let k = 0; k < n - 1; k++) {
    kw.push([]); jw.push([]);
    for (let j = 0; j < n; j++) {
      if (j <= k) { kw[k].push(new Float64Array(0)); jw[k].push(new Float64Array(0)); continue; }
      kw[k].push(utilities(g, showdownStacks(g, k, j, k), ctx, k, j));
      jw[k].push(utilities(g, showdownStacks(g, k, j, j), ctx, j, k));
    }
  }
  return { steal, kw, jw, icmApprox: ctx.approx };
}

/**
 * Solves the multiway push/fold game. Deterministic (no sampling). Throws an Error with a Vietnamese message on
 * invalid input.
 */
export function solveMultiPushFold(m: EquityMatrix, g: MultiGame, opts: MultiSolveOptions = {}): MultiPushFoldResult {
  const errors = multiGameErrors(g);
  if (errors.length) throw new Error(errors.join('; '));
  const target = opts.target ?? DEFAULT_TARGET;
  const maxIt = opts.maxIterations ?? DEFAULT_MAX_ITERATIONS;
  const n = g.stacks.length;
  const P = payoffs(g);
  let chipValue = 1;
  if (g.mode === 'icm') {
    const base = utilities(g, g.stacks, { cache: new Map(), approx: false });
    chipValue = base.reduce((a, b) => a + b, 0) / g.stacks.reduce((a, b) => a + b, 0);
    if (!(chipValue > 0)) chipValue = 1;
  }
  const eq = Float64Array.from(m.eq);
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
    const r = solveSubgame(k, n, P, V, eq, w, rowW, target * chipValue, maxIt);
    push[k] = Array.from(r.push, round3);
    call[k] = Array.from({ length: n }, (_, j) => (j > k ? Array.from(r.call[j - k - 1], round3) : []));
    explBy[k] = r.expl / chipValue;
    iterations[k] = r.iterations;
    converged &&= r.converged;
    V = r.value;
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
    n, labels: positionLabels(n), mode: g.mode, push, call, reach, exploitabilityBySeat: explBy, exploitability: expl,
    iterations, converged, target, chipValue, icmApprox: P.icmApprox,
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
  k: number, n: number, P: Payoffs, Vnext: Float64Array, eq: Float64Array, w: Float64Array, rowW: Float64Array,
  target: number, maxIt: number,
): SubgameResult {
  const nc = n - 1 - k; // responders k+1..n−1 (index c ↔ seat k+1+c)
  // A[c][h] = P(responder c calls | k holds h), B[c][h] = P(calls and k wins | h); R[c][h] = P(action reaches c | h).
  const A = new Float64Array(nc * N);
  const B = new Float64Array(nc * N);
  const R = new Float64Array(nc * N);
  const evPush = new Float64Array(N);
  const evCall = Array.from({ length: nc }, () => new Float64Array(N));
  const reachW = Array.from({ length: nc }, () => new Float64Array(N)); // Σ_h ω(h) w(h, x): weight of reaching c with x
  const foldV = new Float64Array(nc);
  const foldK = Vnext[k];
  const uSteal = P.steal[k];
  const kw = P.kw[k], jw = P.jw[k];
  const nz = new Int32Array(N);

  /** Value for responder c of folding (later responders may still call k), averaged over k's range reaching c. */
  const foldValue = (c: number, push: Float64Array): number => {
    const j = k + 1 + c;
    let tot = 0, v = 0;
    for (let h = 0; h < N; h++) {
      const om = COMBOS[h] * push[h] * R[c * N + h];
      if (!om) continue;
      let reachP = 1, cont = 0;
      for (let d = c + 1; d < nc; d++) {
        const jj = k + 1 + d;
        const a = A[d * N + h], b = B[d * N + h];
        cont += reachP * (b * kw[jj][j] + (a - b) * jw[jj][j]);
        reachP *= 1 - a;
      }
      cont += reachP * uSteal[j];
      tot += om;
      v += om * cont;
    }
    return tot > 0 ? v / tot : uSteal[j];
  };

  /** EVs of every action at every decision of this sub-game against the strategy profile (push, call). */
  const evaluate = (push: Float64Array, call: Float64Array[]) => {
    for (let c = 0; c < nc; c++) {
      const cl = call[c];
      let cnt = 0;
      for (let x = 0; x < N; x++) if (cl[x] > 0) nz[cnt++] = x;
      for (let h = 0; h < N; h++) {
        let a = 0, b = 0;
        const row = h * N;
        for (let t = 0; t < cnt; t++) {
          const x = nz[t];
          const wc = w[row + x] * cl[x];
          a += wc;
          b += wc * eq[row + x];
        }
        A[c * N + h] = a / rowW[h];
        B[c * N + h] = b / rowW[h];
      }
    }
    for (let h = 0; h < N; h++) {
      let reachP = 1, ev = 0;
      for (let c = 0; c < nc; c++) {
        const j = k + 1 + c;
        const a = A[c * N + h], b = B[c * N + h];
        R[c * N + h] = reachP;
        ev += reachP * (b * kw[j][k] + (a - b) * jw[j][k]);
        reachP *= 1 - a;
      }
      evPush[h] = ev + reachP * uSteal[k];
    }
    for (let c = 0; c < nc; c++) {
      const j = k + 1 + c;
      const ec = evCall[c], rw = reachW[c];
      let cnt = 0;
      for (let h = 0; h < N; h++) if (push[h] * R[c * N + h] > 0) nz[cnt++] = h;
      foldV[c] = cnt ? foldValue(c, push) : uSteal[j];
      const uk = kw[j][j], uj = jw[j][j]; // j's utility when k wins / when j wins
      for (let x = 0; x < N; x++) {
        let t = 0, q = 0;
        for (let s = 0; s < cnt; s++) {
          const h = nz[s];
          const om = push[h] * R[c * N + h] * w[h * N + x];
          t += om;
          q += om * eq[h * N + x];
        }
        rw[x] = t;
        ec[x] = t > 0 ? uj + (uk - uj) * (q / t) : foldV[c]; // q / t = k's equity vs x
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
      const f = foldV[c], cl = call[c];
      for (let x = 0; x < N; x++) {
        const e = evCall[c][x];
        gain += (reachW[c][x] / PAIRS) * (Math.max(e, f) - (cl[x] * e + (1 - cl[x]) * f));
      }
    }
    return gain;
  };

  // CFR+ (regret matching+, linear averaging), simultaneous updates. Two actions per decision: regrets of "shove" /
  // "call" (q) and of "fold" (r), the current strategy is q+ / (q+ + r+).
  const cur = new Float64Array(N);
  const curCall = Array.from({ length: nc }, () => new Float64Array(N));
  const avg = new Float64Array(N);
  const avgCall = Array.from({ length: nc }, () => new Float64Array(N));
  const rq = new Float64Array(N), rf = new Float64Array(N);
  const cq = Array.from({ length: nc }, () => new Float64Array(N));
  const cf = Array.from({ length: nc }, () => new Float64Array(N));
  const strat = (q: number, f: number) => (q + f > 0 ? q / (q + f) : 0.5);
  cur.fill(0.5);
  for (const c of curCall) c.fill(0.5);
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
      const f = foldV[c], cl = curCall[c], q = cq[c], r = cf[c], ec = evCall[c], rw = reachW[c];
      for (let x = 0; x < N; x++) {
        const e = ec[x], s = cl[x], wt = rw[x];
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
    for (let c = 0; c < nc; c++) for (let x = 0; x < N; x++) curCall[c][x] = strat(cq[c][x], cf[c][x]);
    if (t % CHECK_EVERY === 0 || t === maxIt) {
      expl = exploitability(avg, avgCall);
      if (expl <= target) break;
    }
  }
  const iterations = Math.min(t, maxIt);
  const push = avg, call = avgCall;
  evaluate(push, call); // A, B, R of the final strategies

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
      const a = A[c * N + h], b = B[c * N + h];
      const pk = reachP * b, pj = reachP * (a - b);
      for (let p = 0; p < n; p++) value[p] += f * ps * (pk * kw[j][p] + pj * jw[j][p]);
      reachP *= 1 - a;
    }
    for (let p = 0; p < n; p++) value[p] += f * ps * reachP * uSteal[p];
  }
  return { push, call, expl, iterations, converged: expl <= target, value };
}

// ---------------------------------------------------------------------------------------------
// From the tournament settings
// ---------------------------------------------------------------------------------------------

/** Max ICM DP states per payoff evaluation in the solver (every table seat stays exact; see `solverField`). */
export const SOLVER_STATE_BUDGET = 1 << 19;

/** DP states of the exact ICM engine for t table players and these field groups: 2^t × #(placed counts per group, Σ < k). */
export function icmStates(t: number, groups: FieldGroup[], paid: number): number {
  const total = t + groups.reduce((a, g) => a + g.count, 0);
  const k = Math.min(paid, total);
  const c = [...groups.map((g) => g.count), 0, 0, 0].slice(0, 3);
  let tuples = 0;
  for (let a = 0; a <= Math.min(c[0], k - 1); a++) {
    for (let b = 0; b <= Math.min(c[1], k - 1 - a); b++) tuples += Math.min(c[2], k - 1 - a - b) + 1;
  }
  return 2 ** t * tuples;
}

/**
 * The field model used by the solver's ICM payoffs: starting from `groups`, the two groups with the biggest stacks
 * are merged (chips preserved) until the exact ICM DP with every table seat explicit fits SOLVER_STATE_BUDGET. Keeps
 * the payoffs of all outcomes on one exact model (no per-evaluation merging, which would add noise to EV differences).
 */
export function solverField(groups: FieldGroup[], t: number, paid: number): FieldGroup[] {
  let gs = groups.filter((g) => g.count > 0).map((g) => ({ count: g.count, stack: g.stack }));
  while (gs.length > 1 && icmStates(t, gs, paid) > SOLVER_STATE_BUDGET) {
    gs.sort((a, b) => a.stack - b.stack);
    const [x, y] = gs.splice(gs.length - 2, 2);
    gs.push({ count: x.count + y.count, stack: (x.count * x.stack + y.count * y.stack) / (x.count + y.count) });
  }
  return gs.sort((a, b) => a.stack - b.stack);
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
  /** ICM: players not at the table and how many field groups the solver uses. */
  others: number;
  fieldGroups: number;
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
  if (c.mode === 'icm') {
    if (!Number.isInteger(s.playersLeft) || s.playersLeft < n) errors.push(`Số người còn lại (${s.playersLeft}) phải ≥ số người ở bàn (${n})`);
    else {
      others = s.playersLeft - n;
      const field = others > 0 ? solverField(realisticField(others, s.avgStackBb), n, s.payouts.length) : [];
      game.payouts = s.payouts;
      game.field = field;
      groups = field.length;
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
  return { game, seats: order.map((i) => i + 1), others, fieldGroups: groups, errors };
}
