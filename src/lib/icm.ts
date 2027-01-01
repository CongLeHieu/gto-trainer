// ICM (Independent Chip Model), Malmuth–Harville: a player's chance to finish 1st is stack / total chips; given the
// players already placed, the chance to take the next place is stack / chips still in play among the rest.
// Equity = Σ_place P(place) × payout(place), as a fraction of the prize pool (payouts are pool shares).
//
// Engines (neither enumerates finishing orders):
//  - Exact (icmField.ts): one-dimensional integral over the "exponential race" form of Malmuth–Harville, with the rest
//    of the field described by up to MAX_FIELD_GROUPS groups (count + stack each; all players of a group hold the same
//    stack). Any field size and payout table (B-18); error ≈ 1e-13 of the prize pool.
//  - Plain stack lists longer than EXACT_MAX_PLAYERS: Monte Carlo finishing-order sampling (exponential race:
//    key_i = Exp(rate = stack_i), finishing order = ascending keys, which is exactly the Malmuth–Harville order),
//    seeded PRNG, only the paid places are selected (O(n) per sample), standard error returned.
//
// Stacks are rescaled by powers of two before solving (exact; ICM is scale invariant), so huge or tiny chip counts
// never overflow / underflow the totals.
//
// Model limits (shown in the UI): no skill edge, no blinds / position; players of a field group all hold the
// group's stack. Future hands (FGS) are a layer on top: pushfoldMulti.ts.
import { rng } from './cards';
import { FieldGrid, fieldGrid, RaceGroup, raceEquity, raceGroupEquity } from './icmField';
import { fmtInt } from './format';
import { isInt, isNum } from './num';

/** Plain stack lists up to this size are solved exactly; longer ones use Monte Carlo. Also the table limit whenever
 *  there is a field or bubble factors are computed. */
export const EXACT_MAX_PLAYERS = 18;
/** Longest plain list solved exactly on request (`method: 'exact'`). */
export const EXACT_HARD_LIMIT = 26;
/** Largest field (players not at the table, all groups together). */
export const MAX_OTHERS = 1_000_000;
/** Max number of field stack groups. */
export const MAX_FIELD_GROUPS = 3;
/** Max Monte Carlo samples accepted in `opts.samples`. */
const MAX_SAMPLES = 10_000_000;
/** Default Monte Carlo sample count: about MC_KEYS key draws per run, clamped to [MC_MIN, MC_MAX] samples. */
const MC_KEYS = 1_000_000;
const MC_MIN = 1000;
const MC_MAX = 100_000;

export interface FieldGroup {
  /** Players in this group (not at the table). */
  count: number;
  /** Chips of each of them (same unit as the table stacks). */
  stack: number;
}

/** The rest of the field: one group (everyone at the average stack) or up to MAX_FIELD_GROUPS groups. */
export type Field = FieldGroup | FieldGroup[];

export type IcmMethod = 'exact' | 'montecarlo';

export interface IcmResult {
  /** Per table player: share of the prize pool (sums with the field to Σ payouts[0..n)). */
  equity: number[];
  /** Per player of each field group (same order as the given groups; 0 for empty groups). */
  groupEach: number[];
  method: IcmMethod;
  /** Monte Carlo: largest per-player standard error (pool fraction). 0 for the exact engine. */
  stdErr: number;
  samples?: number;
}

export interface IcmOptions {
  /** Force an engine for plain stack lists (default: exact up to EXACT_MAX_PLAYERS, else Monte Carlo). */
  method?: 'exact' | 'montecarlo';
  samples?: number;
  seed?: number;
}

/** Field as given: a list of groups (a single group is wrapped), empty ones included. */
const groupList = (others?: Field): FieldGroup[] => (others == null ? [] : Array.isArray(others) ? others : [others]);

/** Non-empty field groups (count > 0), in the given order. */
export const fieldGroups = (others?: Field): FieldGroup[] => groupList(others).filter((g) => g && g.count > 0);

/** Total players in the field (invalid counts ignored). */
export const fieldCount = (others?: Field): number => fieldGroups(others).reduce((a, g) => a + (isInt(g.count) ? g.count : 0), 0);

