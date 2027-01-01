// Fold or call when the call ends the betting (R-3b, docs/TRAINER.md §7.1): the hand's share of the pot against the equity the call needs, on
// chips or near the money on prizes (ICM). Used where the streets have no solution of their own to grade by. Pure.
import { evaluate } from '../evaluator';
import { comboIndex } from '../postflop/postflop';

/** A call that closes the betting. `behind`, `paid`: every seat's chips now; `rivals`: who is left in the pot with him. */
export interface CallSpot { hero: number; rivals: readonly number[]; behind: readonly number[]; paid: readonly number[]; antes: number; call: number }

/** What the call wins and costs, in the units of `util` (bb on chips, bb-equivalents of the prizes near the money). */
export interface CallPrice { /** Share of the pot he needs (0..1). */ need: number; /** Winning against losing. */ swing: number }

/** `util`: the hero's worth of every seat's stack after the hand. When he does not win, each rival is as likely to take the pot (one of them does, they never split it). */
export function callPrice({ hero, rivals, behind, paid, antes, call }: CallSpot, util: (final: number[]) => number): CallPrice {
  const top = paid[hero] + call, pot = antes + paid.reduce((a, x) => a + Math.min(x, top), 0);
  const end = (calls: boolean, winner: number) => util(behind.map((x, p) => {
    const left = x + Math.max(0, paid[p] - top); // what nobody can call comes back
    if (p === hero) return left - (calls ? call : 0) + (winner === p ? pot + call : 0);
    return left + (winner === p ? pot + (calls ? call : 0) : 0);
  }));
  const lost = (calls: boolean) => rivals.reduce((a, q) => a + end(calls, q), 0) / rivals.length;
  const fold = lost(false), win = end(true, hero), lose = lost(true);
  return { need: (fold - lose) / (win - lose), swing: win - lose };
}

/** Runouts tried when cards are still to come and the call is an all-in. */
const RUNOUTS = 150;

/** The hero's share of the pot against the ranges (1326 weights each) on this board; ties count half; NaN: a range is empty here. Cards the rivals block from each other are left out. */
export function shareAgainst(cards: readonly [number, number], board: readonly number[], ranges: readonly ArrayLike<number>[], rand: () => number): number {
  const used = new Set([...cards, ...board]), deck = Array.from({ length: 52 }, (_, c) => c).filter((c) => !used.has(c));
  const need = 5 - board.length, runs: number[][] = [];
  if (need <= 1) for (const c of need ? deck : [-1]) runs.push(need ? [c] : []);
  else for (let i = 0; i < RUNOUTS; i++) {
    const a = Math.floor(rand() * deck.length), b = (a + 1 + Math.floor(rand() * (deck.length - 1))) % deck.length;
    runs.push([deck[a], deck[b]]);
  }
  let sum = 0, weight = 0;
  for (const run of runs) {
    const full = [...board, ...run], mine = evaluate([...cards, ...full]), live = deck.filter((c) => !run.includes(c));
    const won = ranges.map(() => 0), all = ranges.map(() => 0);
    for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
      const at = comboIndex(live[i], live[j]);
      let score = -1;
      for (let r = 0; r < ranges.length; r++) {
        const w = ranges[r][at];
        if (!(w > 0)) continue;
        if (score < 0) score = evaluate([live[i], live[j], ...full]);
        all[r] += w;
        won[r] += mine > score ? w : mine === score ? w / 2 : 0;
      }
    }
    sum += won.reduce((p, x) => p * x, 1);
    weight += all.reduce((p, x) => p * x, 1); // a card to come also says what they cannot hold
  }
  return sum / weight;
}
