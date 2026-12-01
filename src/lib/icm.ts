// ICM (Independent Chip Model), Malmuth–Harville: a player's chance to finish 1st is stack / total chips; given the
// players already placed, the chance to take the next place is stack / chips still in play among the rest.
// Equity = Σ_place P(place) × payout(place), as a fraction of the prize pool (payouts are pool shares).
//
// Engines (none of them enumerates finishing orders / permutations):
//  - Exact subset DP over "which table players are already placed" (O(n·2^n) time, O(2^n) memory), with an extra
//    counter for an aggregated "rest of the field" of `others.count` players who all hold `others.stack` chips
//    (exact for that model: O(t·2^t·min(m+1, k)) where t = table players, m = others, k = paid places).
//  - When that state count exceeds the budget (fields of many thousands with thousands of paid places), each
//    player's equity is computed with only that player (or the pair, for bubble factors) kept explicit and the
//    other table players MERGED into the field at the average stack. This is an approximation (good when the field
//    is much larger than the table, which is the only case that exceeds the budget); `method: 'merged'` says so and
//    the UI labels it.
//  - Plain stack lists longer than EXACT_MAX_PLAYERS: Monte Carlo finishing-order sampling (exponential race:
//    key_i = Exp(rate = stack_i), finishing order = ascending keys, which is exactly the Malmuth–Harville order),
//    seeded PRNG, standard error returned.
//
// Model limits (shown in the UI): no future-game simulation (FGS), no skill edge, no blinds/position; the rest of the
// field is modelled as players with the average stack.
import { rng } from './cards';

/** Plain stack lists up to this size are solved exactly (2^18 states); longer ones use Monte Carlo. */
export const EXACT_MAX_PLAYERS = 18;
/** Max DP states (table subsets × field counter) for one exact evaluation before the merged-field approximation is used. */
export const DEFAULT_STATE_BUDGET = 1 << 22;
/** Largest aggregated field (memory: one payout table of t + m places per evaluation). */
export const MAX_OTHERS = 1_000_000;
/** Default Monte Carlo sample count is chosen so that one run costs about this many key draws. */
const MC_WORK = 4_000_000;

export interface FieldGroup {
  /** Players not at the table (playersLeft − table players). */
  count: number;
  /** Chips of each of them (same unit as the table stacks), e.g. the average stack. */
  stack: number;
}

export type IcmMethod = 'exact' | 'merged' | 'montecarlo';

export interface IcmResult {
  /** Per table player: share of the prize pool (sums with the field to Σ payouts[0..n)). */
  equity: number[];
  /** Per field player (0 when there is no field). */
  othersEach: number;
  method: IcmMethod;
  /** Monte Carlo: largest per-player standard error (pool fraction). 0 for the DP engines. */
  stdErr: number;
  samples?: number;
}

export interface IcmOptions {
  /** Max DP states per evaluation (default DEFAULT_STATE_BUDGET). */
  stateBudget?: number;
  /** Force an engine for plain stack lists (default: exact up to EXACT_MAX_PLAYERS, else Monte Carlo). */
  method?: 'exact' | 'montecarlo';
  samples?: number;
  seed?: number;
}

const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

/** Vietnamese validation messages for ICM inputs; empty = valid. */
export function icmInputErrors(stacks: number[], payouts: number[], others?: FieldGroup): string[] {
  const err: string[] = [];
  if (!Array.isArray(stacks) || stacks.length < 1) err.push('Cần ít nhất 1 stack');
  else if (!stacks.every((s) => finite(s) && s > 0)) err.push('Mỗi stack phải là số lớn hơn 0');
  if (!Array.isArray(payouts) || payouts.length < 1) err.push('Cần bảng trả thưởng');
  else if (!payouts.every((p) => finite(p) && p >= 0)) err.push('Mỗi mức thưởng phải là số ≥ 0');
  else {
    if (!payouts.every((p, i) => i === 0 || p <= payouts[i - 1] + 1e-12)) err.push('Bảng trả thưởng phải giảm dần (hạng 1 nhiều nhất)');
    if (payouts.reduce((a, b) => a + b, 0) > 1 + 1e-6) err.push('Tổng bảng trả thưởng không được vượt quá 100%');
  }
  if (others) {
    if (!Number.isInteger(others.count) || others.count < 0) err.push('Số người ngoài bàn phải là số nguyên ≥ 0');
    else if (others.count > MAX_OTHERS) err.push(`Số người ngoài bàn tối đa ${MAX_OTHERS.toLocaleString('vi-VN')}`);
    else if (others.count > 0 && !(finite(others.stack) && others.stack > 0)) err.push('Stack trung bình ngoài bàn phải lớn hơn 0');
  }
  if (Array.isArray(stacks) && stacks.length + (others && Number.isInteger(others.count) ? Math.max(0, others.count) : 0) < 2) {
    err.push('Cần ít nhất 2 người chơi');
  }
  return err;
}

