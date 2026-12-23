// Preflop ICM sub-games (B-44b, docs/PREFLOP.md §9.5): opener k's sub-game solved with ICM payoffs on demand.
// The payoffs are the push/fold engine's (pushfoldMulti gameUtility: ICM equity of the final stacks, prize pool share per
// bb → bb-equivalents). A sub-game's fold value is the value of the next one, so the solve needs every later opener's
// strategy: they are the chipEV strategies (shipped grid), evaluated under ICM payoffs — a documented approximation
// (later openers do not adapt to ICM) that keeps one request to one solve instead of a full backward ICM chain.
import type { TieEquityMatrix } from './chips';
import { CHIP_EV_PAYOFF, preflopSeatValues, preflopWalkValue, PreflopGame, PreflopPayoff, PreflopProfile } from './preflop';
import { gameFromSettings, gameUtility, MultiGame } from './pushfoldMulti';
import { allSeated, allSeatedMsg, TournamentSettings } from './tournament';

export type PreflopIcmPayoff = PreflopPayoff & { chipValue: number; approx: () => boolean };

/** ICM payoffs of a push/fold game whose stacks are the preflop game's, in bb-equivalents (non-linear). */
export function preflopIcmPayoff(icm: MultiGame): PreflopIcmPayoff {
  const u = gameUtility(icm);
  return { util: u.util, linear: icm.mode === 'chipEV' && !icm.bounty, chipValue: u.chipValue, approx: u.approx };
}

/** Why an ICM game does not fit the preflop game (Vietnamese; empty = fits): same seats, every stack = stackBb, same antes. */
export function preflopIcmGameErrors(g: PreflopGame, icm: MultiGame): string[] {
  const err: string[] = [];
  if (icm.stacks.length !== g.n || icm.stacks.some((s) => Math.abs(s - g.stackBb) > 1e-9)) err.push('ICM: stack ở bàn phải đều bằng stack đang xem');
  if (icm.ante.type !== g.ante.type || Math.abs(icm.ante.amount - g.ante.amount) > 1e-9) err.push('ICM: ante khác thiết lập');
  return err;
}

/**
 * The value per seat of the sub-game "folded to k + 1" (opener k's fold value) under `payoff`, from the BB walk back
 * through openers n − 2 … k + 1 played with `later(k')` (their profiles in the n-seat game). chipEV payoffs give the
 * stacks after everyone folds (the solver's default), so the chain is exact there.
 */
export function preflopFoldValue(
  m: TieEquityMatrix, g: PreflopGame, k: number, later: (k: number) => PreflopProfile, payoff: PreflopPayoff = CHIP_EV_PAYOFF,
): Float64Array {
  let v = preflopWalkValue(g, payoff);
  for (let j = g.n - 2; j > k; j--) v = preflopSeatValues(m, g, j, later(j), { payoff, foldValue: v });
  return v;
}

/**
 * The ICM game of the settings for the preflop Study at a uniform stack (payouts, players left, the field: as push/fold
 * ICM), or why ICM does not apply (Vietnamese). Bounties are not modelled: with uniform stacks PKO is off (stackChoice).
 */
export function preflopIcmGame(s: TournamentSettings, stackBb: number): { game: MultiGame } | { reason: string } {
  if (allSeated(s)) return { reason: allSeatedMsg(s) };
  const r = gameFromSettings(s, { mode: 'icm', stackSource: 'uniform', uniformBb: stackBb, pko: false });
  return r.errors.length ? { reason: r.errors.join('; ') } : { game: r.game };
}
