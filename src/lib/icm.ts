// ICM (Independent Chip Model), Malmuth–Harville: a player's chance to finish 1st is stack / total chips; given the
// players already placed, the chance to take the next place is stack / chips still in play among the rest.
// Equity = Σ_place P(place) × payout(place), as a fraction of the prize pool (payouts are pool shares).
//
// Engines (none of them enumerates finishing orders / permutations):
//  - Exact DP over "which table players are already placed" × "how many players of each field group are already
//    placed". The rest of the field is described by up to MAX_FIELD_GROUPS groups (count + stack each; all players
//    of a group hold the same stack). Exact for that model. States: 2^t × #(per-group placed counts with Σ < k),
//    t = table players, k = paid places.
//  - When that exceeds the state budget, an evaluation keeps the players it needs (one seat, or the pair of an
//    all-in) plus as many other table players as fit EXPLICIT, preferring the stacks farthest from the field
//    (short stacks stay explicit); the remaining table players are merged into the nearest field group (chips
//    preserved). If even that does not fit, the field groups with the biggest stacks are merged first (the short
//    group stays separate as long as possible). `method: 'merged'` + `approx` say so and the UI labels it "xấp xỉ".
//  - Plain stack lists longer than EXACT_MAX_PLAYERS: Monte Carlo finishing-order sampling (exponential race:
//    key_i = Exp(rate = stack_i), finishing order = ascending keys, which is exactly the Malmuth–Harville order),
//    seeded PRNG, only the paid places are selected (O(n) per sample), standard error returned.
//
// Stacks are rescaled by a power of two before solving (exact; ICM is scale invariant), so huge or tiny chip counts
// never overflow / underflow the totals.
//
// Model limits (shown in the UI): no future-game simulation (FGS), no skill edge, no blinds/position; players of a
// field group all hold the group's stack.
import { rng } from './cards';
import { isInt, isNum } from './num';

/** Plain stack lists up to this size are solved exactly (2^18 states); longer ones use Monte Carlo. Also the table
 *  limit whenever there is a field or bubble factors are computed. */
export const EXACT_MAX_PLAYERS = 18;
/** Hard limit of the exact DP (2^26 states ≈ 0.5 GB of work arrays). */
export const EXACT_HARD_LIMIT = 26;
/** Max DP states for one exact evaluation before the merged-field approximation is used (the merged evaluations of
 *  one call share the same budget in total). */
const DEFAULT_STATE_BUDGET = 1 << 22;
/** Bubble-factor matrix work budget: (1 + t(t−1)) evaluations × states × t ≤ MATRIX_WORK (≈ 0.25 s). */
export const MATRIX_WORK = 6e7;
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

export type IcmMethod = 'exact' | 'merged' | 'montecarlo';

export interface IcmApprox {
  /** Fewest table players kept explicit in any evaluation (the others were merged into the field). */
  explicitSeats: number;
  /** Fewest field groups used in any evaluation (fewer than given = the biggest-stack groups were merged). */
  fieldGroups: number;
}

export interface IcmResult {
  /** Per table player: share of the prize pool (sums with the field to Σ payouts[0..n)). */
  equity: number[];
  /** Per player of each field group (same order as the given groups; 0 for empty groups). */
  groupEach: number[];
  method: IcmMethod;
  /** Monte Carlo: largest per-player standard error (pool fraction). 0 for the DP engines. */
  stdErr: number;
  samples?: number;
  /** Set when method = 'merged': how much was merged. */
  approx?: IcmApprox;
  /**
   * method = 'merged' only (B-64): per given field group, the index of the group it was merged into in the evaluation
   * whose groupEach is returned (groups with the same index share one groupEach; -1 = empty group).
   */
  groupMerge?: number[];
}