function check(stacks: number[], payouts: number[], others?: FieldGroup) {
  const e = icmInputErrors(stacks, payouts, others);
  if (e.length) throw new Error(e.join('; '));
}

/** payouts.slice(0, n) padded with zeros to length n. */
function payTable(payouts: number[], n: number): Float64Array {
  const p = new Float64Array(n);
  for (let i = 0; i < Math.min(n, payouts.length); i++) p[i] = payouts[i];
  return p;
}

/** Number of paid places in a padded table (index of the last non-zero + 1). */
function paidCount(pay: Float64Array): number {
  let k = pay.length;
  while (k > 0 && pay[k - 1] === 0) k--;
  return k;
}

/** DP states needed for an exact evaluation: 2^t × min(m + 1, k). */
export function icmStates(tablePlayers: number, others: number, paid: number): number {
  return 2 ** tablePlayers * Math.max(1, Math.min(others + 1, paid));
}

/**
 * Exact Malmuth–Harville by DP. `stacks` may contain zeros (busted players: they take the lowest remaining places,
 * split equally when several are left). `pay` has length t + m. Field players all hold `so` chips.
 * Rows are indexed by the number j of field players already placed; within a row, masks are visited in increasing
 * order so mask | bit (> mask) is always processed after mask. Only two rows of 2^t probabilities are kept.
 */
function dpEquity(stacks: number[], pay: Float64Array, m: number, so: number): { eq: number[]; othersTotal: number } {
  const t = stacks.length;
  const size = 1 << t;
  const full = size - 1;
  const chips = new Float64Array(size);
  const pc = new Uint8Array(size);
  for (let mask = 1; mask < size; mask++) {
    const low = 31 - Math.clz32(mask & -mask);
    chips[mask] = chips[mask & (mask - 1)] + stacks[low];
    pc[mask] = pc[mask & (mask - 1)] + 1;
  }
  const n = t + m;
  const k = paidCount(pay);
  const rows = Math.max(1, Math.min(m + 1, k));
  const tail = new Float64Array(n + 1); // tail[d] = Σ pay[d..n)
  for (let d = n - 1; d >= 0; d--) tail[d] = tail[d + 1] + pay[d];
  let cur = new Float64Array(size);
  let next = new Float64Array(size);
  cur[0] = 1;
  const eq = new Float64Array(t);
  let othersTotal = 0;
  for (let j = 0; j < rows; j++) {
    next.fill(0);
    const fieldChips = (m - j) * so;
    for (let mask = 0; mask < size; mask++) {
      const p = cur[mask];
      if (p === 0) continue;
      const d = pc[mask] + j; // 0-based place being decided now
      if (d >= k) continue; // nothing left to pay
      const total = chips[full ^ mask] + fieldChips;
      if (total <= 0) {
        // Only busted (0-chip) table players remain: they split the remaining places.
        const share = (p * tail[d]) / (t - pc[mask]);
        for (let i = 0; i < t; i++) if (!(mask & (1 << i))) eq[i] += share;
        continue;
      }
      const inv = p / total;
      const pd = pay[d];
      for (let i = 0; i < t; i++) {
        const bit = 1 << i;
        if (mask & bit || stacks[i] === 0) continue;
        const q = stacks[i] * inv;
        eq[i] += q * pd;
        cur[mask | bit] += q;
      }
      if (fieldChips > 0) {
        const q = fieldChips * inv;
        othersTotal += q * pd;
        next[mask] += q;
      }
    }
    [cur, next] = [next, cur];
  }
  return { eq: Array.from(eq), othersTotal };
}

