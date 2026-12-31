// The mini-tournament against the bots (T-11d, docs/BOTS.md): a knockout of heads-up matches with rising blinds. Every match starts
// with equal stacks, the button changes hands every hand, and the next opponent is another bot; the last one is the GTO bot.
// Heads-up a player's chance to win a match grows in proportion to the chips, so chipEV is the right measure whatever the prizes
// (no ICM needed), and a loss of EV is also a loss of winning chance. The hands are playHand.ts at the real stacks (spots.ts huSpot).
// Pure and serialisable: the page keeps the state in localStorage after every hand.
import { rng } from '../cards';
import { posts, showdownStacks, tieStacks } from '../chips';
import { DrillGrade, GRADES, isGood, shuffle } from '../drill';
import { evaluate } from '../evaluator';
import { fmtBb } from '../format';
import { isInt, isNum, isObject } from '../num';
import { Bot, BotId, botOf, BOTS, GTO_BOT, isFlawed } from './bots';
import { deal, PlayStreet, PlayView, Who } from './playHand';
import { addHand, bestOf, mainGrade, noTotals, parseTotals, PlayTotals } from './review';
import { huSpot, PlaySpot } from './spots';

export const MINI_SIZES = [2, 4, 8] as const;
export type MiniSize = (typeof MINI_SIZES)[number];
export type MiniSpeed = 'regular' | 'turbo';
/** Hands per blind level. */
export const MINI_SPEEDS: Record<MiniSpeed, number> = { regular: 10, turbo: 4 };

export interface MiniConfig { size: MiniSize; speed: MiniSpeed }
export const DEFAULT_MINI: MiniConfig = { size: 4, speed: 'regular' };

/** Chips of each player at the start of a match: 40 big blinds. */
export const MINI_CHIPS = 2000;
/** Big blind (and BB ante) by level; the small blind is half of it. */
export const MINI_BLINDS = [50, 60, 80, 100, 120, 160, 200, 240, 300, 400, 500, 600, 800, 1000] as const;
/** Up to this stack (bb) the blinds and the ante leave the BB nothing to decide: both are all-in. */
export const FORCED_BB = 2;

/** A graded mistake of the player, for the summary. */
export interface MiniMistake { round: number; hand: number; street: PlayStreet; cards: [number, number]; action: string; best: string; lost: number; chance: number }

export interface MiniMatch {
  bot: BotId;
  hands: number;
  /** Totals in bb (review.ts), as in the single hands. */
  totals: PlayTotals;
  /** Winning chance the graded decisions lost (0..1, summed). */
  chance: number;
  won: boolean | null;
}

export interface MiniState {
  v: 1;
  config: MiniConfig;
  seed: number;
  /** One per round; the last entry that has begun is the match being played. */
  matches: MiniMatch[];
  round: number;
  chips: Record<Who, number>;
  /** Who has the button (small blind) in the next hand. */
  button: Who;
  mistakes: MiniMistake[];
  done: boolean;
}

export const miniRounds = (c: Pick<MiniConfig, 'size'>): number => Math.log2(c.size);
/** "Chung kết", "Bán kết", "Tứ kết". */
export const roundName = (c: Pick<MiniConfig, 'size'>, round: number): string => ['Chung kết', 'Bán kết', 'Tứ kết'][miniRounds(c) - 1 - round];

const mix = (...x: number[]): number => x.reduce((h, v) => Math.imul(h ^ v, 0x9e3779b1) ^ (h >>> 15), 0x2545f491) >>> 0;

/**
 * Opponents of the rounds: different bots with a weakness, in random order, then the GTO bot in the final. The light 3-bet caller stays
 * out: at these stacks most 3-bets are all-in, so its weakness would hardly ever show (QA T-11d P-2).
 */
export function drawOpponents(rounds: number, rand: () => number): BotId[] {
  return [...shuffle(BOTS.filter((b) => isFlawed(b) && !b.opensOnly), rand).slice(0, rounds - 1), GTO_BOT].map((b) => b.id);
}

const fresh = () => ({ hero: MINI_CHIPS, bot: MINI_CHIPS });

export function startMini(config: MiniConfig, seed: number): MiniState {
  const rand = rng(seed);
  return {
    v: 1, config, seed, round: 0, chips: fresh(), button: rand() < 0.5 ? 'hero' : 'bot', mistakes: [], done: false,
    matches: drawOpponents(miniRounds(config), rand).map((bot) => ({ bot, hands: 0, totals: noTotals(), chance: 0, won: null })),
  };
}

export const matchOf = (s: MiniState): MiniMatch => s.matches[s.round];
export const levelOf = (s: MiniState): number => Math.floor(matchOf(s).hands / MINI_SPEEDS[s.config.speed]);
/** Big blind of a level; after the list it goes on by a quarter each time. */
export function blindOf(level: number): number {
  const last = MINI_BLINDS.length - 1;
  return level <= last ? MINI_BLINDS[level] : Math.round((MINI_BLINDS[last] * 1.25 ** (level - last)) / 100) * 100;
}
/** Hands until the blinds rise, the next one included. */
export const handsLeft = (s: MiniState): number => MINI_SPEEDS[s.config.speed] - (matchOf(s).hands % MINI_SPEEDS[s.config.speed]);