export interface IcmOptions {
  /** Max DP states per evaluation (default DEFAULT_STATE_BUDGET). */
  stateBudget?: number;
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

/** A displayed field row (B-64): one given group, or the groups an approximate ('merged') evaluation merged together. */
export interface FieldRow {
  /** Indices of the given groups in this row (ascending). */
  members: number[];
  count: number;
  /** Chip-preserving mean stack (Σ count × stack / count). */
  avgStack: number;
  /** $EV per player (pool share): shared by every member of a merged row. */
  each: number;
  /** Per-player share of all chips in play (when the result has groupChipShare). */
  chipShare: number;
  /** More than one given group in the row. */
  merged: boolean;
}

/**
 * Display rows of the field (B-64): the groups that a merged evaluation merged into one share one $EV per player, so
 * they are shown as ONE row (count summed, chip-preserving mean stack) instead of rows that contradict each other.
 * exact / montecarlo: one row per non-empty group. Without a result (none yet): one row per group, $EV and chip share 0.
 */
export function fieldRows(groups: FieldGroup[], result?: (Pick<IcmResult, 'groupEach' | 'groupMerge'> & { groupChipShare?: number[] }) | null): FieldRow[] {
  const rows = new Map<string, FieldRow>();
  groups.forEach((g, i) => {
    if (!(g.count > 0)) return;
    const m = result?.groupMerge?.[i];
    const key = m !== undefined && m >= 0 ? `m${m}` : `g${i}`;
    const r = rows.get(key);
    const chips = (result?.groupChipShare?.[i] ?? 0) * g.count;
    if (!r) {
      rows.set(key, { members: [i], count: g.count, avgStack: g.stack, each: result ? result.groupEach[i] : 0, chipShare: chips, merged: false });
      return;
    }
    r.avgStack = (r.avgStack * r.count + g.stack * g.count) / (r.count + g.count);
    r.chipShare += chips;
    r.count += g.count;
    r.members.push(i);
    r.merged = true;
  });
  return [...rows.values()].map((r) => ({ ...r, chipShare: r.chipShare / r.count }));
}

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
  else if (fieldCount(others) > MAX_OTHERS) err.push(`Số người ngoài bàn tối đa ${MAX_OTHERS.toLocaleString('vi-VN')}`);
  else if (!groups.every((g) => g.count === 0 || (isNum(g.stack) && g.stack > 0))) {
    err.push(groups.length > 1 ? 'Stack mỗi nhóm ngoài bàn phải lớn hơn 0' : 'Stack trung bình ngoài bàn phải lớn hơn 0');
  }
  if (Array.isArray(stacks) && stacks.length + fieldCount(others) < 2) err.push('Cần ít nhất 2 người chơi');
  return err;
}

// ---------------------------------------------------------------------------------------------
// Problem setup (shared by every evaluation of one call / report)
// ---------------------------------------------------------------------------------------------

/** Internal field group (scaled stack). */
interface Grp { n: number; s: number }

/** Field group level: the groups of one evaluation and, per input group, the index of the group holding it. */
interface Level { groups: Grp[]; groupOf: number[] }

interface Problem {
  /** Payouts of the k paid places among the players in play (trailing zeros dropped). */
  pay: Float64Array;
  k: number;
  /** tail[d] = Σ pay[d..k). */
  tail: Float64Array;
  /** Scaled field groups (input order, empty ones kept with n = 0). */
  groups: Grp[];
  /** Field players, non-empty field groups and field chips (scaled). */
  m: number;
  nGroups: number;
  fieldChips: number;
  /** groupLevels(groups): the non-empty groups, then the biggest-stack groups merged one by one. */
  levels: Level[];
  /** Max DP states per evaluation. */
  budget: number;
  /** Evaluation cache (key: explicit stacks + groups, i.e. the whole DP input). */
  memo: Map<string, { eq: Float64Array; gTot: Float64Array }>;
}

/** Exact power of two that brings the largest stack into [0.5, 1]. */
function scaleFor(values: number[]): number {
  let max = 0;
  for (const v of values) if (v > max) max = v;
  if (!(max > 0) || !Number.isFinite(max)) return 1;
  return 2 ** -Math.max(-1000, Math.min(1000, Math.ceil(Math.log2(max))));
}