/** Engine for a table + field evaluation: exact DP if it fits the state budget, else the merged-field approximation. */
function fieldMode(t: number, m: number, pay: Float64Array, opts: IcmOptions): 'exact' | 'merged' {
  if (t > EXACT_MAX_PLAYERS) throw new Error(`Tối đa ${EXACT_MAX_PLAYERS} người ở bàn khi có người ngoài bàn`);
  return icmStates(t, m, paidCount(pay)) <= (opts.stateBudget ?? DEFAULT_STATE_BUDGET) ? 'exact' : 'merged';
}

/**
 * Merged-field approximation: equities of the `keep` table players only; every other table player is merged into the
 * field, which then holds (m + t − |keep|) players at the average of their stacks (total chips preserved).
 * DP cost 2^|keep| × min(field + 1, k). Only used when m ≫ t (huge fields), where the exact stacks of the few
 * merged table players barely matter.
 */
function keepEquity(stacks: number[], pay: Float64Array, m: number, so: number, keep: number[]): number[] {
  let restChips = m * so;
  let restCount = m;
  stacks.forEach((s, i) => {
    if (!keep.includes(i)) { restChips += s; restCount++; }
  });
  return dpEquity(keep.map((i) => stacks[i]), pay, restCount, restCount ? restChips / restCount : 0).eq;
}

const fieldSize = (others?: FieldGroup) => (others && others.count > 0 ? others.count : 0);

/** Table + field evaluation without validation (stacks may contain zeros). */
function evaluate(stacks: number[], payouts: number[], others: FieldGroup | undefined, opts: IcmOptions): IcmResult {
  const t = stacks.length;
  const m = fieldSize(others);
  const pay = payTable(payouts, t + m);
  if (m === 0) {
    if (opts.method !== 'montecarlo' && (t <= EXACT_MAX_PLAYERS || opts.method === 'exact')) {
      return { equity: dpEquity(stacks, pay, 0, 0).eq, othersEach: 0, method: 'exact', stdErr: 0 };
    }
    return monteCarlo(stacks, pay, opts.samples, opts.seed);
  }
  const so = others!.stack;
  if (fieldMode(t, m, pay, opts) === 'exact') {
    const r = dpEquity(stacks, pay, m, so);
    return { equity: r.eq, othersEach: r.othersTotal / m, method: 'exact', stdErr: 0 };
  }
  const equity = stacks.map((_, i) => keepEquity(stacks, pay, m, so, [i])[0]);
  const rest = pay.reduce((a, b) => a + b, 0) - equity.reduce((a, b) => a + b, 0);
  return { equity, othersEach: rest / m, method: 'merged', stdErr: 0 };
}

/** Monte Carlo Malmuth–Harville by exponential race (seeded). Only the paid places are ranked. */
function monteCarlo(stacks: number[], pay: Float64Array, samples?: number, seed = 1): IcmResult {
  const n = stacks.length;
  const k = paidCount(pay);
  const S = Math.max(200, Math.floor(samples ?? MC_WORK / Math.max(1, n * Math.log2(n + 1))));
  const rand = rng(seed);
  const keys = new Float64Array(n);
  const sorted = new Float64Array(n);
  const sum = new Float64Array(n);
  const sumSq = new Float64Array(n);
  const idx: number[] = [];
  for (let s = 0; s < S; s++) {
    for (let i = 0; i < n; i++) keys[i] = stacks[i] > 0 ? -Math.log(1 - rand()) / stacks[i] : Infinity;
    sorted.set(keys);
    sorted.sort();
    const thr = sorted[Math.min(k, n) - 1];
    idx.length = 0;
    for (let i = 0; i < n; i++) if (keys[i] <= thr) idx.push(i);
    idx.sort((a, b) => keys[a] - keys[b]);
    for (let r = 0; r < idx.length && r < k; r++) {
      const v = pay[r];
      sum[idx[r]] += v;
      sumSq[idx[r]] += v * v;
    }
  }
  let stdErr = 0;
  const equity = Array.from(sum, (x, i) => {
    const mean = x / S;
    const variance = Math.max(0, sumSq[i] / S - mean * mean);
    stdErr = Math.max(stdErr, Math.sqrt(variance / S));
    return mean;
  });
  return { equity, othersEach: 0, method: 'montecarlo', stdErr, samples: S };
}

