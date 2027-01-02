// Who calls a shove when somebody called before (the one-caller solution has no answer): the tournament run (tourneyRun.ts) and the
// push/fold reports of short stacks (manyCallers.ts) play by the same rules.
import { HAND_CLASSES } from './hands';

/** The solver strategies the hand needs (worker 'run' request; MultiPushFoldResult's push / call / forced). */
export interface RunStrategy { push: number[][]; call: number[][][]; forced: boolean[][] }

/** Hands a villain plays behind a shove and a call when the price is not cheap. */
const PREMIUM = new Set(['AA', 'KK', 'QQ', 'AKs', 'AKo']);
/** Price (share of the pot he must pay) up to which a villain also overcalls with every hand he would call one shove with. */
const CHEAP_OVERCALL = 0.25;
/** The same on chips alone behind one caller: the second call of a shove of 5bb or less (qa/scripts/multicall-nash.mts: as wide as the first one). */
const CHEAP_SECOND = 0.29;
/** The same behind an all-in over the shove: only the rest of a short stack, or a small part of a pot with three players. */
const CHEAP_BEHIND_OVER = 0.15;
/** What earns behind an all-in with any pair or ace over the shove, on chips and with prize money (played out: qa/reports/realism-14, P-2). */
const DEFEND = new Set('AA KK QQ JJ TT 99 88 77 66 AKs AQs AJs ATs A9s AKo AQo AJo KQs'.split(' ')), DEFEND_ICM = new Set('AA KK QQ JJ TT AKs AKo'.split(' '));
/** The same once somebody has called that all-in too. */
const DEFEND_CALLED = new Set([...DEFEND].filter((x) => !['66', 'A9s', 'AJo'].includes(x))), DEFEND_CALLED_ICM = new Set(['AA', 'KK']);
const defenders = (over: 'first' | 'later' | null, icm: boolean, called: boolean): Set<string> => {
  if (over && called && icm) return DEFEND_CALLED_ICM;
  return over !== 'first' ? PREMIUM : called ? DEFEND_CALLED : icm ? DEFEND_ICM : DEFEND;
};
const TEN = 8, FIVE = 3, NINE = 7;
/** Hands that still win enough against two ranges: pairs from 55, two cards from the ten up, A9s (measured with overcall.ts, qa/scripts/r4-overcall.mts). */
const standsUp = (cls: number): boolean => {
  const { label, combos: [[a, b]] } = HAND_CLASSES[cls], lo = Math.min(a >> 2, b >> 2);
  return lo >= TEN || (label.length === 2 ? lo >= FIVE : label === 'A9s' && lo === NINE);
};
/**
 * The rule for villains behind a shove and a call: `freq` = the solver's call frequency against the shove alone. `wide`: on chips
 * alone with one caller so far; with more callers, or under ICM, only the premium hands make money. `u` above 1: he has folded.
 * `over`: somebody went all-in over the shove, right behind it (`first`: any pair or ace) or behind a caller (premium hands): a price that is good
 * against the shove alone is not. `called`: and another player has called that all-in.
 */
export const overcallOk = (cls: number, freq: number, u: number, price: number, wide = false, over: 'first' | 'later' | null = null, icm = false, called = false): boolean =>
  price <= (over ? CHEAP_BEHIND_OVER : wide ? CHEAP_SECOND : CHEAP_OVERCALL) ? u < freq : u <= 1 && freq >= 0.5 && (defenders(over, icm, called).has(HAND_CLASSES[cls].label) || (wide && standsUp(cls)));

/**
 * A villain who goes in behind a short shove with chips and players behind him goes all-in over it with pairs and aces, to be alone against
 * the shover; hands that like company (KQ, JTs) just call. A simple rule: under 0.08bb a hand worse than the best choice (`qa/scripts/over-or-call.mts`). Behind a caller: with the premium hands.
 */
export const goesOver = (cls: number, behindCaller: boolean): boolean => {
  const { label } = HAND_CLASSES[cls];
  return (label.length === 2 || label[0] === 'A') && (!behindCaller || PREMIUM.has(label));
};

/**
 * How often villain `j` calls the shove with his class. A blind between them that is all-in on its post has always called first, so the
 * solution never comes to `j` there and holds no range for him (realism 4, R-1): the range of an earlier seat facing the same shove, or
 * the hands that stand up in a big pot.
 */
export function callFreq(strat: RunStrategy, shover: number, j: number, cls: number, price: number): number {
  const forced = strat.forced[shover] ?? [], own = strat.call[shover]?.[j]?.[cls] ?? 0;
  const first = forced.findIndex((x, i) => x && i > shover);
  if (first < 0 || first >= j) return own;
  if (price <= CHEAP_OVERCALL) return 1;
  const near = first - 1 > shover ? strat.call[shover]?.[first - 1]?.[cls] : undefined;
  return near ?? (standsUp(cls) ? 1 : 0);
}