/** Field group levels: the given non-empty groups, then the biggest-stack groups merged one by one (chips preserved). */
export function groupLevels(groups: Grp[]): Level[] {
  let level = groups.map((g, i) => ({ ...g, members: [i] })).filter((g) => g.n > 0).sort((a, b) => a.s - b.s);
  const out: Level[] = [];
  for (;;) {
    const groupOf = groups.map(() => -1);
    level.forEach((g, h) => g.members.forEach((i) => { groupOf[i] = h; }));
    out.push({ groups: level.map(({ n, s }) => ({ n, s })), groupOf });
    if (level.length <= 1) return out;
    const a = level[level.length - 2];
    const b = level[level.length - 1];
    const n = a.n + b.n;
    level = [...level.slice(0, -2), { n, s: (a.n * a.s + b.n * b.s) / n, members: [...a.members, ...b.members] }];
  }
}

/**
 * Validates (throws an Error with Vietnamese messages), applies the table-size rule — at most EXACT_MAX_PLAYERS table
 * players with a field or for bubble factors (`pairwise`) — and sets the problem up. Returns the scaled table stacks.
 */
function prepare(
  stacks: number[], payouts: number[], others: Field | undefined, opts: IcmOptions, pairwise: boolean, budget = DEFAULT_STATE_BUDGET,
): [number[], Problem] {
  const e = icmInputErrors(stacks, payouts, others);
  if (opts.samples !== undefined && !(isInt(opts.samples) && opts.samples >= 1 && opts.samples <= MAX_SAMPLES)) {
    e.push(`Số mẫu Monte Carlo phải là số nguyên từ 1 đến ${MAX_SAMPLES.toLocaleString('vi-VN')}`);
  }
  if (opts.stateBudget !== undefined && !(opts.stateBudget > 0)) e.push('Giới hạn số trạng thái phải lớn hơn 0');
  if (e.length) throw new Error(e.join('; '));
  const m = fieldCount(others);
  if (stacks.length > EXACT_MAX_PLAYERS && (pairwise || m > 0)) {
    throw new Error(pairwise ? `Bubble factor: tối đa ${EXACT_MAX_PLAYERS} người ở bàn` : `Tối đa ${EXACT_MAX_PLAYERS} người ở bàn khi có người ngoài bàn`);
  }
  const raw = groupList(others).map((g) => (g.count > 0 ? { n: g.count, s: g.stack } : { n: 0, s: 0 }));
  const scale = scaleFor([...stacks, ...raw.map((g) => g.s)]);
  const groups = raw.map((g) => ({ n: g.n, s: g.s * scale }));
  let k = Math.min(stacks.length + m, payouts.length);
  while (k > 0 && !(payouts[k - 1] > 0)) k--;
  const pay = new Float64Array(k);
  for (let i = 0; i < k; i++) pay[i] = payouts[i];
  const tail = new Float64Array(k + 1);
  for (let d = k - 1; d >= 0; d--) tail[d] = tail[d + 1] + pay[d];
  const levels = groupLevels(groups);
  const P: Problem = {
    pay, k, tail, groups, m, nGroups: levels[0].groups.length, fieldChips: groups.reduce((a, g) => a + g.n * g.s, 0), levels,
    budget: opts.stateBudget ?? budget, memo: new Map(),
  };
  return [stacks.map((s) => s * scale), P];
}

// ---------------------------------------------------------------------------------------------
// Exact DP
// ---------------------------------------------------------------------------------------------

/**
 * Exact Malmuth–Harville DP. `stacks` may contain zeros (busted players: they take the lowest remaining places,
 * split equally when several are left). Field groups have n players of s > 0 chips each.
 * Level L = number of field players already placed; a level holds one block of 2^t probabilities per tuple of
 * per-group placed counts. Masks are visited in increasing order so mask | bit (> mask) is processed after mask.
 * Returns equity per table player and the total equity of each group.
 */
/**
 * The DP's two probability layers, kept between evaluations of this thread (DRILL-1 B-22): a solve makes ~100
 * evaluations of up to millions of states each, and allocating (zeroing, page-faulting) fresh layers every time made
 * parallel ICM workers in one browser process several times slower. Only the region an evaluation uses is zeroed.
 */
const layers: [Float64Array, Float64Array] = [new Float64Array(0), new Float64Array(0)];
const LAYER_KEEP = 1 << 21;

