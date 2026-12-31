// The unnamed opponent (T-11c, docs/BOTS.md): a session against a bot whose type is drawn at random and kept from the player,
// who works it out from the hands and guesses. What the page may show before the guess (`hideType`), the notes a player
// would take, and after it what the bot's own choices say about its type. Pure.
import { pick } from '../drill';
import { isInt, isNum, isObject } from '../num';
import { STREETS } from '../postflop/postflop';
import { Bot, BotId, botOf, botPlays, BOTS, BOTS_KEY, GTO_BOT, isFlawed } from './bots';
import type { PlayDecision, PlayStreet, PlayView } from './playHand';
import { addHand, BLUFF_EQUITY, noTotals, parseTotals, PlayTotals } from './review';
import { PLAY_SPOTS, PlaySpot, Seat } from './spots';

const MOVES = ['passive', 'call', 'raise'] as const;
/** Fold or check; call; bet, raise or all-in. */
type Move = (typeof MOVES)[number];
const NODES = ['open', '3bet', '3betJam', 'bet', 'first', 'other'] as const;
/**
 * What the bot answers: the player's open, a 3-bet (small or all-in), a bet or raise after the flop, nothing (it may bet), or anything that
 * tells no type apart in the notes: another preflop action, and a possible donk bet (no type bluffs more there, `skewLead`).
 */
type StepNode = (typeof NODES)[number];
const PLAY_STREETS: readonly PlayStreet[] = ['preflop', ...STREETS];

/** One choice of the bot: what the notes and the evidence need of it. */
export interface HiddenStep {
  /** Number of the hand in the session, from 1. */
  hand: number;
  street: PlayStreet;
  node: StepNode;
  move: Move;
  label: string;
  cards: [number, number];
  /** Equity after the flop under which a bet is called a bluff. */
  weak: boolean;
  /** How often the GTO bot makes each of MOVES there with that hand. */
  gto: [number, number, number];
  /** How likely each type of BOTS is to make this choice. */
  odds: number[];
}

export interface HiddenSession {
  bot: BotId;
  spot: string;
  seat: Seat;
  /** Graded against the solver, as the player sees it during the session; the exploit losses are only for after the guess. */
  totals: PlayTotals;
  steps: HiddenStep[];
  revealed: boolean;
  /** null: the player asked for the answer without a guess. */
  guess: BotId | null;
}

/** The types that can sit there: a weakness that cannot show would be a guess in the dark. */
export const candidates = (spot: PlaySpot, seat: Seat): readonly Bot[] => BOTS.filter((b) => botPlays(b, spot) && !(b.opensOnly && seat === 'opener'));

export const sessionTypes = (s: Pick<HiddenSession, 'spot' | 'seat'>): readonly Bot[] => candidates(PLAY_SPOTS.find((x) => x.id === s.spot)!, s.seat);

/** A new session, every possible type equally likely. */
export function newSession(spot: PlaySpot, seat: Seat, rand: () => number): HiddenSession {
  const types = candidates(spot, seat);
  return { bot: pick(types, rand).id, spot: spot.id, seat, totals: noTotals(), steps: [], revealed: false, guess: null };
}

/** The hand without anything that depends on the type of the bot: as if it were the GTO bot. */
export function hideType(v: PlayView): PlayView {
  return {
    ...v, opponent: GTO_BOT,
    log: v.log.map(({ exploit: _e, played: _p, odds: _o, asGto: _g, ...d }) => d),
    result: v.result && { ...v.result, exploitLost: 0, exploitGraded: 0 },
  };
}

const moveOf = (kind: PlayDecision['options'][number]['kind']): Move => (kind === 'fold' || kind === 'check' ? 'passive' : kind === 'call' ? 'call' : 'raise');

/** Whether decision `i` opens a street after the other player bet or raised last on the one before: a bet there is a donk bet. */
function mayDonk(log: readonly PlayDecision[], i: number): boolean {
  const { who, street } = log[i], { street: before } = log[i - 1];
  if (before === street) return false;
  const last = log.slice(0, i).filter((d) => d.street === before && moveOf(d.options[d.chosen].kind) === 'raise').pop();
  return last !== undefined && last.who !== who;
}

