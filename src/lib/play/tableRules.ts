// How villains play where no solution of ours exists: a fourth player in the pot, a limp outside the small blind, three or more
// players after the flop (docs/TRAINER.md §7.1). A rule of thumb over whole ranges, close to a sound regular; never used to grade. Pure.
import { evaluate } from '../evaluator';
import { HAND_CLASSES } from '../hands';
import { comboIndex, NUM_COMBOS } from '../postflop/postflop';

/** Share of the 1326 hands that are stronger before the flop, by class: Chen's points, a little more for suits and pairs in big pots. */
export const PRE_RANK: readonly number[] = (() => {
  const high = (r: number) => [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 6, 7, 8, 10][r];
  const points = HAND_CLASSES.map((c) => {
    if (c.type === 'pair') return Math.max(5, 2 * high(c.hi)) + (c.hi < 9 ? 1 : 0);
    const gap = c.hi - c.lo - 1;
    return high(c.hi) + (c.type === 'suited' ? 2.5 : 0) - [0, 1, 2, 4][Math.min(3, gap)] - (gap > 3 ? 1 : 0) + (gap < 2 && c.hi < 10 && c.hi > 2 ? 1 : 0) + (c.label.startsWith('AK') ? 1.5 : 0) + c.lo / 100;
  });
  const order = HAND_CLASSES.map((_, h) => h).sort((a, b) => points[b] - points[a]), out = new Array<number>(169).fill(0);
  let before = 0;
  for (const h of order) { out[h] = before / 1326; before += HAND_CLASSES[h].combos.length; }
  return out;
})();

export type RuleKind = 'fold' | 'call' | 'raise' | 'allin';
export interface PreRule {
  /** Raises and all-ins so far, players who called or limped, and the share of the pot he must pay. */
  raises: number; callers: number; price: number;
  /** A call would take a good part of his stack: he goes all-in or folds. */
  commits: boolean;
  /** The last raiser is all-in: his range is wider than that of a big raise. */
  jammed: boolean;
  /** Too short to see a flop: all-in or fold. */
  short: boolean;
  /** Nobody acts behind him and he has a blind in (BB). */
  closes: boolean;
}
/** What the whole range does before the flop, by class. The bigger the price, the fewer hands go on. */
export function preRule({ raises, callers, price, commits, jammed, short, closes }: PreRule): (cls: number) => RuleKind {
  if (raises === 0) return (h) => (PRE_RANK[h] < (short ? 0.14 : 0.1) ? (short ? 'allin' : 'raise') : closes || (!short && PRE_RANK[h] < 0.28) ? 'call' : 'fold');
  if (jammed) {
    const call = Math.max(0.02, (raises === 1 ? 0.24 : 0.1) - 0.3 * Math.max(0, price - 0.2) - 0.02 * callers);
    return (h) => (PRE_RANK[h] < call ? 'call' : 'fold');
  }
  const raise = raises === 1 ? Math.max(0.02, 0.045 - 0.01 * callers) : raises === 2 ? 0.02 : 0.012;
  const call = Math.max(raise, raises === 1 ? (closes ? 0.75 : 0.3) - (closes ? 1.5 : 0.6) * price : 0.14 - 0.25 * price);
  if (commits || short) return (h) => (PRE_RANK[h] < Math.min(call, 0.12) ? 'allin' : 'fold');
  return (h) => (PRE_RANK[h] < raise ? (raises === 1 ? 'raise' : 'allin') : PRE_RANK[h] < call ? 'call' : 'fold');
}

