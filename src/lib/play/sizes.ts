// Bets of the player's own size (realism round 3, docs/BOTS.md). Turn and river are solved again with the size added; the flop is
// solved ahead, so there the bot answers one of the two solved sizes around it, and to a bigger bet than all of them with fewer hands. Pure.
import type { PostflopNode } from '../postflop/postflop';
import type { SizeRange } from './playHand';

/** From this share of the stack a bet is all-in. */
export const ALLIN_FROM = 0.95;
export const round1 = (x: number): number => Math.round(10 * x) / 10;

/**
 * What a player may bet or raise to: at least 1bb, a raise at least by as much as the bet or raise before it. `mine`, `facing`: what
 * each has bet on the street; `pot`: with those bets; `behind`: the shorter stack at the start of the street. null: only all-in is left.
 */
export function ownSize(mine: number, facing: number, pot: number, behind: number): SizeRange | null {
  const min = round1(facing > 0 ? facing + Math.max(1, facing - mine) : 1);
  return min < ALLIN_FROM * behind ? { kind: facing > 0 ? 'raise' : 'bet', min, max: behind, base: { level: facing, pot: pot + facing - mine } } : null;
}

/** Share of the pot (for a raise: after a call) of a bet to `to` at a solved node; `pot`: at the start of the street. */
export function shareAt(x: readonly [number, number], player: 0 | 1, pot: number, to: number): number {
  const other = x[1 - player];
  return (to - other) / (pot + 2 * other);
}

/**
 * The solved size a size of the player's own is answered as: one of its two neighbours, drawn by the pseudo-harmonic rule (Ganzfried and
 * Sandholm 2013), which keeps the bot from being fooled by odd sizes. Below the smallest one the lower neighbour is no bet at all:
 * `passive`, the bot does not fold. null: nothing to compare with.
 */
export function closestSize(n: PostflopNode & { type: 'decision' }, pot: number, share: number, rand: () => number): { action: number; passive: boolean; over?: { share: number; solved: number } } | null {
  const sizes = n.actions.flatMap((a, action) => (['bet', 'raise', 'allin'].includes(a.kind) && a.to > n.x[1 - n.player] + 1e-9 ? [{ action, at: shareAt(n.x, n.player, pot, a.to) }] : [])).sort((a, b) => a.at - b.at);
  if (!sizes.length) return null;
  const i = sizes.findIndex((s) => s.at >= share);
  if (i < 0) { const top = sizes[sizes.length - 1]; return { action: top.action, passive: false, over: { share, solved: top.at } }; }
  const low = i ? sizes[i - 1].at : 0, high = sizes[i].at;
  const lower = rand() < ((high - share) * (1 + low)) / ((high - low) * (1 + share));
  return lower && i ? { action: sizes[i - 1].action, passive: false } : { action: sizes[i].action, passive: lower };
}

/**
 * The strategy ([action][hand]) at a node that answers a bet of `solved` pots, facing one of `share` pots: the part of the range that goes on
 * shrinks as pot / (pot + bet) does, so a bluff of any size wins about as often as it needs to; the hands with the most equity stay.
 * `fold`, `call`: indexes of these actions.
 */
export function facingMore(strategy: Float64Array, reach: Float64Array, equity: readonly number[], fold: number, call: number, over: { share: number; solved: number }): Float64Array {
  const nh = reach.length, out = strategy.slice(), stays = (h: number) => 1 - strategy[fold * nh + h];
  let left = 0;
  for (let h = 0; h < nh; h++) left += reach[h] * stays(h);
  left *= (1 + over.solved) / (1 + over.share);
  const order = Array.from({ length: nh }, (_, h) => h).sort((a, b) => equity[b] - equity[a]);
  for (const h of order) {
    const keep = reach[h] > 0 ? Math.min(1, left / reach[h]) : left > 0 ? 1 : 0, was = stays(h);
    left = Math.max(0, left - reach[h] * keep);
    for (let a = 0; a * nh < strategy.length; a++) out[a * nh + h] = a === fold ? 1 - keep : was > 1e-6 ? (strategy[a * nh + h] / was) * keep : a === call ? keep : 0;
  }
  return out;
}