/**
 * "Phân bố thực tế": a default uneven field derived from the field size and its average stack. Shape: a log-normal
 * stack distribution with coefficient of variation 0.8 (typical mid-MTT spread), cut at its 30% / 75% quantiles into
 * short / medium / big groups (30% / 45% / 25% of the players) holding their conditional means ≈ 0.37× / 0.84× /
 * 2.05× the average. Counts are rounded; stacks are rescaled so the field total stays count × avg exactly.
 */
export const REALISTIC_FIELD_SHAPE = [
  { label: 'ngắn', share: 0.3, factor: 0.366 },
  { label: 'vừa', share: 0.45, factor: 0.842 },
  { label: 'lớn', share: 0.25, factor: 2.046 },
] as const;

export interface LabelledGroup extends FieldGroup {
  /** REALISTIC_FIELD_SHAPE label (ngắn / vừa / lớn). */
  label: string;
}

/** Every REALISTIC_FIELD_SHAPE group, empty ones included (tiny fields; an invalid count gives empty groups). */
export function realisticGroups(count: number, avg: number): LabelledGroup[] {
  const n = isInt(count) && count > 0 ? count : 0;
  const [short, , big] = REALISTIC_FIELD_SHAPE.map((g) => Math.round(n * g.share));
  const counts = [short, n - short - big, big];
  const raw = counts.reduce((a, c, i) => a + c * REALISTIC_FIELD_SHAPE[i].factor, 0);
  const scale = raw > 0 ? n / raw : 1;
  return REALISTIC_FIELD_SHAPE.map((g, i) => ({ label: g.label, count: counts[i], stack: avg * g.factor * scale }));
}

/** The realistic field without its empty groups. */
export const realisticField = (count: number, avg: number): LabelledGroup[] => realisticGroups(count, avg).filter((g) => g.count > 0);

/** Vietnamese validation messages for ICM inputs; empty = valid. */
export function icmInputErrors(stacks: number[], payouts: number[], others?: Field): string[] {
  const err: string[] = [];
  if (!Array.isArray(stacks) || stacks.length < 1) err.push('Cần ít nhất 1 stack');
  else if (!stacks.every((s) => isNum(s) && s > 0)) err.push('Mỗi stack phải là số lớn hơn 0');
  if (!Array.isArray(payouts) || payouts.length < 1) err.push('Cần bảng trả thưởng');
  else if (!payouts.every((p) => isNum(p) && p >= 0)) err.push('Mỗi mức thưởng phải là số ≥ 0');
  else {
    if (!payouts.every((p, i) => i === 0 || p <= payouts[i - 1] + 1e-12)) err.push('Bảng trả thưởng phải giảm dần (hạng 1 nhiều nhất)');
    if (payouts.reduce((a, b) => a + b, 0) > 1 + 1e-6) err.push('Tổng bảng trả thưởng không được vượt quá 100%');
  }
  const groups = groupList(others);
  if (groups.length > MAX_FIELD_GROUPS) err.push(`Tối đa ${MAX_FIELD_GROUPS} nhóm stack ngoài bàn`);
  else if (!groups.every((g) => g && isInt(g.count) && g.count >= 0)) err.push('Số người ngoài bàn phải là số nguyên ≥ 0');
  else if (fieldCount(others) > MAX_OTHERS) err.push(`Số người ngoài bàn tối đa ${fmtInt(MAX_OTHERS)}`);
  else if (!groups.every((g) => g.count === 0 || (isNum(g.stack) && g.stack > 0))) {
    err.push(groups.length > 1 ? 'Stack mỗi nhóm ngoài bàn phải lớn hơn 0' : 'Stack trung bình ngoài bàn phải lớn hơn 0');
  }
  if (Array.isArray(stacks) && stacks.length + fieldCount(others) < 2) err.push('Cần ít nhất 2 người chơi');
  return err;
}

// ---------------------------------------------------------------------------------------------
// Problem setup (shared by every evaluation of one call / report)
// ---------------------------------------------------------------------------------------------

