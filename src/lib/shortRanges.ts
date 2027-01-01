// Real widths of push/fold ranges with few bb (B-135, B-136). The solver has ONE caller at most: with 2-5bb behind, the first caller ends
// the action, so nearly every hand shoves and nearly every hand calls (3bb UTG: 90 %). With any number of callers UTG shoves about 30 %.
// The widths below come from two independent solutions with any number of callers (equal stacks, chipEV, 8 seats) that agree within 2-4
// points: seats that answer each other's ranges until they settle (qa/scripts/short-balance.mts) and a sampled CFR of 200M deals
// (qa/scripts/multicall-nash.mts). From 8-10bb on the one-caller solution is right, and only a stack beside much shorter ones still comes
// out too wide. Where a second caller is rare anyway (bubble, satellite, blind against blind) the solution stays as it is.
import { posts } from './chips';
import { HAND_CLASSES } from './hands';
import type { MultiGame } from './pushfoldMulti';
import type { RunStrategy } from './callRules';

type Rows<T> = readonly (readonly [number, T])[];
/** Two tables: 1bb of antes in the pot, and none. In between the widths are mixed by the antes. */
interface ByAnte<T> { ante: Rows<T>; none: Rows<T> }

/** Shove widths (%) by stack (bb) and players still to act, 1 (small blind) to 7 (first of eight). From 8bb: the one-caller solution itself, with room for the seats that really may shove wider beside short stacks. */
const SHOVE: ByAnte<readonly number[]> = {
  ante: [
    [1, [96, 44, 38, 34, 30, 26, 24]], [1.5, [96, 61, 50, 44, 39, 34, 30]], [2, [96, 69, 56, 48, 42, 37, 33]], [3, [96, 58, 47, 41, 36, 33, 29]],
    [4, [93, 55, 44, 38, 33, 29, 26]], [5, [86, 52, 41, 35, 31, 28, 25]], [6, [90, 52, 41, 35, 31, 27, 24]], [8, [100, 56, 44, 38, 33, 28, 24]],
    [10, [100, 56, 43, 36, 30, 24, 21]], [14, [100, 50, 37, 30, 24, 19, 16]],
  ],
  none: [
    [1, [96, 44, 38, 34, 30, 26, 24]], [1.5, [96, 45, 38, 34, 30, 26, 24]], [2, [89, 44, 38, 33, 29, 25, 23]], [3, [78, 43, 36, 31, 28, 24, 21]],
    [4, [74, 42, 34, 30, 26, 22, 20]], [5, [70, 40, 33, 29, 25, 21, 18]], [6, [72, 40, 33, 29, 24, 21, 18]], [8, [100, 50, 38, 32, 27, 23, 19]],
    [10, [100, 56, 43, 36, 30, 24, 21]], [14, [100, 50, 37, 30, 24, 19, 16]],
  ],
};
/** Call widths (%) of the blinds against a shove of that size by a seat that shoves 30 %; they call more against a wider one. */
const SB_CALL: ByAnte<number> = {
  ante: [[1, 100], [1.5, 93], [2, 84], [3, 54], [4, 42], [5, 35], [6, 30], [8, 27], [10, 100]],
  none: [[1, 99], [1.5, 82], [2, 64], [3, 42], [4, 29], [5, 24], [6, 20], [8, 24], [10, 100]],
};
/** By what the big blind has left after his ante, his blind included. */
const BB_CALL: ByAnte<number> = {
  ante: [[1, 100], [2, 99], [3, 95], [4, 73], [5, 58], [7, 37], [9, 100]],
  none: [[2, 100], [3, 85], [4, 53], [5, 36], [6, 31], [7, 34], [9, 100]],
};
const BLIND_PER_SHOVE = 0.5;
/** The other seats call this share of the width the shover shoves, each one further round the table a little more. */
const CALL_OF_SHOVE: ByAnte<number> = {
  ante: [[1, 0.79], [1.5, 0.83], [2, 0.82], [3, 0.75], [4, 0.67], [5, 0.64], [6, 0.55], [8, 0.6], [10, 1.3], [12, 10]],
  none: [[1, 0.79], [1.5, 0.79], [2, 0.7], [3, 0.62], [4, 0.52], [5, 0.5], [6, 0.47], [8, 0.48], [10, 1.3], [12, 10]],
};
const LATER_CALLS = 0.045;
const DEEP = 8;
/** A seat much shorter than the shover risks less for the same dead money. */
const SHORT_CALL = 1.1, SHORTER = 0.7;
/** Below this chance that two or more call, one caller is the whole story (near the money, the small blind against the big blind): nothing is cut. From there the cut grows to its full size at `SECOND_FULL`. */
const SECOND_CALLER = 0.1, SECOND_FULL = 0.35;
/** A blind this short (bb) against a much bigger shover calls for the price: the solution is right. */
const TINY_BLIND = 3;
/** The solution is this much wider (points of %) than real play: no grade may rest on it. */
const OFF = 5;