function dp(stacks: number[], groups: Grp[], P: Problem): { eq: Float64Array; gTot: Float64Array } {
  const t = stacks.length;
  if (t > EXACT_HARD_LIMIT) throw new Error(`Tính chính xác tối đa ${EXACT_HARD_LIMIT} người`);
  const size = 1 << t;
  const full = size - 1;
  const { pay, k, tail } = P;
  const G = groups.length;
  const chips = new Float64Array(size);
  const pc = new Uint8Array(size);
  for (let mask = 1; mask < size; mask++) {
    const low = 31 - Math.clz32(mask & -mask);
    chips[mask] = chips[mask & (mask - 1)] + stacks[low];
    pc[mask] = pc[mask & (mask - 1)] + 1;
  }
  const eq = new Float64Array(t);
  const gTot = new Float64Array(G);
  if (k === 0) return { eq, gTot };
  const M = groups.reduce((a, g) => a + g.n, 0);
  const maxLevel = Math.min(M, k - 1);
  const radix = k + 1; // every j_g ≤ L < k
  let tuples = new Int32Array(Math.max(1, G)); // level 0: nobody of the field placed
  let nT = 1;
  let cur = layers[0].length >= size ? layers[0] : new Float64Array(size);
  let next = layers[1];
  cur.fill(0, 0, size);
  cur[0] = 1;
  const rem = new Float64Array(G);
  // Reused buffers: successor index per (tuple, group) and the tuples of the next level.
  let succ = new Int32Array(Math.max(1, G));
  let nextTuples = new Int32Array(Math.max(1, G));
  const index = new Map<number, number>();
  for (let L = 0; L <= maxLevel; L++) {
    // Successor tuple (one more player of group g placed) in level L + 1, by index.
    if (succ.length < nT * G) succ = new Int32Array(nT * G * 2);
    succ.fill(-1, 0, nT * G);
    let nNext = 0;
    if (L < maxLevel && G === 1) {
      if (tuples[0] < groups[0].n) { succ[0] = 0; nextTuples[0] = tuples[0] + 1; nNext = 1; }
    } else if (L < maxLevel) {
      index.clear();
      for (let ti = 0; ti < nT; ti++) {
        for (let g = 0; g < G; g++) {
          if (tuples[ti * G + g] >= groups[g].n) continue;
          let key = 0; // the last coordinate follows from Σ = L + 1
          for (let h = G - 2; h >= 0; h--) key = key * radix + tuples[ti * G + h] + (h === g ? 1 : 0);
          let idx = index.get(key);
          if (idx === undefined) {
            idx = nNext++;
            index.set(key, idx);
            if (nextTuples.length < nNext * G) { const grown = new Int32Array(nNext * G * 2); grown.set(nextTuples); nextTuples = grown; }
            for (let h = 0; h < G; h++) nextTuples[idx * G + h] = tuples[ti * G + h] + (h === g ? 1 : 0);
          }
          succ[ti * G + g] = idx;
        }
      }
    }
    const need = Math.max(1, nNext) * size;
    if (next.length < need) next = new Float64Array(need);
    else next.fill(0, 0, need);
    for (let ti = 0; ti < nT; ti++) {
      let fieldChips = 0;
      for (let g = 0; g < G; g++) {
        rem[g] = (groups[g].n - tuples[ti * G + g]) * groups[g].s;
        fieldChips += rem[g];
      }
      const base = ti * size;
      for (let mask = 0; mask < size; mask++) {
        const p = cur[base + mask];
        if (p === 0) continue;
        const d = pc[mask] + L; // 0-based place being decided now
        if (d >= k) continue; // nothing left to pay
        const total = chips[full ^ mask] + fieldChips;
        if (total <= 0) {
          // Only busted (0-chip) table players remain: they split the remaining places.
          const share = (p * tail[d]) / (t - pc[mask]);
          for (let i = 0; i < t; i++) if (!(mask & (1 << i))) eq[i] += share;
          continue;
        }
        const inv = 1 / total;
        const pd = pay[d];
        const tiny = inv === Infinity; // denormal total: divide instead (stack / total ≤ 1 never overflows)
        // The players not placed yet, lowest seat first (same order and arithmetic as a loop over every seat).
        for (let free = full ^ mask; free !== 0; free &= free - 1) {
          const bit = free & -free;
          const i = 31 - Math.clz32(bit);
          const x = stacks[i];
          if (x === 0) continue;
          const q = (tiny ? x / total : x * inv) * p;
          eq[i] += q * pd;
          cur[base + (mask | bit)] += q;
        }
        for (let g = 0; g < G; g++) {
          if (rem[g] <= 0) continue;
          const q = (tiny ? rem[g] / total : rem[g] * inv) * p;
          gTot[g] += q * pd;
          const s = succ[ti * G + g];
          if (s >= 0) next[s * size + mask] += q;
        }
      }
    }
    [cur, next] = [next, cur];
    [tuples, nextTuples] = [nextTuples, tuples];
    nT = nNext;
  }
  // Kept for the next evaluation up to LAYER_KEEP elements each (16 MB): one level's states, a fraction of the budget.
  layers[0] = cur.length <= LAYER_KEEP ? cur : new Float64Array(0);
  layers[1] = next.length <= LAYER_KEEP ? next : new Float64Array(0);
  return { eq, gTot };
}