function stepsOf(v: PlayView, hand: number): HiddenStep[] {
  return v.log.flatMap((d, i): HiddenStep[] => {
    // the bot's own open tells nothing: only hands it opens are dealt
    if (d.who !== 'bot' || !d.odds || !d.asGto || d.options.length < 2 || i === 0) return [];
    const before = v.log[i - 1], faced = before.options[before.chosen].kind, asGto = d.asGto;
    const node: StepNode = d.street !== 'preflop' ? (d.options.some((o) => o.kind === 'fold') ? 'bet' : mayDonk(v.log, i) ? 'other' : 'first')
      : i === 1 && faced === 'raise' ? 'open' : i !== 2 || v.log[0].options[v.log[0].chosen].kind !== 'raise' ? 'other' // a raise over a limp is no 3-bet
        : faced === 'raise' ? '3bet' : faced === 'allin' ? '3betJam' : 'other';
    const gto = MOVES.map((m) => d.options.reduce((s, o, a) => s + (moveOf(o.kind) === m ? asGto[a] : 0), 0)) as [number, number, number];
    const o = d.options[d.chosen];
    return [{ hand, street: d.street, node, move: moveOf(o.kind), label: o.label, cards: v.bot.cards, weak: d.equity !== undefined && d.equity < BLUFF_EQUITY, gto, odds: d.odds }];
  });
}

/** The session after a finished hand (as played, not hidden). */
export function addHiddenHand(s: HiddenSession, v: PlayView): HiddenSession {
  const totals = addHand(s.totals, { ...v, opponent: GTO_BOT }); // the grade counts are the GTO ones
  return { ...s, totals, steps: [...s.steps, ...stepsOf(v, totals.hands)] };
}

export interface Note {
  label: string;
  done: number;
  of: number;
  /** How often the GTO bot does it with the same hands, on average. */
  expected: number;
  /** Further from that than chance usually goes (two standard deviations). */
  clear: boolean;
}
const NOTES: readonly (readonly [string, Move, (s: HiddenStep) => boolean])[] = [
  ['Fold trước open của bạn', 'passive', (s) => s.node === 'open'],
  ['Open, bị 3-bet thì call', 'call', (s) => s.node === '3bet'],
  ['Open, bị 3-bet all-in thì call', 'call', (s) => s.node === '3betJam'],
  ['Sau flop, bị bet hoặc raise thì fold', 'passive', (s) => s.node === 'bet'],
  ['Sau flop, bị bet hoặc raise thì raise', 'raise', (s) => s.node === 'bet'],
  ['Flop, bị bet khi cầm tay yếu thì call', 'call', (s) => s.node === 'bet' && s.street === 'flop' && s.weak],
  ['Flop, được bet khi cầm tay yếu thì bet', 'raise', (s) => s.node === 'first' && s.street === 'flop' && s.weak],
  ['Turn và river, được bet khi cầm tay yếu thì bet', 'raise', (s) => s.node === 'first' && s.street !== 'flop' && s.weak],
];

/** What the bot did in the situations that tell the types apart, beside what the GTO bot does with the same hands. */
export function notes(s: HiddenSession): Note[] {
  return NOTES.flatMap(([label, move, fits]) => {
    const steps = s.steps.filter(fits);
    if (!steps.length) return [];
    const done = steps.filter((x) => x.move === move).length, shares = steps.map((x) => x.gto[MOVES.indexOf(move)]);
    const expected = shares.reduce((sum, f) => sum + f, 0), spread = Math.sqrt(shares.reduce((sum, f) => sum + f * (1 - f), 0));
    return [{ label, done, of: steps.length, expected, clear: Math.abs(done - expected) > Math.max(1, 2 * spread) }];
  });
}

/** What the player can do to see more of the bot. */
export type Probe = 'hands' | '3bet' | 'bet' | 'check';
/**
 * Hands worth playing before the guess. Simulated on btn40 (90 hands per type) with a player who bets, raises and 3-bets often: the
 * likeliest type is the right one about 8 times in 10 after 20 hands. A passive player learns far less (QA T-11c P-2).
 */
export const ENOUGH_HANDS = 20;
/** What such a player sees in ENOUGH_HANDS, a little less: answers to a 3-bet and to bets, and weak hands that may bet. */
const ENOUGH = { '3bet': 2, bet: 6, check: 5 } as const;

/** What is still missing for a guess with some ground. */
export function missing(s: HiddenSession): Probe[] {
  const count = (f: (x: HiddenStep) => boolean) => s.steps.filter(f).length;
  return [
    ...(s.totals.hands < ENOUGH_HANDS ? ['hands' as const] : []),
    ...(sessionTypes(s).some((b) => b.opensOnly) && count((x) => x.node === '3bet' || x.node === '3betJam') < ENOUGH['3bet'] ? ['3bet' as const] : []),
    ...(count((x) => x.node === 'bet') < ENOUGH.bet ? ['bet' as const] : []),
    ...(count((x) => x.node === 'first' && x.weak) < ENOUGH.check ? ['check' as const] : []),
  ];
}

/** Least chance given to a choice: a rounding in one decision must not rule a type out. */
const MIN_ODDS = 1e-3;
const oddsOf = (s: HiddenStep, bot: BotId) => Math.max(MIN_ODDS, s.odds[BOTS.findIndex((b) => b.id === bot)]);