const between = (rows: Rows<number>, x: number): number => {
  const i = rows.findIndex(([at]) => x <= at);
  if (i === 0) return rows[0][1];
  if (i < 0) return rows[rows.length - 1][1];
  const [a, u] = rows[i - 1], [b, v] = rows[i];
  return u + ((v - u) * (x - a)) / (b - a);
};
export const rangeWidth = (row: readonly number[] | undefined): number => (100 * HAND_CLASSES.reduce((a, h, i) => a + (row?.[i] ?? 0) * h.combos.length, 0)) / 1326;

/** All hands from best to worst shove and call with 2-5bb, by their EV against the reference solution (scripts: qa/scripts/short-order.mts). */
const order = (labels: string): number[] => labels.split(' ').map((l) => HAND_CLASSES.findIndex((h) => h.label === l));
const SHOVE_ORDER = order(
  'AA KK QQ JJ TT AKs AQs AKo 99 AJs AQo ATs KQs 88 AJo KJs KTs A9s KQo ATo QJs 77 A8s QTs KJo A7s JTs 66 K9s A5s A6s KTo A9o QJo A4s Q9s A3s 55 K8s J9s ' +
  'T9s A8o A2s K7s QTo JTo K6s Q8s 44 A7o J8s K5s K9o T8s A5o 98s A6o K4s A4o 33 Q7s Q9o K3s 87s Q6s J7s A3o T7s T9o 97s K2s K8o J9o A2o Q5s K7o 22 Q4s ' +
  '76s Q8o 86s K6o J6s Q3s T6s J8o K5o J5s 96s Q2s T8o 98o 65s K4o 75s J4s Q7o 54s K3o J3s Q6o 85s J7o K2o T5s 95s J2s T7o Q5o 97o T4s 87o 64s Q4o T3s ' +
  '74s J6o Q3o T2s 84s 53s J5o 94s 76o 86o Q2o T6o 93s 96o 43s J4o 63s 92s J3o 73s 75o 65o 83s T5o 52s 82s 85o J2o 95o T4o 54o 42s 62s T3o 72s T2o 64o ' +
  '94o 84o 32s 74o 93o 92o 53o 63o 83o 82o 73o 43o 52o 72o 62o 42o 32o',
);
const CALL_ORDER = order(
  'AA KK QQ JJ AKs TT AQs AKo AJs 99 AQo ATs KQs 88 AJo KJs A9s KTs QJs KQo 77 ATo A8s QTs 66 JTs KJo A7s K9s A5s A6s 55 A4s QJo A9o KTo Q9s A3s T9s J9s ' +
  'K8s A2s 44 A8o QTo K7s JTo Q8s 98s T8s K6s A7o J8s K5s 33 K9o A5o 87s A6o 97s K4s Q7s A4o 76s T7s Q6s Q9o K3s J7s A3o T9o 86s J9o 22 65s K2s K8o Q5s ' +
  'A2o K7o Q4s 96s T6s 75s 54s Q8o Q3s J6s K6o J5s T8o J8o 98o Q2s K5o 85s 64s J4s K4o J3s 95s Q7o T5s 87o 53s K3o 74s Q6o T4s J2s 97o J7o T7o K2o T3s ' +
  '76o Q5o 43s 84s 63s T2s 86o Q4o 94s 65o 93s J6o 52s 73s Q3o 96o T6o J5o 92s 75o Q2o 83s 42s 54o J4o 62s 82s 85o 32s J3o 64o T5o 72s 95o J2o T4o 53o ' +
  '74o T3o 84o T2o 43o 63o 94o 93o 52o 73o 92o 83o 42o 82o 62o 32o 72o',
);
/** The best hands of a range up to `cap` % of all hands. */
function narrowed(row: readonly number[], cap: number, best: readonly number[]): number[] {
  const out = [...row];
  let room = (cap / 100) * 1326;
  for (const h of best) {
    const n = HAND_CLASSES[h].combos.length, want = out[h] * n, take = Math.min(want, Math.max(0, room));
    out[h] = take / n;
    room -= take;
  }
  return out;
}

