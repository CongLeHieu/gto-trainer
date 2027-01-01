// Preflop ICM sub-games (B-44b, docs/PREFLOP.md §9.5): opener k's sub-game solved with ICM payoffs on demand.
// The payoffs are the push/fold engine's (pushfoldMulti gameUtility: ICM equity of the final stacks, prize pool share per
// bb → bb-equivalents). A sub-game's fold value is the value of the next one, so the solve needs every later opener's
// strategy. With at most PF_ICM_FULL_CHAIN_MAX later openers they are ICM-solved too (full backward chain, exact within
// the model; QA B-44b P-2); otherwise they play their chipEV strategies (shipped grid), evaluated under ICM payoffs — a
// documented approximation (later openers too loose under ICM → the opener's fold value slightly high → his ICM range
// slightly too tight) that keeps one request to one solve.
import type { TieEquityMatrix } from './chips';
import { CHIP_EV_PAYOFF, preflopSeatValues, preflopWalkValue, PreflopGame, PreflopPayoff, PreflopProfile } from './preflop';
import { bountyPayoff, gameFromSettings, gameUtility, MultiGame } from './pushfoldMulti';
import { allSeated, allSeatedMsg, TournamentSettings } from './tournament';

export type PreflopIcmPayoff = PreflopPayoff & { chipValue: number };

/** ICM payoffs of a push/fold game whose stacks are the preflop game's, in bb-equivalents (non-linear). */
export function preflopIcmPayoff(icm: MultiGame): PreflopIcmPayoff {
  const u = gameUtility(icm);
  const { bounty } = icm;
  return {
    util: u.util, linear: icm.mode === 'chipEV' && !bounty, chipValue: u.chipValue, icm: icm.mode !== 'chipEV',
    ...(bounty ? { bounty: (loser: number) => bountyPayoff(icm, bounty.units[loser]) / u.chipValue } : {}),
  };
}

/** Why an ICM game does not fit the preflop game (Vietnamese; empty = fits): same seats, stacks and antes. */
export function preflopIcmGameErrors(g: PreflopGame, icm: MultiGame): string[] {
  const err: string[] = [];
  if (icm.stacks.length !== g.n || icm.stacks.some((s, p) => Math.abs(s - (g.stacks?.[p] ?? g.stackBb)) > 1e-9)) err.push('ICM: stack ở bàn phải đều bằng stack đang xem');
  if (icm.ante.type !== g.ante.type || Math.abs(icm.ante.amount - g.ante.amount) > 1e-9) err.push('ICM: ante khác thiết lập');
  return err;
}

/** Later openers (after the hero) solved with ICM payoffs, the full backward chain, up to this many (QA B-44b P-2). */
export const PF_ICM_FULL_CHAIN_MAX = 2;

/**
 * Whether opener k's ICM request solves the later openers with ICM payoffs (at most PF_ICM_FULL_CHAIN_MAX of them: one
 * or two of the smallest sub-games, ≈ +0.2–1.5 s) instead of using their chipEV strategies. Monotone: if k qualifies,
 * every later opener does, so their own ICM answers are the chain.
 */
export const preflopIcmFullChain = (n: number, k: number) => n - 2 - k <= PF_ICM_FULL_CHAIN_MAX;

/**
 * The later openers whose profile preflopFoldValue needs for opener k, given the fold values already in `memo`
 * (memo.get(j) = opener j's fold value): k + 1 … up to the first cached fold value (or n − 2).
 */
export function preflopFoldChainNeed(n: number, k: number, memo?: ReadonlyMap<number, Float64Array>): number[] {
  const need: number[] = [];
  for (let j = k; j < n - 2 && !memo?.has(j); j++) need.push(j + 1);
  return need;
}

/**
 * The value per seat of the sub-game "folded to k + 1" (opener k's fold value) under `payoff`, from the BB walk back
 * through openers n − 2 … k + 1 played with `later(k')` (their profiles in the n-seat game). chipEV payoffs give the
 * stacks after everyone folds (the solver's default), so the chain is exact there. `memo` (QA B-44b R-3): fold values
 * by opener for the same game, payoffs and later profiles — the chain starts at the deepest cached one and stores
 * every value it computes, so later requests at the same table reuse it.
 */
export function preflopFoldValue(
  m: TieEquityMatrix, g: PreflopGame, k: number, later: (k: number) => PreflopProfile, payoff: PreflopPayoff = CHIP_EV_PAYOFF,
  memo?: Map<number, Float64Array>,
): Float64Array {
  const need = preflopFoldChainNeed(g.n, k, memo);
  const top = k + need.length; // memo has `top`, or top = n − 2 (the BB walk)
  let v = memo?.get(top) ?? preflopWalkValue(g, payoff);
  memo?.set(top, v);
  for (let j = top; j > k; j--) {
    v = preflopSeatValues(m, g, j, later(j), { payoff, foldValue: v });
    memo?.set(j - 1, v);
  }
  return v;
}

/** What a preflop answer pays besides chips: ICM, the bounties of a PKO / KO, or both. */
export interface PreflopModel { icm: boolean; bounty: boolean }
export const preflopModelName = (x: PreflopModel): string => (x.icm ? (x.bounty ? 'ICM + bounty' : 'ICM') : x.bounty ? 'chipEV + bounty' : 'chipEV');

/**
 * The same game without the bounty of this hand, which the caller adds where it is won (unevenStacks.ts withBounty); under ICM the bounties still to
 * be won stay in the value of the chips (`later`), as in push/fold (QA realism-10 R-1).
 */
export const laterBountiesOnly = ({ bounty, ...rest }: MultiGame): MultiGame => (bounty?.later ? { ...rest, bounty: { ...bounty, buyIn: 0 } } : rest);

/**
 * The payoff game of the settings for the preflop Study (payouts, players left, the field: as push/fold ICM), or why it
 * does not apply (Vietnamese). At a uniform `stackBb`, or with `perSeat` the stacks of the settings; only those can have
 * bounties (with equal stacks everyone covers everyone; stackChoice).
 */
export function preflopIcmGame(s: TournamentSettings, stackBb: number, perSeat = false, model: PreflopModel = { icm: true, bounty: false }): { game: MultiGame } | { reason: string } {
  if (model.icm && allSeated(s)) return { reason: allSeatedMsg(s) };
  const r = gameFromSettings(s, { mode: model.icm ? 'icm' : 'chipEV', stackSource: perSeat ? 'settings' : 'uniform', uniformBb: stackBb, pko: perSeat && model.bounty });
  return r.errors.length ? { reason: r.errors.join('; ') } : { game: r.game };
}