/** #{(j_1..j_G): 0 ≤ j_g ≤ n_g, Σ j ≤ K}; may stop early (returning > cap) once it exceeds `cap`. */
export function tupleCount(ns: number[], K: number, cap = Infinity): number {
  if (K < 0) return 0;
  // Two groups: Σ_{x=0}^{min(a,R)} (min(b, R − x) + 1) in closed form.
  const f2 = (a: number, b: number, R: number): number => {
    if (R < 0) return 0;
    const A = Math.min(a, R);
    let total = Math.max(0, Math.min(A, R - b) + 1) * (b + 1);
    const lo = Math.max(0, R - b + 1);
    if (lo <= A) total += ((R - A + 1 + R - lo + 1) * (A - lo + 1)) / 2;
    return total;
  };
  const sorted = ns.slice().sort((a, b) => a - b);
  if (sorted.length === 0) return 1;
  if (sorted.length === 1) return Math.min(sorted[0], K) + 1;
  if (sorted.length === 2) return f2(sorted[0], sorted[1], K);
  const [a, ...rest] = sorted;
  let total = 0;
  for (let x = 0; x <= Math.min(a, K); x++) {
    total += tupleCount(rest, K - x, cap);
    if (total > cap) return total;
  }
  return total;
}

// ---------------------------------------------------------------------------------------------
// Planning: which table players stay explicit, which field groups are used
// ---------------------------------------------------------------------------------------------

interface Plan extends Level {
  explicit: number[];
  exact: boolean;
}

/** Index of the group nearest to stack x in log distance (0 when x = 0; −1 when there are no groups). */
function nearestGroup(x: number, groups: Grp[]): number {
  let best = -1;
  let bd = Infinity;
  groups.forEach((g, h) => {
    const d = Math.abs(Math.log(x / g.s));
    if (best < 0 || d < bd) { bd = d; best = h; }
  });
  return best;
}

/** Whether an evaluation with r explicit table players and these field groups fits the state budget. */
function fits(P: Problem, r: number, groups: Grp[]): boolean {
  if (r > EXACT_HARD_LIMIT) return false;
  const cap = P.budget / 2 ** r;
  return tupleCount(groups.map((g) => g.n), P.k - 1, cap) <= cap;
}

/**
 * Chooses the evaluation for the `keep` table players: everything explicit when it fits the state budget (exact),
 * else, keeping as many field groups as possible (QA B-2: the field's stack shape matters more than the exact stacks of
 * table players near the field average), the most explicit seats that fit (stacks farthest from the field first).
 * Nothing fits: the smallest evaluation (keep only, fewest groups; cost linear in k).
 */