interface Problem {
  /** Payouts of the paid places among the players in play (trailing zeros dropped). */
  pay: Float64Array;
  /** Scaled field groups (input order, empty ones kept with n = 0). */
  groups: RaceGroup[];
  /** Field players and field chips (scaled). */
  m: number;
  fieldChips: number;
  /** Evaluations by sorted stacks (one entry serves every seating of the same stacks). */
  memo: Map<string, Float64Array>;
}

/** Exact power of two that brings the largest value into (0.5, 1]. */
function scaleFor(values: number[]): number {
  let max = 0;
  for (const v of values) if (v > max) max = v;
  if (!(max > 0) || !Number.isFinite(max)) return 1;
  return 2 ** -Math.max(-1000, Math.min(1000, Math.ceil(Math.log2(max))));
}

/** Paid places (trailing zeros dropped) of one payout list by the number of places in play; non-empty = the list is valid. */
type PaidPlaces = Map<number, Float64Array>;

/** For icmFinalEquity, called thousands of times per solve with the game's payouts, which nobody changes. */
const paidPlaces = new WeakMap<readonly number[], PaidPlaces>();

/**
 * Validates (throws an Error with Vietnamese messages), applies the table-size rule — at most EXACT_MAX_PLAYERS table
 * players with a field or for bubble factors (`pairwise`) — and sets the problem up. Returns the scaled table stacks
 * (all chips in play together ≈ 1).
 */
function prepare(stacks: number[], payouts: number[], others: Field | undefined, opts: IcmOptions, pairwise: boolean, paid?: PaidPlaces): [number[], Problem] {
  // Payouts already checked with this cache are not read again (a 100k field pays > 10,000 places).
  const e = icmInputErrors(stacks, paid?.size ? [1] : payouts, others);
  if (opts.samples !== undefined && !(isInt(opts.samples) && opts.samples >= 1 && opts.samples <= MAX_SAMPLES)) {
    e.push(`Số mẫu Monte Carlo phải là số nguyên từ 1 đến ${fmtInt(MAX_SAMPLES)}`);
  }
  if (e.length) throw new Error(e.join('; '));
  const m = fieldCount(others);
  if (stacks.length > EXACT_MAX_PLAYERS && (pairwise || m > 0)) {
    throw new Error(pairwise ? `Bubble factor: tối đa ${EXACT_MAX_PLAYERS} người ở bàn` : `Tối đa ${EXACT_MAX_PLAYERS} người ở bàn khi có người ngoài bàn`);
  }
  const raw = groupList(others).map((g) => (g.count > 0 ? { n: g.count, s: g.stack } : { n: 0, s: 0 }));
  // Twice: by the largest stack (no overflow), then by the total.
  const s1 = scaleFor([...stacks, ...raw.map((g) => g.s)]);
  const total = stacks.reduce((a, x) => a + x * s1, 0) + raw.reduce((a, g) => a + g.n * (g.s * s1), 0);
  const s2 = scaleFor([total]);
  const groups = raw.map((g) => ({ n: g.n, s: g.s * s1 * s2 }));
  const places = Math.min(stacks.length + m, payouts.length);
  let pay = paid?.get(places);
  if (!pay) {
    let k = places;
    while (k > 0 && !(payouts[k - 1] > 0)) k--;
    pay = Float64Array.from(payouts.slice(0, k));
    paid?.set(places, pay);
  }
  const P: Problem = {
    pay, groups, m, fieldChips: groups.reduce((a, g) => a + g.n * g.s, 0), memo: new Map(),
  };
  return [stacks.map((s) => s * s1 * s2), P];
}

// ---------------------------------------------------------------------------------------------
// Evaluations
// ---------------------------------------------------------------------------------------------

/**
 * The last field grids of this thread: every evaluation of a push/fold solve (and of a report) has the same field and
 * payouts, and the grid is most of the cost.
 */
const grids: FieldGrid[] = [];
const GRIDS_KEPT = 4;

const sameGrid = (g: FieldGrid, groups: RaceGroup[], pay: Float64Array, cols: number): boolean =>
  g.cols === cols && g.pay.length === pay.length && g.groups.length === groups.length
  && g.groups.every((x, i) => x.n === groups[i].n && x.s === groups[i].s) && (g.pay === pay || g.pay.every((x, i) => x === pay[i]));