export interface MiniHand {
  bb: number;
  seed: number;
  bot: Bot;
  heroOpens: boolean;
  /** Whole stacks in bb. */
  stacks: Record<Who, number>;
  /**
   * The stack of the solved game, where both have the same and the BB pays an ante out of it: the ante is lost either way, so the
   * smaller of the BB's stack and the SB's plus one ante gives the same all-ins and the same EVs as the real stacks.
   */
  stackBb: number;
  spot: PlaySpot;
}

/** The next hand of the match; the same state gives the same cards. */
export function miniHand(s: MiniState): MiniHand {
  const m = matchOf(s), bb = blindOf(levelOf(s)), heroOpens = s.button === 'hero';
  const stacks = { hero: s.chips.hero / bb, bot: s.chips.bot / bb };
  const [sb, big] = heroOpens ? [stacks.hero, stacks.bot] : [stacks.bot, stacks.hero];
  const stackBb = Math.min(sb + 1, big);
  return { bb, seed: mix(s.seed, s.round, m.hands), bot: botOf(m.bot), heroOpens, stacks, stackBb, spot: huSpot(stackBb) };
}

const dealt = (h: MiniHand) => {
  const seat = (w: Who) => ((w === 'hero') === h.heroOpens ? 0 : 1);
  const game = { stacks: h.heroOpens ? [h.stacks.hero, h.stacks.bot] : [h.stacks.bot, h.stacks.hero], ante: { type: 'bb' as const, amount: 1 } };
  return { seat, game, pg: posts(game) };
};

/** What a player has (bb) beyond the stack in play: chips the other cannot call. */
export function chipsBehind(h: MiniHand, w: Who): number {
  const { seat, pg } = dealt(h);
  return pg.live[seat(w)] - Math.min(...pg.live);
}

/**
 * Up to FORCED_BB the BB is all-in with blind and ante. Whether the player still has a choice then: from the SB, with chips behind the
 * half blind, to fold or go all-in. The hand as he sees it, null when all chips are in.
 */
export function shortAsk(h: MiniHand): PlayView | null {
  const v = forcedHand(h), { pg } = dealt(h), live = Math.min(...pg.live);
  if (!h.heroOpens || live <= 0.5) return null;
  const pot = 0.5 + live + pg.ante[1], adds = live - 0.5;
  return {
    ...v, street: 'preflop', board: [], pot, bet: { hero: 0.5, bot: live }, stack: { hero: adds, bot: 0 }, status: 'ask', result: null,
    ask: { street: 'preflop', pot, toCall: adds, options: [{ label: 'Fold', kind: 'fold', adds: 0 }, { label: `Call ${fmtBb(Math.round(10 * adds) / 10)}bb`, kind: 'call', adds }] },
  };
}

/** The same hand after a fold: the half blind is lost. */
export const shortFold = (h: MiniHand): PlayView => ({ ...(shortAsk(h) ?? forcedHand(h)), status: 'done', ask: null, result: { end: 'fold', winner: 'bot', net: -0.5, lost: 0, graded: 0, exploitLost: 0, exploitGraded: 0 } });

/** A hand run to the end with both all-in (FORCED_BB): the cards are dealt and shown. */
export function forcedHand(h: MiniHand): PlayView {
  const { cards: [a, b], deck } = deal(null, rng(h.seed)), board = deck.slice(-5);
  const cards = h.heroOpens ? { hero: a, bot: b } : { hero: b, bot: a };
  const score = (w: Who) => evaluate([...cards[w], ...board]);
  const d = score('hero') - score('bot'), winner: Who | null = d > 0 ? 'hero' : d < 0 ? 'bot' : null;
  const { seat, game, pg } = dealt(h);
  const final = winner ? showdownStacks(game, 0, 1, seat(winner), pg) : tieStacks(game, 0, 1, pg);
  const pot = 2 * Math.min(...pg.live) + pg.ante[1];
  return {
    seed: h.seed, spot: h.spot, opponent: h.bot, hero: { seat: seat('hero'), cards: cards.hero }, bot: { seat: seat('bot'), cards: cards.bot },
    heroOop: !h.heroOpens, street: 'river', board, pot, bet: { hero: 0, bot: 0 }, stack: { hero: 0, bot: 0 }, log: [], status: 'done', ask: null,
    result: { end: 'showdown', winner, net: final[seat('hero')] - h.stacks.hero, lost: 0, graded: 0, exploitLost: 0, exploitGraded: 0 },
  };
}

/** Mistakes kept for the summary, the most expensive ones. */
const KEEP = 5;

const isDone = (round: number, rounds: number, won: boolean | null) => won === false || (won === true && round === rounds - 1);