/**
 * Malmuth–Harville ICM with engine details (exact / merged field / Monte Carlo). Validates inputs (throws an Error
 * with a Vietnamese message). `others` = the rest of the field aggregated by average stack.
 */
export function icm(stacks: number[], payouts: number[], others?: FieldGroup, opts: IcmOptions = {}): IcmResult {
  check(stacks, payouts, others);
  return evaluate(stacks, payouts, others, opts);
}

/** ICM equity per player as a fraction of the prize pool (exact for n ≤ EXACT_MAX_PLAYERS). */
export function icmEquity(stacks: number[], payouts: number[], opts: IcmOptions = {}): number[] {
  return icm(stacks, payouts, undefined, opts).equity;
}

/** Stacks after i wins / loses an all-in against j for the effective stack (the smaller of the two). */
function allInOutcomes(stacks: number[], i: number, j: number): [number[], number[]] {
  const x = Math.min(stacks[i], stacks[j]);
  const win = stacks.slice();
  win[i] += x;
  win[j] -= x;
  const lose = stacks.slice();
  lose[i] -= x;
  lose[j] += x;
  return [win, lose];
}

type Pair = [number, number];

/**
 * Equities [eq_i, eq_j] of players i and j before the all-in, when i wins it and when j wins it.
 * `base` = an already computed full evaluation of `stacks` (reused across pairs by the matrix).
 * Monte Carlo evaluations share the seed, so the three states use common random numbers.
 */
function pairStates(stacks: number[], payouts: number[], others: FieldGroup | undefined, opts: IcmOptions, i: number, j: number, base?: IcmResult): { states: [Pair, Pair, Pair]; method: IcmMethod } {
  const [iWins, jWins] = allInOutcomes(stacks, i, j);
  const m = fieldSize(others);
  if (m > 0) {
    const pay = payTable(payouts, stacks.length + m);
    if (fieldMode(stacks.length, m, pay, opts) === 'merged') {
      const f = (s: number[]) => keepEquity(s, pay, m, others!.stack, [i, j]) as Pair;
      return { states: [f(stacks), f(iWins), f(jWins)], method: 'merged' };
    }
  }
  const pick = (r: IcmResult): Pair => [r.equity[i], r.equity[j]];
  const b = base ?? evaluate(stacks, payouts, others, opts);
  const w = evaluate(iWins, payouts, others, opts);
  return { states: [pick(b), pick(w), pick(evaluate(jWins, payouts, others, opts))], method: w.method };
}

function bfFrom(base: number, win: number, lose: number): number {
  const gain = win - base;
  const loss = base - lose;
  const eps = 1e-15;
  if (gain <= eps) return loss <= eps ? NaN : Infinity;
  return loss / gain;
}

/**
 * Bubble factor of player i against player j: ICM equity lost when i loses an all-in for the effective stack
 * (min of the two) divided by the equity gained when i wins it. 1 = chipEV; > 1 = losing hurts more than winning helps.
 * Infinity when winning gains nothing; NaN when nothing changes either way.
 */
export function bubbleFactor(stacks: number[], payouts: number[], i: number, j: number, others?: FieldGroup, opts: IcmOptions = {}): number {
  check(stacks, payouts, others);
  if (!(Number.isInteger(i) && Number.isInteger(j) && i >= 0 && j >= 0 && i < stacks.length && j < stacks.length && i !== j)) {
    throw new Error('Cần 2 ghế khác nhau');
  }
  const [b, w, l] = pairStates(stacks, payouts, others, opts, i, j).states;
  return bfFrom(b[0], w[0], l[0]);
}

