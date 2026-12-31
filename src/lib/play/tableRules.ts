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
  /** The last bet is (as good as) all-in for him: no small raise is left. */
  commits: boolean;
  /** Nobody acts behind him and he has a blind in (BB). */
  closes: boolean;
}
/** What the whole range does before the flop, by class. */
export function preRule({ raises, callers, price, commits, closes }: PreRule): (cls: number) => RuleKind {
  if (raises === 0) return (h) => (PRE_RANK[h] < 0.1 ? 'raise' : PRE_RANK[h] < (closes ? 1 : 0.28) ? 'call' : 'fold');
  const raise = raises === 1 ? Math.max(0.02, 0.045 - 0.01 * callers) : raises === 2 ? 0.02 : 0.012;
  const call = commits
    ? Math.max(0.02, (raises === 1 ? 0.24 : 0.1) - 0.3 * Math.max(0, price - 0.2) - 0.02 * callers)
    : Math.max(raise, raises === 1 ? (closes ? 0.75 : 0.3) - (closes ? 1.5 : 0.6) * price : 0.14 - 0.25 * price);
  return (h) => (PRE_RANK[h] < raise ? (commits ? 'call' : raises === 1 ? 'raise' : 'allin') : PRE_RANK[h] < call ? 'call' : 'fold');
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

export type PostRuleKind = 'passive' | 'call' | 'aggressive';
/**
 * How often a hand folds or checks / calls / bets or raises against `others` opponents. `price`: the share of the pot he must pay
 * (0: nobody has bet).
 */
export function postRule(rank: number, draw: boolean, others: number, price: number, canRaise: boolean): Record<PostRuleKind, number> {
  if (price <= 0) {
    const bet = rank > 0.84 + 0.03 * others ? 0.75 : draw ? 0.3 : rank < 0.3 && others < 3 ? 0.06 : 0;
    return canRaise ? { passive: 1 - bet, call: 0, aggressive: bet } : { passive: 1, call: 0, aggressive: 0 };
  }
  const need = Math.min(0.95, 0.5 + 0.8 * price + 0.05 * (others - 1));
  if (canRaise && rank > 0.965) return { passive: 0, call: 0.45, aggressive: 0.55 };
  if (rank > need || (draw && price < 0.32)) return { passive: 0, call: 1, aggressive: 0 };
  return { passive: 1, call: 0, aggressive: 0 };
}