/** The state after a finished hand: chips, button, the player's losses; a player without chips has lost the match. */
export function addMiniHand(s: MiniState, h: MiniHand, v: PlayView): MiniState {
  const total = 2 * MINI_CHIPS;
  const hero = Math.min(total, Math.max(0, s.chips.hero + Math.round(v.result!.net * h.bb)));
  const won = hero === total ? true : hero === 0 ? false : null;
  const m = matchOf(s), mistakes = [...s.mistakes];
  let chance = m.chance;
  for (const d of v.log) {
    const g = mainGrade(h.bot, d);
    if (!g?.grade || !g.loss) continue;
    const lost = g.loss[d.chosen], share = (lost * h.bb) / total;
    chance += share;
    if (isGood(g.grade)) continue;
    mistakes.push({
      round: s.round, hand: m.hands + 1, street: d.street, cards: v.hero.cards, action: d.options[d.chosen].label,
      best: d.options[g.best ?? bestOf(g.loss)].label, lost, chance: share,
    });
  }
  const match: MiniMatch = { ...m, hands: m.hands + 1, totals: addHand(m.totals, v), chance, won };
  return {
    ...s, matches: s.matches.map((x, i) => (i === s.round ? match : x)), chips: { hero, bot: total - hero }, button: s.button === 'hero' ? 'bot' : 'hero',
    mistakes: mistakes.sort((a, b) => b.chance - a.chance).slice(0, KEEP), done: isDone(s.round, s.matches.length, won),
  };
}

/** The match is over and won, and another one follows. */
export const roundWon = (s: MiniState): boolean => !s.done && matchOf(s).won === true;
/** The next match: new stacks and the first blinds again. */
export const nextRound = (s: MiniState): MiniState => ({ ...s, round: s.round + 1, chips: fresh() });

/** Finishing places, best and worst ("3–4"): 1 for the winner. */
export function miniPlace(s: MiniState): [number, number] {
  if (matchOf(s).won) return [1, 1];
  const left = s.config.size / 2 ** s.round;
  return [left / 2 + 1, left];
}

/** Hands and grades over all matches (against a flawed bot the exploit grades count). */
export function miniTotals(s: MiniState): { hands: number; grades: Record<DrillGrade, number> } {
  const sum = (f: (m: MiniMatch) => number) => s.matches.reduce((t, m) => t + f(m), 0);
  return { hands: sum((m) => m.hands), grades: Object.fromEntries(GRADES.map((g) => [g, sum((m) => m.totals.grades[g])])) as Record<DrillGrade, number> };
}

export function parseMiniConfig(x: unknown): MiniConfig {
  const o = isObject(x) ? x : {};
  return {
    size: MINI_SIZES.find((s) => s === o.size) ?? DEFAULT_MINI.size,
    speed: o.speed === 'regular' || o.speed === 'turbo' ? o.speed : DEFAULT_MINI.speed,
  };
}

const isMistake = (x: unknown): x is MiniMistake =>
  isObject(x) && [x.round, x.hand, x.lost, x.chance].every(isNum) && ['preflop', 'flop', 'turn', 'river'].includes(x.street as string)
  && typeof x.action === 'string' && typeof x.best === 'string'
  && Array.isArray(x.cards) && x.cards.length === 2 && x.cards.every((c) => isInt(c) && c >= 0 && c < 52);

/** A stored tournament, or null when it is damaged. */
export function parseMini(x: unknown): MiniState | null {
  if (!isObject(x) || x.v !== 1 || !isObject(x.chips) || !isObject(x.config) || !isNum(x.seed) || !Array.isArray(x.matches) || !Array.isArray(x.mistakes)) return null;
  const config = parseMiniConfig(x.config), { round, chips } = x, { hero, bot } = chips;
  if (config.size !== x.config.size || config.speed !== x.config.speed || x.matches.length !== miniRounds(config)) return null;
  if (!isInt(round) || round < 0 || round >= x.matches.length || !isInt(hero) || !isInt(bot) || hero < 0 || bot < 0 || hero + bot !== 2 * MINI_CHIPS) return null;
  if (!['hero', 'bot'].includes(x.button as string) || !x.mistakes.every(isMistake)) return null;
  const matches: MiniMatch[] = [];
  for (const m of x.matches as unknown[]) {
    if (!isObject(m) || !BOTS.some((b) => b.id === m.bot) || !isInt(m.hands) || m.hands < 0 || !isNum(m.chance) || !(m.won === null || typeof m.won === 'boolean')) return null;
    matches.push({ bot: m.bot as BotId, hands: m.hands, totals: parseTotals(m.totals), chance: m.chance, won: m.won });
  }
  // a player without chips has lost: the match cannot go on
  const over = hero === 0 || bot === 0;
  if (over !== (matches[round].won !== null)) return null;
  return { v: 1, config, seed: x.seed, matches, round, chips: { hero, bot }, button: x.button as Who, mistakes: x.mistakes, done: isDone(round, matches.length, matches[round].won) };
}