/** How likely each possible type is after the bot's choices (all equally likely before), most likely first. */
export function evidence(s: HiddenSession): { bot: Bot; p: number }[] {
  const logs = sessionTypes(s).map((bot) => ({ bot, log: s.steps.reduce((sum, x) => sum + Math.log(oddsOf(x, bot.id)), 0) }));
  const top = Math.max(...logs.map((x) => x.log)), all = logs.reduce((sum, x) => sum + Math.exp(x.log - top), 0);
  return logs.map(({ bot, log }) => ({ bot, p: Math.exp(log - top) / all })).sort((a, b) => b.p - a.p);
}

/**
 * How the guess stands against the hands. right / lucky: the type, with the hands behind it or not; even: they cannot tell the
 * guess from the type; open: they fit several types nearly as well; fair: they spoke for the guess; off: they spoke for `top` (QA T-11c P-1).
 */
export type Verdict = 'right' | 'lucky' | 'even' | 'open' | 'fair' | 'off';
export function verdict(s: HiddenSession & { guess: BotId }): { verdict: Verdict; top: { bot: Bot; p: number } } {
  const all = evidence(s), top = all[0], of = (id: BotId) => all.find((x) => x.bot.id === id)!.p;
  const guess = of(s.guess), real = of(s.bot);
  if (s.guess === s.bot) return { verdict: guess >= 0.5 ? 'right' : 'lucky', top };
  const near = Math.max(guess, real) <= 1.25 * Math.min(guess, real);
  // the right answer is hardly behind the likeliest one: the hands point nowhere
  if (top.bot.id !== s.bot && real >= 0.8 * top.p && guess < real) return { verdict: 'open', top };
  return { verdict: guess < top.p / 2 ? 'off' : near ? 'even' : guess > real ? 'fair' : 'off', top };
}

export interface Tell { step: HiddenStep; bot: number; gto: number }
/** A choice this many times as likely for the type as for the GTO bot gives it away. */
const TELL_RATIO = 1.5;

/** The choices that gave the bot's weakness away most, at most `max`. */
export function tells(s: HiddenSession, max = 3): Tell[] {
  return s.steps.map((step) => ({ step, bot: oddsOf(step, s.bot), gto: oddsOf(step, GTO_BOT.id) }))
    .filter((t) => t.bot >= TELL_RATIO * t.gto).sort((a, b) => b.bot / b.gto - a.bot / a.gto).slice(0, max);
}

/** Exploit losses count only against a bot with a weakness. */
export const hasExploit = (s: HiddenSession): boolean => isFlawed(botOf(s.bot));

const isCount = (x: unknown): x is number => isInt(x) && x >= 0;

/** Guesses made in this browser. */
export interface HiddenRecord { guesses: number; right: number }
export const parseRecord = (x: unknown): HiddenRecord =>
  (isObject(x) && isCount(x.guesses) && isCount(x.right) && x.right <= x.guesses ? { guesses: x.guesses, right: x.right } : { guesses: 0, right: 0 });

export const storeSession = (s: HiddenSession): unknown => ({ ...s, key: BOTS_KEY });

const isCard = (c: unknown) => isCount(c) && c < 52;
const isShare = (x: unknown) => isNum(x) && x >= 0 && x <= 1 + 1e-6;
const isStep = (x: unknown): boolean => isObject(x) && isCount(x.hand) && PLAY_STREETS.includes(x.street as PlayStreet) && NODES.includes(x.node as StepNode)
  && MOVES.includes(x.move as Move) && typeof x.label === 'string' && Array.isArray(x.cards) && x.cards.length === 2 && x.cards.every(isCard) && typeof x.weak === 'boolean'
  && Array.isArray(x.gto) && x.gto.length === MOVES.length && x.gto.every(isShare)
  && Array.isArray(x.odds) && x.odds.length === BOTS.length && x.odds.every(isShare);

/** A stored session; null when it is damaged or was played against other versions of the bots. */
export function parseSession(x: unknown): HiddenSession | null {
  if (!isObject(x) || x.key !== BOTS_KEY || !Array.isArray(x.steps) || !x.steps.every(isStep) || typeof x.revealed !== 'boolean') return null;
  const spot = PLAY_SPOTS.find((s) => s.id === x.spot), seat = (['opener', 'bb', 'random'] as const).find((s) => s === x.seat);
  if (!spot || !seat) return null;
  const types = candidates(spot, seat), bot = types.find((b) => b.id === x.bot), totals = parseTotals(x.totals);
  if (!bot || !totals.hands) return null;
  return { bot: bot.id, spot: spot.id, seat, totals, steps: x.steps as HiddenStep[], revealed: x.revealed, guess: types.find((b) => b.id === x.guess)?.id ?? null };
}