function plan(stacks: number[], keep: number[], P: Problem): Plan {
  const t = stacks.length;
  const others = stacks.map((_, i) => i).filter((i) => !keep.includes(i));
  const avg = stacks.reduce((a, b) => a + b, 0) / t;
  let c: Omit<Plan, 'exact'> | undefined;
  for (let li = 0; li < P.levels.length; li++) {
    const lv = P.levels[li];
    // Distance of each non-kept table player from the field (or from the table average without a field), farthest
    // first; ties by stack then index, so the choice depends only on the stack values.
    const ref = lv.groups.length ? lv.groups : [{ n: 0, s: avg > 0 ? avg : 1 }];
    const dist = stacks.map((x) => (x > 0 ? Math.abs(Math.log(x / ref[nearestGroup(x, ref)].s)) : Infinity));
    const order = others.slice().sort((a, b) => dist[b] - dist[a] || stacks[a] - stacks[b] || a - b);
    for (let r = t; r >= keep.length; r--) {
      const nKeep = r - keep.length;
      const groups = lv.groups.map((g) => ({ ...g }));
      let extra: Grp | null = null; // no field: the merged table players form a group of their own
      for (const i of order.slice(nKeep)) {
        const h = nearestGroup(stacks[i], groups);
        const g = h >= 0 ? groups[h] : (extra ??= { n: 0, s: 0 });
        g.s = (g.n * g.s + stacks[i]) / (g.n + 1);
        g.n++;
      }
      if (extra && extra.s > 0) groups.push(extra);
      c = { explicit: [...keep, ...order.slice(0, nKeep)].sort((a, b) => a - b), groups, groupOf: lv.groupOf };
      if (fits(P, r, groups)) return { ...c, exact: li === 0 && r === t };
    }
  }
  return { ...c!, exact: false };
}

// ---------------------------------------------------------------------------------------------
// Evaluations
// ---------------------------------------------------------------------------------------------

const approxFor = (P: Problem, t: number): IcmApprox => ({ explicitSeats: t, fieldGroups: P.nGroups });

interface Evaluation {
  /** Equity per explicit table player (by seat). */
  eq: Map<number, number>;
  /** Per player of each input field group (0 for empty groups), as seen by this evaluation. */
  groupEach: number[];
  /** Per input field group, its group in this evaluation (Level.groupOf). */
  groupOf: number[];
  exact: boolean;
}

/** Evaluation keeping (at least) the `keep` players explicit; notes in `approx` what a merged plan merged. */
function evaluateKeep(stacks: number[], keep: number[], P: Problem, approx: IcmApprox, pl = plan(stacks, keep, P)): Evaluation {
  // Equity depends only on the stack multiset: solve the sorted values once (cached per problem), map back.
  const order = pl.explicit.slice().sort((a, b) => stacks[a] - stacks[b] || a - b);
  const vals = order.map((i) => stacks[i]);
  const key = `${vals.join(',')}|${pl.groups.map((g) => `${g.n}:${g.s}`).join(',')}`;
  let r = P.memo.get(key);
  if (!r) {
    r = dp(vals, pl.groups, P);
    P.memo.set(key, r);
  }
  const eq = new Map<number, number>();
  order.forEach((i, x) => eq.set(i, r!.eq[x]));
  if (!pl.exact) {
    approx.explicitSeats = Math.min(approx.explicitSeats, pl.explicit.length);
    if (P.nGroups) approx.fieldGroups = Math.min(approx.fieldGroups, Math.max(-1, ...pl.groupOf) + 1);
  }
  const groupEach = P.groups.map((g, gi) => (g.n > 0 ? r!.gTot[pl.groupOf[gi]] / pl.groups[pl.groupOf[gi]].n : 0));
  return { eq, groupEach, groupOf: pl.groupOf, exact: pl.exact };
}

