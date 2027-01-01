// "Soi hand" with payouts and bounties (B-100): a hand history has neither the payouts nor the players left, so the player says them once
// (Thiết lập giải, players left) and from which blinds on they hold. The stacks, the ante and, on PokerStars, the bounties are the hand's own.
// Pure module; the scoring is in hhAnalysis.ts.
import { seatOrder } from './chips';
import { handPositions, type ParsedHand } from './handHistory';
import { gameFromSettings, MAX_STACK_BB, type MultiGame } from './pushfoldMulti';
import { allSeated, allSeatedMsg, hasBounty, type TournamentSettings, validateSettings, withEventType } from './tournament';

export interface HhSetup {
  settings: TournamentSettings;
  /** Players left at these hands. */
  playersLeft: number;
  /** Count ICM (payouts); false: chips, with the bounties in a bounty event. */
  icm: boolean;
  /** Hands from this big blind (chips) on; earlier ones are scored in chips. */
  fromBb: number;
}

/** Bounty event (PKO / KO): the buy-in has a bounty part, a seat shows one, or the event's name says so (GGPoker). */
export const isBountyHand = (hand: ParsedHand): boolean =>
  (hand.buyIn?.bounty ?? 0) > 0 || hand.seats.some((x) => x.bounty !== null) || /bounty|knockout|\bP?KO\b/i.test(hand.tournamentName ?? '');

/** What the setup adds to a hand, or null when it is scored in chips: an earlier level, or neither ICM nor a bounty. */
export function setupModel(u: HhSetup, hand: ParsedHand): { icm: boolean; bounty: boolean } | null {
  const bounty = isBountyHand(hand);
  return hand.bb >= u.fromBb && (u.icm || bounty) ? { icm: u.icm, bounty } : null;
}

/** Bounties per position in units of the starting one, as PokerStars prints them; null where the history has none (GGPoker). */
export function handBounties(hand: ParsedHand): number[] | null {
  const start = hand.buyIn?.bounty ?? 0, by = new Map(hand.seats.map((x) => [x.name, x.bounty]));
  const xs = [...handPositions(hand).keys()].map((p) => by.get(p) ?? null);
  return start > 0 && xs.every((x): x is number => x !== null && x > 0) ? xs.map((x) => x / start) : null;
}

/** The tournament settings with the table of this hand: its stacks (bb, action order), ante and bounties. */
export function handSettings(u: HhSetup, hand: ParsedHand, stacksBb: readonly number[]): TournamentSettings {
  const n = stacksBb.length, order = seatOrder(n, 0), bounty = isBountyHand(hand);
  const bySeat = (xs: readonly number[]) => { const out = new Array<number>(n); order.forEach((seat, p) => { out[seat] = xs[p]; }); return out; };
  let base = u.settings;
  if (bounty !== hasBounty(base.eventType)) base = withEventType(base, bounty ? 'pko' : 'freezeout');
  const { bounties: _, ...rest } = base, ante = hand.ante / hand.bb, mine = bounty ? handBounties(hand) : null, parts = hand.buyIn;
  return {
    ...rest, playersLeft: u.playersLeft, stacks: bySeat(stacksBb), buttonSeat: 1, heroSeat: 1,
    ...(u.playersLeft <= n ? { avgStackBb: stacksBb.reduce((a, x) => a + x, 0) / n } : {}),
    ante: ante > 0 ? { type: hand.bbAnte ? 'bb' : 'classic', amount: ante } : { type: 'none', amount: 0 },
    ...(rest.bounty && parts?.bounty && parts.prize ? { bounty: { ...rest.bounty, share: parts.bounty / (parts.bounty + parts.prize) } } : {}),
    ...(mine ? { bounties: bySeat(mine) } : {}),
  };
}

/** The payoff game at these stacks (action order), or why there is none. */
export function setupGame(u: HhSetup, hand: ParsedHand, stacksBb: readonly number[], model: { icm: boolean; bounty: boolean }): { game: MultiGame } | { reason: string } {
  const s = handSettings(u, hand, stacksBb.map((x) => Math.min(MAX_STACK_BB, x)));
  if (model.icm && allSeated(s)) return { reason: allSeatedMsg(s) };
  const r = gameFromSettings(s, { mode: model.icm ? 'icm' : 'chipEV', stackSource: 'settings', uniformBb: 20, pko: model.bounty });
  return r.errors.length ? { reason: r.errors.join('; ') } : { game: r.game };
}

/** Why the setup cannot be used (Vietnamese; empty: it can). */
export function setupErrors(u: HhSetup): string[] {
  const { playersLeft: left, settings: s } = u;
  if (!Number.isInteger(left) || left < 2 || left > s.fieldSize) return [`Số người còn lại phải từ 2 đến ${s.fieldSize}`];
  // The stacks and bounties of the settings are not used: every hand brings its own table (handSettings).
  const { stacks: _stacks, bounties: _bounties, ...rest } = s;
  return validateSettings({ ...rest, playersLeft: left, buttonSeat: 1, heroSeat: 1 });
}

/** The levels of the hands, smallest big blind first. */
export function levelsOf(hands: readonly ParsedHand[]): { bb: number; label: string }[] {
  const seen = new Map<number, string>();
  for (const h of hands) if (!seen.has(h.bb)) seen.set(h.bb, `${h.level ? `Level ${h.level} · ` : ''}${h.sb.toLocaleString('en-US')}/${h.bb.toLocaleString('en-US')}`);
  return [...seen].map(([bb, label]) => ({ bb, label })).sort((a, b) => a.bb - b.bb);
}