/** Strength of every two-card hand on a board: the share of all hands it beats (ties half), and whether it has a good draw. */
export function boardStrength(board: readonly number[]): { rank: Float64Array; draw: Uint8Array } {
  const rank = new Float64Array(NUM_COMBOS).fill(-1), draw = new Uint8Array(NUM_COMBOS), all: { i: number; s: number }[] = [];
  const suits = [0, 0, 0, 0], ranks = new Set(board.map((c) => c >> 2));
  for (const c of board) suits[c & 3]++;
  for (let a = 0; a < 52; a++) for (let b = a + 1; b < 52; b++) {
    if (board.includes(a) || board.includes(b)) continue;
    const i = comboIndex(a, b);
    all.push({ i, s: evaluate([a, b, ...board]) });
    if (board.length > 4) continue;
    const own = (s: number) => +((a & 3) === s) + +((b & 3) === s), flush = [0, 1, 2, 3].some((s) => own(s) > 0 && suits[s] + own(s) === 4);
    const has = new Set([...ranks, a >> 2, b >> 2]);
    let open = false;
    for (let lo = 0; lo < 9; lo++) open ||= [0, 1, 2, 3].every((x) => has.has(lo + x)) && [a >> 2, b >> 2].some((x) => x >= lo && x < lo + 4 && !ranks.has(x));
    if (flush || open) draw[i] = 1;
  }
  all.sort((x, y) => x.s - y.s);
  for (let i = 0; i < all.length;) {
    let j = i;
    while (j < all.length && all[j].s === all[i].s) j++;
    for (let x = i; x < j; x++) rank[all[x].i] = (i + j) / 2 / all.length;
    i = j;
  }
  return { rank, draw };
}

/** Where every hand stands in a player's own range on this board (0 weakest … 1 strongest), from `rank` and his weights. */
export function inRange(rank: ArrayLike<number>, weights: ArrayLike<number>): Float64Array {
  const at = Array.from({ length: NUM_COMBOS }, (_, i) => i).filter((i) => rank[i] >= 0 && weights[i] > 0).sort((x, y) => rank[x] - rank[y]);
  const all = at.reduce((a, i) => a + weights[i], 0), out = new Float64Array(NUM_COMBOS);
  let below = 0;
  for (let i = 0; i < at.length;) {
    let j = i, tie = 0;
    while (j < at.length && rank[at[j]] === rank[at[i]]) tie += weights[at[j++]];
    for (let x = i; x < j; x++) out[at[x]] = (below + tie / 2) / all;
    below += tie;
    i = j;
  }
  return out;
}

export type PostRuleKind = 'passive' | 'call' | 'aggressive';
export interface PostRule {
  /** The hand against all hands (boardStrength), and its place in his own range (inRange). */
  rank: number; place: number;
  draw: boolean;
  others: number;
  /** The share of the pot he must pay (0: nobody has bet). */
  price: number;
  canRaise: boolean;
  /** He raised last before the flop and it is the flop. */
  cbet: boolean;
  /** The last raiser still acts after him on the flop: he checks to him. */
  before?: boolean;
}
/**
 * How often a hand folds or checks / calls / bets or raises. Against a bet the players together go on as often as makes a bluff
 * break even (bet / (pot + bet) of the time all of them fold), each with the best part of his own range.
 */
export function postRule({ rank, place, draw, others, price, canRaise, cbet, before }: PostRule): Record<PostRuleKind, number> {
  const alone = others === 1;
  if (price <= 0) {
    if (before) return { passive: 1, call: 0, aggressive: 0 };
    const value = place > (alone ? 0.62 : 0.7 + 0.04 * others) && rank > 0.55;
    const bet = value ? 0.8 : draw ? (alone ? 0.6 : 0.35) : cbet ? (alone ? 0.55 : 0.2) : place < (alone ? 0.25 : 0.12) ? (alone ? 0.3 : 0.2) : 0;
    return canRaise ? { passive: 1 - bet, call: 0, aggressive: bet } : { passive: 1, call: 0, aggressive: 0 };
  }
  const folds = Math.min(0.95, (price / Math.max(0.05, 1 - price)) ** (1 / others));
  if (canRaise && place > 0.9 && rank > 0.9) return { passive: 0, call: 0.4, aggressive: 0.6 };
  if (place > folds || (draw && price < 0.34)) return { passive: 0, call: 1, aggressive: 0 };
  return { passive: 1, call: 0, aggressive: 0 };
}