/** The quadrature grid of the problem's field for tables of up to 9 (or EXACT_MAX_PLAYERS, or `seats`) players. */
function gridOf(P: Problem, seats: number): FieldGrid {
  const groups = P.groups.filter((g) => g.n > 0);
  const cols = seats <= 9 ? 9 : Math.max(EXACT_MAX_PLAYERS, seats);
  const at = grids.findIndex((g) => sameGrid(g, groups, P.pay, cols));
  const g = at >= 0 ? grids.splice(at, 1)[0] : fieldGrid(groups, P.pay, cols, 1);
  grids.unshift(g);
  grids.length = Math.min(grids.length, GRIDS_KEPT);
  return g;
}

/**
 * Every table player's equity on scaled stacks; busted players (0 chips) split the lowest places in play equally. The
 * alive stacks are solved in ascending order, so equal stack sets give identical values.
 */
function tableEquity(stacks: readonly number[], P: Problem): Float64Array {
  const order = stacks.map((_, i) => i).sort((a, b) => stacks[a] - stacks[b] || a - b);
  const sorted = order.map((i) => stacks[i]);
  const key = sorted.join(',');
  let eq = P.memo.get(key);
  if (!eq) {
    const busted = sorted.filter((x) => x === 0).length;
    const alive = sorted.slice(busted);
    let share = 0;
    for (let place = alive.length + P.m; place < Math.min(P.pay.length, sorted.length + P.m); place++) share += P.pay[place] / busted;
    eq = new Float64Array(sorted.length).fill(share);
    if (alive.length) eq.set(raceEquity(alive, gridOf(P, alive.length)), busted);
    P.memo.set(key, eq);
  }
  const out = new Float64Array(stacks.length);
  order.forEach((p, i) => { out[p] = eq[i]; });
  return out;
}

/** Table + field evaluation on scaled stacks: every table player's equity, and one player's of each field group. */
function evaluate(stacks: number[], P: Problem, opts: IcmOptions): IcmResult {
  if (P.m === 0 && (opts.method === 'montecarlo' || (stacks.length > EXACT_MAX_PLAYERS && opts.method !== 'exact'))) {
    return monteCarlo(stacks, P, opts.samples, opts.seed);
  }
  if (stacks.length > EXACT_HARD_LIMIT) throw new Error(`Tính chính xác tối đa ${EXACT_HARD_LIMIT} người`);
  const groups = P.groups.filter((g) => g.n > 0);
  const each = raceGroupEquity(stacks, groups, P.pay, 1);
  let next = 0;
  return {
    equity: Array.from(tableEquity(stacks, P)), groupEach: P.groups.map((g) => (g.n > 0 ? each[next++] : 0)), method: 'exact', stdErr: 0,
  };
}

/** In-place selection: afterwards a[kth] holds the kth smallest of a[0..n) (Hoare partition, median of 3). */
function select(a: Float64Array, n: number, kth: number) {
  let lo = 0;
  let hi = n - 1;
  while (hi > lo) {
    const x = a[lo], y = a[(lo + hi) >> 1], z = a[hi];
    const pivot = x < y ? (y < z ? y : x < z ? z : x) : x < z ? x : y < z ? z : y;
    let i = lo;
    let j = hi;
    while (i <= j) {
      while (a[i] < pivot) i++;
      while (a[j] > pivot) j--;
      if (i <= j) { const tmp = a[i]; a[i] = a[j]; a[j] = tmp; i++; j--; }
    }
    if (kth <= j) hi = j;
    else if (kth >= i) lo = i;
    else return;
  }
}