/** Chance that at least two seats call the shove of `k`, by the solution's own call ranges, each as if nobody had called before. */
export function secondCaller(strat: RunStrategy, k: number, n: number): number {
  let none = 1, one = 0;
  for (let j = k + 1; j < n; j++) {
    const w = strat.forced[k]?.[j] ? 1 : rangeWidth(strat.call[k]?.[j]) / 100;
    one = one * (1 - w) + none * w;
    none *= 1 - w;
  }
  return 1 - none - one;
}

/** The solution with its ranges cut to real widths, and per opener whether it was far too wide (`off`) and the chance that two or more call (`crowd`). */

export function realStrategy(game: Pick<MultiGame, 'stacks' | 'ante' | 'bounty'>, strat: RunStrategy): RunStrategy & { off: boolean[]; crowd: number[] } {
  const { live, ante } = posts(game), share = Math.min(1, ante.reduce((a, x) => a + x, 0)), n = live.length, off = live.map(() => false), crowd = live.map(() => 0);
  const at = <T>(rows: ByAnte<T>, x: number, of: (v: T) => number): number =>
    share * between(rows.ante.map(([a, v]) => [a, of(v)] as const), x) + (1 - share) * between(rows.none.map(([a, v]) => [a, of(v)] as const), x);
  const same = (v: number) => v;
  const push: number[][] = [], call: number[][][] = [];
  const cut = (k: number, row: number[] | undefined, full: number, part: number, best: readonly number[]): number[] => {
    if (!row || full >= 100) return row as number[];
    const w = rangeWidth(row), cap = w + part * (full - w);
    if (w <= full) return row;
    if (w > cap + OFF) off[k] = true;
    return narrowed(row, cap, best);
  };
  for (let k = 0; k < strat.push.length; k++) {
    const rest = live.slice(k + 1), after = Math.min(7, rest.length);
    crowd[k] = after ? secondCaller(strat, k, n) : 0;
    const part = Math.min(1, (crowd[k] - SECOND_CALLER) / (SECOND_FULL - SECOND_CALLER));
    // a bounty to win: the chip widths do not hold, and the one-caller ranges are near the settled ones
    if (part <= 0 || game.bounty) { push.push(strat.push[k]); call.push(strat.call[k]); continue; }
    const eff = Math.min(live[k], Math.max(...rest));
    push.push(cut(k, strat.push[k], at(SHOVE, eff, (row) => row[after - 1]), part, SHOVE_ORDER));
    const shove = rangeWidth(push[k]), kept = shove / Math.max(1e-9, rangeWidth(strat.push[k]));
    call.push((strat.call[k] ?? []).map((row, j) => {
      if (j <= k || strat.forced[k]?.[j]) return row;
      const size = Math.min(live[k], live[j]), more = BLIND_PER_SHOVE * (shove - 30);
      const shorter = live[j] < SHORTER * live[k];
      const blind = (rows: ByAnte<number>) => (shorter && size <= TINY_BLIND ? 100 : Math.max(0.5 * shove, at(rows, size, same) + (rows === BB_CALL ? Math.max(0, more) : more)));
      const other = (shorter ? SHORT_CALL : at(CALL_OF_SHOVE, size, same) + LATER_CALLS * (j - k - 1)) * shove;
      // deep calls of a shove that was cut: they answered the wide one
      const deep = size >= DEEP ? kept * rangeWidth(row) : 100;
      return cut(k, row, Math.min(deep, j === n - 1 ? blind(BB_CALL) : j === n - 2 ? blind(SB_CALL) : other), part, CALL_ORDER);
    }));
  }
  return { push, call, forced: strat.forced, off, crowd };
}

/** From these chances of a second caller the one-caller EVs are wrong even where its ranges are not too wide: the players behind cost a caller more than they cost the shover. */
const CROWD = { shove: SECOND_FULL, call: 0.065 }, CROWD_TABLE = 0.12;
/** The decision needs more than one caller: a shove or the last call, or a call with players behind. */
export const needsMany = ({ off, crowd }: { off: readonly boolean[]; crowd: readonly number[] }, { action, hero, opener }: { action: 'open' | 'call'; hero: number; opener: number }): boolean =>
  off[opener] || crowd[opener] >= (action === 'call' && hero < off.length - 1 ? CROWD.call : CROWD.shove);
/** The same for all rows of an opener in the push/fold table. */
export const needsManyRows = ({ off, crowd }: { off: readonly boolean[]; crowd: readonly number[] }, k: number): boolean => off[k] || crowd[k] >= CROWD_TABLE;
