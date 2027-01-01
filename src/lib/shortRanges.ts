// Real widths of push/fold ranges with few bb (B-135). The solver has ONE caller at most: with 2-5bb behind, the first caller ends the
// action, so nearly every hand shoves and nearly every hand calls (3bb UTG: 90 %). With any number of callers UTG shoves about a third.
// The widths below come from a reference solution with any number of callers (equal stacks, chipEV, big blind ante of 1bb, 8 seats:
// qa/scripts/multicall-nash.mts). From 6bb on the two agree, and only a stack beside much shorter ones still comes out too wide. Where a
// second caller is rare anyway (bubble, satellite, blind against blind) the solution is right and stays as it is.
import { posts } from './chips';
import { HAND_CLASSES } from './hands';
import type { MultiGame } from './pushfoldMulti';
import type { RunStrategy } from './tourneyRun';

/** Shove widths (%) by stack (bb) and players still to act, 1 (small blind) to 7 (first of eight). */
const SHOVE: readonly (readonly [number, readonly number[]])[] = [
  [2, [95, 62, 53, 47, 42, 39, 36]], [3, [93, 55, 47, 41, 38, 35, 32]], [4, [85, 53, 44, 39, 35, 32, 29]], [5, [83, 52, 43, 38, 34, 31, 28]],
  // the one-caller solution itself, with room for the seats that really may shove wider beside short stacks
  [6, [100, 66, 55, 46, 42, 37, 34]], [10, [100, 56, 43, 36, 30, 24, 21]], [14, [100, 50, 37, 30, 24, 19, 16]],
];
/** Call widths (%) of the blinds against a shove of that size by a seat that shoves 30 %; they call more against a wider one. The other seats call a little less than the shover shoves. */
const SB_CALL: readonly (readonly [number, number])[] = [[2, 74], [3, 54], [4, 44], [5, 37], [6, 100]];
const BB_CALL: readonly (readonly [number, number])[] = [[2, 100], [3, 96], [4, 89], [5, 68], [6, 100]];
const BLIND_PER_SHOVE = 0.45, CALL_OF_SHOVE = 0.85;
/** A seat much shorter than the shover risks less for the same dead money. */
const SHORT_CALL = 1.1, SHORTER = 0.7;
/** Below this chance that two or more call, one caller is the whole story (near the money, the small blind against the big blind): nothing is cut. From there the cut grows to its full size at `SECOND_FULL`. */
const SECOND_CALLER = 0.1, SECOND_FULL = 0.35;
/** A blind this short (bb) against a much bigger shover calls for the price: the solution is right. */
const TINY_BLIND = 3;
/** The solution is this much wider (points of %) than real play: no grade may rest on it. */
const OFF = 5;

const between = (rows: readonly (readonly [number, number])[], x: number): number => {
  const i = rows.findIndex(([at]) => x <= at);
  if (i === 0) return rows[0][1];
  if (i < 0) return rows[rows.length - 1][1];
  const [a, u] = rows[i - 1], [b, v] = rows[i];
  return u + ((v - u) * (x - a)) / (b - a);
};
export const rangeWidth = (row: readonly number[] | undefined): number => (100 * HAND_CLASSES.reduce((a, h, i) => a + (row?.[i] ?? 0) * h.combos.length, 0)) / 1326;

/** All hands by their equity all-in against two hands of the best third (qa/scripts/short-order.mts). */
const ALLIN_ORDER = (
  'AA KK QQ JJ TT AKs AKo AQs 99 AJs AQo 88 ATs 77 AJo KQs A9s 66 ATo KJs KQo A8s 55 QJs KTs A7s KJo QTs JTs 44 A9o A6s K9s A4s A5s 33 T9s J9s T8s Q9s ' +
  'QJo KTo 98s A8o 87s A3s 97s K8s Q8s QTo J8s JTo K7s 76s 65s 22 A7o A2s K6s T7s 86s 75s K9o 54s 96s J7s Q7s K5s A6o Q6s K4s 85s T9o 64s J9o A5o Q9o J6s ' +
  'T6s Q5s K2s K3s 74s 95s T8o 87o A4o J5s Q4s 53s 98o 84s Q3s Q2s 63s K8o 43s A3o Q8o J4s J8o T4s 52s 76o 65o 97o T5s 86o J3s K7o 42s J7o A2o 62s J2s ' +
  'K6o 94s T3s 54o K5o 64o 73s 75o T7o T2s 96o 32s 82s Q7o Q6o 83s 93s 92s 85o K4o T6o 72s J6o Q4o 74o 53o K3o 95o Q5o J5o K2o T5o Q3o Q2o J4o 52o 43o ' +
  '63o J3o T4o 84o 42o J2o 94o 73o T3o 93o 62o T2o 82o 83o 92o 32o 72o'
).split(' ').map((l) => HAND_CLASSES.findIndex((h) => h.label === l));
/** The best hands of a range up to `cap` % of all hands. */
function narrowed(row: readonly number[], cap: number): number[] {
  const out = [...row];
  let room = (cap / 100) * 1326;
  for (const h of ALLIN_ORDER) {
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

/** The solution with its ranges cut to real widths, and per opener whether it was far too wide (`off`). */
export function realStrategy(game: Pick<MultiGame, 'stacks' | 'ante'>, strat: RunStrategy): RunStrategy & { off: boolean[] } {
  const { live } = posts(game), n = live.length, off = live.map(() => false);
  const push: number[][] = [], call: number[][][] = [];
  const cut = (k: number, row: number[] | undefined, full: number, part: number): number[] => {
    if (!row || full >= 100) return row as number[];
    const w = rangeWidth(row), cap = w + part * (full - w);
    if (w <= full) return row;
    if (w > cap + OFF) off[k] = true;
    return narrowed(row, cap);
  };
  for (let k = 0; k < n; k++) {
    const rest = live.slice(k + 1), after = Math.min(7, rest.length);
    const part = after ? Math.min(1, (secondCaller(strat, k, n) - SECOND_CALLER) / (SECOND_FULL - SECOND_CALLER)) : 0;
    if (part <= 0) { push.push(strat.push[k]); call.push(strat.call[k]); continue; }
    const eff = Math.min(live[k], Math.max(...rest));
    push.push(cut(k, strat.push[k], between(SHOVE.map(([at, row]) => [at, row[after - 1]] as const), eff), part));
    const shove = rangeWidth(push[k]);
    call.push((strat.call[k] ?? []).map((row, j) => {
      if (j <= k || strat.forced[k]?.[j]) return row;
      const size = Math.min(live[k], live[j]), more = BLIND_PER_SHOVE * (shove - 30);
      const shorter = live[j] < SHORTER * live[k];
      const blind = (rows: typeof SB_CALL) => (shorter && size <= TINY_BLIND ? 100 : Math.max(0.5 * shove, between(rows, size) + (size < 6 ? (rows === BB_CALL ? Math.max(0, more) : more) : 0)));
      return cut(k, row, j === n - 1 ? blind(BB_CALL) : j === n - 2 ? blind(SB_CALL) : size <= 6 ? (shorter ? SHORT_CALL : CALL_OF_SHOVE) * shove : 100, part);
    }));
  }
  return { push, call, forced: strat.forced, off };
}
