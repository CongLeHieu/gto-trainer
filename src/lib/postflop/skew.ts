// Deliberately flawed play (T-11b, docs/BOTS.md): a solved strategy with probability moved from one action to another, by
// share and by hand strength. The bot plays from `skewStrategy`; the best exploit comes from the solver, which applies the
// same rule on every later street (crates/postflop/src/skew.rs). tests/skew.test.ts keeps the two equal. Pure.
import type { ActionKind, Street } from './postflop';

/** The change on one street. Equities are against the opponent's whole range at the start of the street; all values 0..1. */
export interface StreetSkew {
  /** Hands below this equity are weak. */
  weak: number;
  /** Weak hands: share of the checks that become a bet (the middle size). */
  bluff: number;
  /** Weak hands: share of the folds that become a raise (the smallest one; nothing where the tree has no raise). */
  raise: number;
  /** Share of the folds that become a call, for hands with at least `callMin` equity. */
  call: number;
  callMin: number;
  /** Share of the calls that become a fold, for hands below `foldMax` equity. */
  fold: number;
  foldMax: number;
  /** Share of the raises (all-in included) that become a call. */
  soften: number;
  /** A fold becomes a call only with at least `callPrice` times the equity the call needs (`price`): the bigger the bet, the better the hand. */
  callPrice: number;
  /** Weak hands: share of the bets (all-in included) that become a check. */
  hold: number;
}
export type StreetSkews = Partial<Record<Street, Partial<StreetSkew>>>;
/** A player of a solve and how it deviates from its solved strategy. */
export interface PlayerSkew { player: 0 | 1; skew: StreetSkews }

const FIELDS = ['weak', 'bluff', 'raise', 'call', 'callMin', 'fold', 'foldMax', 'soften', 'callPrice', 'hold'] as const satisfies readonly (keyof StreetSkew)[];
const ORDER = ['flop', 'turn', 'river'] as const satisfies readonly Street[];

/** The solver's flat layout (`Skew::parse`). */
export const encodeSkew = (s: StreetSkews): Float64Array => Float64Array.from(ORDER.flatMap((street) => FIELDS.map((f) => s[street]?.[f] ?? 0)));

/**
 * The change where OOP may lead into the last aggressor (a donk bet): no extra bluffs there. A bot that bets its weak hands too
 * often does so when it has the lead or was checked to; leading them all would leave it no weak hand to check.
 * The solver's own trees have such a decision at most at the root, whose range comes from `skewStrategy` (never from skew.rs).
 */
export const skewLead = (k: Partial<StreetSkew> | undefined): Partial<StreetSkew> | undefined => k && { ...k, bluff: 0 };

/** What a call pays as a share of the pot with it: the equity it needs. `x`: each player's chips since the street's start pot `pot`. */
export const priceAt = (pot: number, x: readonly [number, number], player: 0 | 1): number => { const call = Math.max(0, x[1 - player] - x[player]); return call / (pot + x[0] + x[1] + call); };

/** `strategy` ([action][hand], rows per hand summing to 1) played with the change `k`; `equity` per hand, `price`: priceAt. */
export function skewStrategy(k: Partial<StreetSkew> | undefined, kinds: readonly ActionKind[], equity: ArrayLike<number>, strategy: Float64Array, price: number): Float64Array {
  if (!k) return strategy;
  const { weak = 0, bluff = 0, raise = 0, call = 0, callMin = 0, fold = 0, foldMax = 0, soften = 0, callPrice = 0, hold = 0 } = k;
  const out = strategy.slice(), nh = equity.length;
  const f = kinds.indexOf('fold');
  if (f < 0) {
    const check = kinds.indexOf('check'), bets = kinds.flatMap((x, a) => (x === 'bet' ? [a] : []));
    const bet = bets.length ? bets[bets.length >> 1] : kinds.indexOf('allin');
    if (check < 0 || bet < 0) return out;
    for (let h = 0; h < nh; h++) {
      if (!(equity[h] < weak)) continue;
      const moved = bluff * out[check * nh + h];
      out[check * nh + h] -= moved;
      out[bet * nh + h] += moved;
      for (let a = 0; a < kinds.length; a++) {
        if (a === check) continue;
        const m = hold * out[a * nh + h];
        out[a * nh + h] -= m;
        out[check * nh + h] += m;
      }
    }
    return out;
  }
  const c = kinds.indexOf('call'), r = kinds.indexOf('raise');
  if (c < 0) return out;
  const least = Math.max(callMin, callPrice * price);
  for (let h = 0; h < nh; h++) {
    const folds = out[f * nh + h], calls = out[c * nh + h];
    const up = equity[h] < weak && r >= 0 ? raise * folds : 0;
    const on = equity[h] >= least ? call * folds : 0;
    const off = equity[h] < foldMax ? fold * calls : 0;
    let down = 0;
    for (let a = 0; a < kinds.length; a++) {
      if (a === f || a === c) continue;
      const m = soften * out[a * nh + h];
      out[a * nh + h] -= m;
      down += m;
    }
    out[f * nh + h] = folds - up - on + off;
    out[c * nh + h] = calls + on - off + down;
    if (r >= 0) out[r * nh + h] += up;
  }
  return out;
}
