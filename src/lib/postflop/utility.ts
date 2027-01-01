// What a postflop result is worth when chips are not money (docs/POSTFLOP.md "ICM after the flop"): the prizes, and a bounty for the
// player who busts the other. The solver reads it from a table (PostflopConfig.utility). Pure.

/** Worth of a result of each player, [OOP, IP]. A result: chips won since the first street solved, the pot belonging to nobody, -stack..pot + stack. */
export interface ResultWorth {
  /** Evenly spaced results from -stack to pot + stack. */
  table: Float64Array;
  /** Losing the whole effective stack, winning the opponent's. */
  ends: [number, number];
}

/** A table's utility of final stacks (pushfoldMulti.ts gameUtility); `winner` / `loser`: who busted whom, for the bounty. */
export type TableUtility = (final: readonly number[], winner?: number, loser?: number) => ArrayLike<number>;

/** Results in a table: the worth bends slowly, so between two of them a straight line is exact to about 0.01bb. */
const POINTS = 49;
/** A hair inside the ends: nobody is out there, so no bounty is won. */
const INSIDE = 1e-3;

/**
 * The worth of every result between two players, in the units of `util`, with 0 for a player who gives up now. `behind`: every seat's
 * stack at the start of the street, without the pot; `seats`: who is OOP and who is IP.
 */
export function resultWorth(o: { pot: number; stack: number; behind: readonly number[]; seats: readonly [number, number]; util: TableUtility }): [ResultWorth, ResultWorth] {
  const { pot, stack, behind, seats, util } = o, [a, b] = seats;
  /** Utilities when OOP's result is `r`. */
  const at = (r: number, winner = -1, loser = -1) => {
    const final = behind.slice();
    final[a] = Math.max(0, behind[a] + r);
    final[b] = Math.max(0, behind[b] + pot - r);
    return util(final, winner, loser);
  };
  const lo = at(-stack, b, a), hi = at(pot + stack, a, b), steps = Array.from({ length: POINTS }, (_, i) => {
    const r = ((pot + 2 * stack) * i) / (POINTS - 1) - stack;
    return at(Math.min(pot + stack - INSIDE, Math.max(INSIDE - stack, r)));
  });
  return ([0, 1] as const).map((p): ResultWorth => {
    // giving up now: OOP's result is 0, or IP's is, which leaves OOP the pot
    const q = seats[p], zero = at(p === 0 ? 0 : pot)[q], mine = p === 0 ? steps : steps.slice().reverse();
    return { table: Float64Array.from(mine, (u) => u[q] - zero), ends: p === 0 ? [lo[q] - zero, hi[q] - zero] : [hi[q] - zero, lo[q] - zero] };
  }) as [ResultWorth, ResultWorth];
}