/**
 * Risk premium: extra equity (fraction, 0.05 = 5 percentage points) i needs over chipEV to break even in an all-in
 * against j with no dead money: BF / (1 + BF) − 0.5.
 */
export function riskPremium(stacks: number[], payouts: number[], i: number, j: number, others?: FieldGroup, opts: IcmOptions = {}): number {
  return riskPremiumFromBf(bubbleFactor(stacks, payouts, i, j, others, opts));
}

export const riskPremiumFromBf = (bf: number): number => (bf === Infinity ? 0.5 : bf / (1 + bf) - 0.5);

export interface BubbleMatrix {
  /** bf[i][j] = bubble factor of i vs j (NaN on the diagonal). */
  bf: number[][];
  method: IcmMethod;
}

/** Bubble factors between every pair of table players (2 evaluations per unordered pair + 1 base evaluation). */
export function bubbleFactorMatrix(stacks: number[], payouts: number[], others?: FieldGroup, opts: IcmOptions = {}): BubbleMatrix {
  check(stacks, payouts, others);
  const t = stacks.length;
  const m = fieldSize(others);
  const merged = m > 0 && fieldMode(t, m, payTable(payouts, t + m), opts) === 'merged';
  const base = merged ? undefined : evaluate(stacks, payouts, others, opts);
  let method: IcmMethod = merged ? 'merged' : base!.method;
  const bf = stacks.map(() => new Array<number>(t).fill(NaN));
  for (let i = 0; i < t; i++) {
    for (let j = i + 1; j < t; j++) {
      const r = pairStates(stacks, payouts, others, opts, i, j, base);
      const [b, iWins, jWins] = r.states;
      if (r.method !== 'exact') method = r.method;
      bf[i][j] = bfFrom(b[0], iWins[0], jWins[0]);
      bf[j][i] = bfFrom(b[1], jWins[1], iWins[1]);
    }
  }
  return { bf, method };
}

// ---------------------------------------------------------------------------------------------
// Report for the ICM tab (computed in the Web Worker)
// ---------------------------------------------------------------------------------------------

export interface IcmRequest {
  stacks: number[];
  payouts: number[];
  others?: FieldGroup;
  /** Bubble-factor matrix state budget (smaller than the equity budget: it runs ~t² evaluations). */
  matrixBudget?: number;
}

export interface IcmReport extends IcmResult {
  /** Share of all chips in play per table player, and per field player. */
  chipShare: number[];
  othersChipShare: number;
  matrix: BubbleMatrix;
}

/** Default state budget for the bubble-factor matrix (≈ t² evaluations). */
export const MATRIX_STATE_BUDGET = 1 << 18;

export function icmReport(req: IcmRequest): IcmReport {
  const { stacks, payouts, others } = req;
  const res = icm(stacks, payouts, others);
  const matrix = bubbleFactorMatrix(stacks, payouts, others, { stateBudget: req.matrixBudget ?? MATRIX_STATE_BUDGET });
  const fieldChips = others && others.count > 0 ? others.count * others.stack : 0;
  const total = stacks.reduce((a, b) => a + b, 0) + fieldChips;
  return {
    ...res,
    chipShare: stacks.map((s) => s / total),
    othersChipShare: fieldChips ? others!.stack / total : 0,
    matrix,
  };
}

// ---------------------------------------------------------------------------------------------
// Money units
// ---------------------------------------------------------------------------------------------

/**
 * Prize pool in buy-ins that the payout shares refer to: entries × (1 − bounty share) for PKO / KO (payouts are shares
 * of the non-bounty pool), else entries. Rake is ignored (buy-in = prize-pool contribution).
 */
export const poolBuyIns = (entries: number, bountyShare = 0): number => entries * (1 - bountyShare);

/**
 * PKO / KO: value of the bounty on a player's head in buy-ins = bounty units (1 = starting bounty) × bounty share of
 * the buy-in. Shown separately, NOT added to the ICM $EV (collecting it depends on future play: you win it only by
 * busting that player, your own head only by winning the tournament).
 */
export const bountyBuyIns = (units: number, bountyShare: number): number => units * bountyShare;