/** Monte Carlo Malmuth–Harville by exponential race (seeded). Only the k paid places are selected and ranked. */
function monteCarlo(stacks: number[], P: Problem, samples?: number, seed = 1): IcmResult {
  const n = stacks.length;
  const { pay } = P;
  const k = pay.length;
  const S = samples ?? Math.min(MC_MAX, Math.max(MC_MIN, Math.floor(MC_KEYS / Math.max(1, n))));
  const rand = rng(seed);
  const invStack = stacks.map((x) => (x > 0 ? 1 / x : 0));
  const keys = new Float64Array(n);
  const work = new Float64Array(n);
  const sum = new Float64Array(n);
  const sumSq = new Float64Array(n);
  const idx: number[] = [];
  for (let s = 0; s < S; s++) {
    for (let i = 0; i < n; i++) keys[i] = invStack[i] > 0 ? -Math.log(1 - rand()) * invStack[i] : Infinity;
    if (k === 0) continue;
    work.set(keys);
    select(work, n, k - 1);
    const thr = work[k - 1];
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
  return { equity, groupEach: P.groups.map(() => 0), method: 'montecarlo', stdErr, samples: S };
}

/**
 * Malmuth–Harville ICM with engine details (exact / Monte Carlo). Validates inputs (throws an Error
 * with a Vietnamese message). `others` = the rest of the field: one group at the average stack, or up to
 * MAX_FIELD_GROUPS groups (count + stack each).
 */
export function icm(stacks: number[], payouts: number[], others?: Field, opts: IcmOptions = {}): IcmResult {
  const [s, P] = prepare(stacks, payouts, others, opts, false);
  return evaluate(s, P, opts);
}

/**
 * ICM equity of the table's final stacks after a hand (busted = 0), without the field's equities: what the push/fold
 * solver's payoffs need (`payouts` must not be changed in place between calls). Busted players split the payouts of the places they take.
 */
export function icmFinalEquity(final: readonly number[], payouts: readonly number[], field?: Field): number[] {
  const alive = final.filter((x) => x > 0);
  const others = fieldCount(field);
  let share = 0;
  for (let place = alive.length + others; place < final.length + others; place++) share += payouts[place] ?? 0;
  share /= Math.max(1, final.length - alive.length);
  let eq: ArrayLike<number> = [payouts[0] ?? 0]; // the only player left
  if (alive.length + others >= 2) {
    let paid = paidPlaces.get(payouts);
    if (!paid) paidPlaces.set(payouts, (paid = new Map()));
    const [s, P] = prepare(alive, payouts as number[], field, {}, false, paid);
    eq = tableEquity(s, P);
  }
  let next = 0;
  return final.map((x) => (x > 0 ? eq[next++] : share));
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

/** Equities [eq_i, eq_j] before the all-in, when i wins it and when j wins it. */
function pairStates(stacks: number[], P: Problem, i: number, j: number): [Pair, Pair, Pair] {
  const [iWins, jWins] = allInOutcomes(stacks, i, j);
  const f = (s: number[]): Pair => {
    const e = tableEquity(s, P);
    return [e[i], e[j]];
  };
  return [f(stacks), f(iWins), f(jWins)];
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
export function bubbleFactor(stacks: number[], payouts: number[], i: number, j: number, others?: Field): number {
  const [s, P] = prepare(stacks, payouts, others, {}, true);
  if (!(isInt(i) && isInt(j) && i >= 0 && j >= 0 && i < s.length && j < s.length && i !== j)) throw new Error('Cần 2 ghế khác nhau');
  const [b, w, l] = pairStates(s, P, i, j);
  return bfFrom(b[0], w[0], l[0]);
}

/**
 * Risk premium from a bubble factor: extra equity (fraction, 0.05 = 5 percentage points) needed over chipEV to break
 * even in an all-in with no dead money: BF / (1 + BF) − 0.5.
 */
export const riskPremiumFromBf = (bf: number): number => (bf === Infinity ? 0.5 : bf / (1 + bf) - 0.5);

/** Bubble factors between every pair of table players: bf[i][j] = i vs j (NaN on the diagonal). `later`: see matrixOn. */
export function bubbleFactorMatrix(stacks: number[], payouts: number[], others?: Field, later = 0): number[][] {
  const [s, P] = prepare(stacks, payouts, others, {}, true);
  return matrixOn(s, P, later * (stacks[0] / s[0])); // `prepare` scales the chips
}

/** `later`: value of a chip besides the prizes (PKO: the bounties it will win), won and lost with the effective stack. */
function matrixOn(stacks: number[], P: Problem, later = 0): number[][] {
  const t = stacks.length;
  const bf = stacks.map(() => new Array<number>(t).fill(NaN));
  for (let i = 0; i < t; i++) {
    for (let j = i + 1; j < t; j++) {
      const [b, iWins, jWins] = pairStates(stacks, P, i, j);
      const x = later * Math.min(stacks[i], stacks[j]);
      bf[i][j] = bfFrom(b[0], iWins[0] + x, jWins[0] - x);
      bf[j][i] = bfFrom(b[1], jWins[1] + x, iWins[1] - x);
    }
  }
  return bf;
}

// ---------------------------------------------------------------------------------------------
// Report for the ICM tab (computed in the Web Worker)
// ---------------------------------------------------------------------------------------------

export interface IcmRequest {
  stacks: number[];
  payouts: number[];
  others?: Field;
}

export interface IcmReport extends IcmResult {
  /** Share of all chips in play per table player and per player of each field group. */
  chipShare: number[];
  groupChipShare: number[];
  /** bubbleFactorMatrix. */
  bf: number[][];
}

export function icmReport({ stacks, payouts, others }: IcmRequest): IcmReport {
  const [s, P] = prepare(stacks, payouts, others, {}, true);
  const res = evaluate(s, P, {});
  const total = s.reduce((a, b) => a + b, 0) + P.fieldChips;
  return { ...res, chipShare: s.map((x) => x / total), groupChipShare: P.groups.map((g) => (g.n > 0 ? g.s / total : 0)), bf: matrixOn(s, P) };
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
 * PKO / KO: total bounty on a player's head in buy-ins = bounty units (1 = starting bounty) × bounty share of the
 * buy-in. NOT added to the ICM $EV. `bountyValue` splits what busting that player pays you.
 */
export const bountyBuyIns = (units: number, bountyShare: number): number => units * bountyShare;

/**
 * PKO / KO: busting a player whose head carries `units` starting bounties pays `cash` immediately
 * (bounty × (1 − progressive)) and adds `toHead` (bounty × progressive) to your own bounty, which is only collected
 * later (by whoever busts you, or by you when you win). Standard KO (progressive 0): everything is cash.
 */
export function bountyValue(units: number, bounty: { share: number; progressive: number }): { cash: number; toHead: number } {
  const total = bountyBuyIns(units, bounty.share);
  const prog = Math.min(1, Math.max(0, bounty.progressive));
  return { cash: total * (1 - prog), toHead: total * prog };
}

/**
 * Prize money already paid to busted players when `playersLeft` players remain (after ITM, the remaining players' $EV
 * sums to less than the pool): how many busted players were paid and their share of the pool. Only the first
 * min(payouts.length, fieldSize) places exist.
 */
export function paidOut(payouts: number[], playersLeft: number, fieldSize: number): { players: number; share: number } {
  const paidCount = Math.min(payouts.length, fieldSize);
  const players = isInt(playersLeft) ? Math.max(0, paidCount - playersLeft) : 0;
  return { players, share: players ? payouts.slice(playersLeft, paidCount).reduce((a, b) => a + b, 0) : 0 };
}

/**
 * Chip chop of the players left (everyone at one table), as shares of the pool: each gets the lowest prize still to be
 * won, the rest is split by chips. A leader can get more than first prize; the ICM $EV never does.
 * null when the prizes left are equal seats (satellite): there is nothing to split by chips.
 */
export function chipChop(stacks: readonly number[], payouts: readonly number[]): number[] | null {
  const n = stacks.length;
  const prizes = stacks.map((_, i) => payouts[i] ?? 0);
  const paid = prizes.filter((p) => p > 0);
  if (paid.length !== 1 && paid.every((p) => Math.abs(p - paid[0]) < 1e-9)) return null;
  const floor = Math.min(...prizes);
  const rest = prizes.reduce((a, b) => a + b, 0) - n * floor;
  const chips = stacks.reduce((a, b) => a + b, 0);
  return stacks.map((s) => floor + (rest * s) / chips);
}