/** Table + field evaluation on scaled stacks (may contain zeros): every table player's equity. */
function evaluate(stacks: number[], P: Problem, opts: IcmOptions): IcmResult {
  const t = stacks.length;
  if (P.m === 0) {
    if (opts.method === 'montecarlo' || (t > EXACT_MAX_PLAYERS && opts.method !== 'exact')) return monteCarlo(stacks, P, opts.samples, opts.seed);
    return { equity: Array.from(dp(stacks, [], P).eq), groupEach: P.groups.map(() => 0), method: 'exact', stdErr: 0 };
  }
  const approx = approxFor(P, t);
  const first = plan(stacks, [], P);
  if (first.exact) {
    const e = evaluateKeep(stacks, [], P, approx, first);
    return { equity: stacks.map((_, i) => e.eq.get(i)!), groupEach: e.groupEach, method: 'exact', stdErr: 0 };
  }
  // Merged: shortest seat first, then from the biggest down; every explicit seat of an evaluation is used.
  const equity = new Array<number>(t).fill(NaN);
  let raw: Evaluation | null = null;
  const bySize = stacks.map((_, i) => i).sort((a, b) => stacks[a] - stacks[b] || a - b);
  // All merged evaluations together cost about one evaluation at the budget (up to ⌈t/2⌉ evaluations).
  const Pm: Problem = { ...P, budget: P.budget / Math.ceil(t / 2) };
  const queue = [bySize[0], ...bySize.slice(1).reverse()];
  for (const i of queue) {
    if (!Number.isNaN(equity[i])) continue;
    // Two seats still missing per evaluation (halves the evaluations; the planner adds the extreme stacks).
    const partner = queue.find((j) => j !== i && Number.isNaN(equity[j]));
    const e = evaluateKeep(stacks, partner === undefined ? [i] : [i, partner], Pm, approx);
    e.eq.forEach((v, j) => { if (Number.isNaN(equity[j])) equity[j] = v; });
    raw ??= e;
  }
  // The field gets the rest of the paid pool (conserved exactly), split in proportion to the merged evaluation.
  const rest = P.tail[0] - equity.reduce((a, b) => a + b, 0);
  const weights = P.groups.map((g, gi) => g.n * Math.max(0, raw!.groupEach[gi]));
  const wSum = weights.reduce((a, b) => a + b, 0);
  const groupEach = P.groups.map((g, gi) => (g.n > 0 ? (wSum > 0 ? (rest * weights[gi]) / wSum / g.n : rest / P.m) : 0));
  return { equity, groupEach, method: 'merged', stdErr: 0, approx, groupMerge: raw!.groupOf.slice() };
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
  const { pay, k } = P;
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
 * Malmuth–Harville ICM with engine details (exact / merged field / Monte Carlo). Validates inputs (throws an Error
 * with a Vietnamese message). `others` = the rest of the field: one group at the average stack, or up to
 * MAX_FIELD_GROUPS groups (count + stack each).
 */
export function icm(stacks: number[], payouts: number[], others?: Field, opts: IcmOptions = {}): IcmResult {
  const [s, P] = prepare(stacks, payouts, others, opts, false);
  return evaluate(s, P, opts);
}

/**
 * ICM equity of one sorted final-stack multiset of a push/fold solve (busted = 0, ascending; DRILL-1 B-22): busted
 * players share the payouts of the places they take, the others get their icm() equity within the state budget.
 * `approx`: the evaluation merged players (not exact). The push/fold solver's payoff table (pushfoldMulti.ts
 * icmEvalSorted) and the ICM helper workers (icmWorker.ts) both call this, so a split table is bit-identical.
 */
export function icmSortedEquity(sorted: readonly number[], payouts: readonly number[], field: Field | undefined, budget: number | undefined): { eq: number[]; approx: boolean } {
  const n = sorted.length;
  const eq = new Array<number>(n).fill(0);
  const others = fieldCount(field);
  let busted = 0;
  while (busted < n && sorted[busted] === 0) busted++;
  const total = n + others;
  let pay = 0;
  for (let place = total - busted; place < total; place++) pay += payouts[place] ?? 0;
  for (let i = 0; i < busted; i++) eq[i] = pay / busted;
  const alive = sorted.slice(busted);
  let approx = false;
  if (alive.length + others >= 2) {
    const r = icm(alive, payouts as number[], field, { stateBudget: budget });
    approx = r.method !== 'exact';
    r.equity.forEach((e, i) => (eq[busted + i] = e));
  } else if (alive.length === 1) eq[n - 1] = payouts[0] ?? 0;
  return { eq, approx };
}

/** A share of a solve's ICM payoff table (icmPool.ts → icmWorker.ts): sorted outcome lists and the game's ICM inputs. */
export interface IcmPartRequest { payouts: number[]; field?: Field; budget?: number; lists: number[][] }
/** icmSortedEquity of each list, in order; `approx`: some evaluation was not exact. */
export interface IcmPartResponse { eqs: number[][]; approx: boolean }

/** Evaluates every list of a part (a helper worker's request; also the pool's own share and its inline fallback). */
export function icmPartEquity({ payouts, field, budget, lists }: IcmPartRequest): IcmPartResponse {
  let approx = false;
  const eqs = lists.map((sorted) => {
    const r = icmSortedEquity(sorted, payouts, field, budget);
    approx ||= r.approx;
    return r.eq;
  });
  return { eqs, approx };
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
function pairStates(stacks: number[], P: Problem, i: number, j: number, approx: IcmApprox): { states: [Pair, Pair, Pair]; exact: boolean } {
  const [iWins, jWins] = allInOutcomes(stacks, i, j);
  let exact = true;
  const f = (s: number[]): Pair => {
    const e = evaluateKeep(s, [i, j], P, approx);
    exact &&= e.exact;
    return [e.eq.get(i)!, e.eq.get(j)!];
  };
  return { states: [f(stacks), f(iWins), f(jWins)], exact };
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
export function bubbleFactor(stacks: number[], payouts: number[], i: number, j: number, others?: Field, opts: IcmOptions = {}): number {
  const [s, P] = prepare(stacks, payouts, others, opts, true);
  if (!(isInt(i) && isInt(j) && i >= 0 && j >= 0 && i < s.length && j < s.length && i !== j)) throw new Error('Cần 2 ghế khác nhau');
  const [b, w, l] = pairStates(s, P, i, j, approxFor(P, s.length)).states;
  return bfFrom(b[0], w[0], l[0]);
}

/**
 * Risk premium from a bubble factor: extra equity (fraction, 0.05 = 5 percentage points) needed over chipEV to break
 * even in an all-in with no dead money: BF / (1 + BF) − 0.5.
 */
export const riskPremiumFromBf = (bf: number): number => (bf === Infinity ? 0.5 : bf / (1 + bf) - 0.5);

export interface BubbleMatrix {
  /** bf[i][j] = bubble factor of i vs j (NaN on the diagonal). */
  bf: number[][];
  method: IcmMethod;
  approx?: IcmApprox;
}

/** Per-evaluation state budget of the bubble-factor matrix: MATRIX_WORK / ((1 + t(t−1)) × t). */
export const matrixStateBudget = (t: number): number => Math.max(1, Math.floor(MATRIX_WORK / ((1 + t * (t - 1)) * Math.max(1, t))));

/**
 * Bubble factors between every pair of table players (3 evaluations per unordered pair; identical stack sets are
 * solved once). Default per-evaluation budget: `matrixStateBudget(t)`; beyond it evaluations are merged (see top).
 */
export function bubbleFactorMatrix(stacks: number[], payouts: number[], others?: Field, opts: IcmOptions = {}): BubbleMatrix {
  const [s, P] = prepare(stacks, payouts, others, opts, true, matrixStateBudget(stacks.length));
  return matrixOn(s, P);
}

function matrixOn(stacks: number[], P: Problem): BubbleMatrix {
  const t = stacks.length;
  const approx = approxFor(P, t);
  let exact = true;
  const bf = stacks.map(() => new Array<number>(t).fill(NaN));
  for (let i = 0; i < t; i++) {
    for (let j = i + 1; j < t; j++) {
      const r = pairStates(stacks, P, i, j, approx);
      const [b, iWins, jWins] = r.states;
      exact &&= r.exact;
      bf[i][j] = bfFrom(b[0], iWins[0], jWins[0]);
      bf[j][i] = bfFrom(b[1], jWins[1], iWins[1]);
    }
  }
  return exact ? { bf, method: 'exact' } : { bf, method: 'merged', approx };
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
  matrix: BubbleMatrix;
}

export function icmReport({ stacks, payouts, others }: IcmRequest): IcmReport {
  const [s, P] = prepare(stacks, payouts, others, {}, true);
  const res = evaluate(s, P, {});
  // Same payout table and evaluation cache (its keys identify the whole DP input); the matrix has its own, smaller
  // per-evaluation budget.
  const matrix = matrixOn(s, { ...P, budget: matrixStateBudget(stacks.length) });
  const total = s.reduce((a, b) => a + b, 0) + P.fieldChips;
  return { ...res, chipShare: s.map((x) => x / total), groupChipShare: P.groups.map((g) => (g.n > 0 ? g.s / total : 0)), matrix };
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
