// One heads-up hand against the GTO bot (T-11a, docs/BOTS.md): preflop from the shipped preflop solution, the flop from a
// solved set (flopSet.ts), turn and river solved live from the ranges that reach them. The bot samples the solver's
// frequencies and never looks at the player's cards; every choice of the player is graded by its EV loss.
// A flawed bot (T-11b, bots.ts) plays the same solutions with its flaw on top: its range is then followed twice, as the solver
// would bring it (for the solves and the GTO grade) and as it really plays (for the grade against the best exploit).
// Pure: the page passes the loaders, the live solver and the function that asks the player (PlayDeps).
import { rng } from '../cards';
import { DrillGrade } from '../drill';
import { actionLabels, scorePreflop } from '../drillPreflop';
import { evaluate } from '../evaluator';
import { classOf } from '../hands';
import { fmtBb } from '../format';
import { CalledPot, inPosition, PreflopGame, preflopSizes } from '../preflop';
import { isOpenerHero, PreflopNode, PreflopNodeKind, preflopReport, PreflopReport } from '../preflopStudy';
import type { PreflopSolution } from '../preflopService';
import { ActionKind, comboIndex, handIndex, mapCard, NUM_COMBOS, PostflopConfig, PostflopNode, PostflopSolution, Street, STREETS } from '../postflop/postflop';
import { MIN_RANGE_WEIGHT, PreflopSpot, preflopSpot } from '../postflop/preflopSpot';
import { PlayerSkew, skewLead, skewStrategy } from '../postflop/skew';
import { Bot, BOTS, botSpot, flawsOf, GTO_BOT, isFlawed, postOf, preflopPlay, Solution } from './bots';
import { fairExploit, fairPreflop, TOP_PAIR_NOTE, topPairOrBetter } from './fairGrade';
import { decodeFlop, fitPot, fitStack, flopCards, lossOf, SUIT_MAPS } from './flopSet';
import { ALLIN_FROM, closestSize, facingMore, ownSize, round1, shareAt } from './sizes';
import { bbSeat, flopsOf, hasFlops, LIVE_LIMITS, liveConfig, OwnSize, playGame, PlaySpot } from './spots';

/** The called pot an action leads to ("node action"), where the hand must be in the range its postflop solution was made for. */
const POT_OF: Partial<Record<string, CalledPot>> = {
  'rfi raise': 'srp', 'rfi call': 'limpPot', 'vsRaise call': 'srp', 'vsRaise raise': 'threeBetPot', 'vs3bet call': 'threeBetPot', 'vs3bet raise': 'fourBetPot',
  'vsLimp call': 'limpPot', 'vsLimp raise': 'isoPot', 'vsIso call': 'isoPot',
};

export type Who = 'hero' | 'bot';
export type PlayStreet = 'preflop' | Street;
export const other = (w: Who): Who => (w === 'hero' ? 'bot' : 'hero');

export interface PlayOption {
  label: string;
  kind: ActionKind;
  /** Chips the action adds, and the pot before it (bb). */
  adds: number;
}

/** Why a decision has no grade. */
export type NoGrade = 'offRange' | 'thin' | 'unstable' | 'size' | 'model';

/**
 * A choice of the player against the best exploit of this bot: EV each option loses (bb), and the grade. `best`: the best
 * option where several lose nothing (preflop, drillPreflop.ts pfLosses); missing: the one that loses least.
 */
export interface ExploitGrade { loss: number[] | null; grade: DrillGrade | null; noGrade?: NoGrade; best?: number }

/** One decision of the hand; what the solver thinks of it is shown after the hand. */
export interface PlayDecision {
  who: Who;
  street: PlayStreet;
  options: PlayOption[];
  chosen: number;
  /** Pot (bb) when deciding. */
  pot: number;
  /** Solver's frequency of each option with this very hand; null: the hand is not in the solver's range here. */
  freq: number[] | null;
  /** EV each option loses against the best one (bb); null: not known. */
  loss: number[] | null;
  grade: DrillGrade | null;
  noGrade?: NoGrade;
  /** Why `grade` (not the one of `exploit`) is milder than the solver's numbers (fairGrade.ts). */
  note?: string;
  /** The player's preflop choices: the best option (ExploitGrade.best). */
  best?: number;
  /** The player's choices against a flawed bot: the second grade. */
  exploit?: ExploitGrade;
  /** A flawed bot's own frequencies with this hand, where they differ from the solver's `freq`. */
  played?: number[];
  /** The bot's choices: how likely each type of BOTS is to make this very choice with this hand (hidden.ts reads the type from it). */
  odds?: number[];
  /** The bot's choices: how often the GTO bot picks each option here with this hand. */
  asGto?: number[];
  /** The bot's choices: a line so rare that it keeps to its good actions, away from the solver's frequencies. */
  rare?: true;
  /** Before the flop: the decision as the lookup names it. */
  node?: PreflopNode;
  /** Postflop: equity of the hand against the other player's whole range at the start of the street. */
  equity?: number;
}

/** What the player may bet or raise to besides the options (bb, the whole bet of the street), and `base`: the same as a share of the pot is (to - base.level) / base.pot. */
export interface SizeRange { kind: 'bet' | 'raise'; min: number; max: number; base: { level: number; pot: number } }
export interface Ask { street: PlayStreet; options: PlayOption[]; pot: number; toCall: number; size?: SizeRange }
/** The player's answer: the index of an option, or a bet or raise of his own size. */
export type Choice = number | { to: number };
/** Whether a choice is one of the options, or a size the player may type. */
export const fits = (c: Choice, options: readonly PlayOption[], size?: SizeRange): boolean =>
  (typeof c === 'number' ? Number.isInteger(c) && c >= 0 && c < options.length : !!size && c.to >= size.min - 1e-9 && c.to <= size.max + 1e-9);

export interface PlayView {
  seed: number;
  spot: PlaySpot;
  /** The opponent (bots.ts). */
  opponent: Bot;
  hero: { seat: number; cards: [number, number] };
  bot: { seat: number; cards: [number, number] };
  /** Whether the player acts first after the flop. */
  heroOop: boolean;
  street: PlayStreet;
  board: number[];
  /** Whole pot, bets of the current street included, and what each has bet on the street / has left (bb). */
  pot: number;
  bet: Record<Who, number>;
  stack: Record<Who, number>;
  log: PlayDecision[];
  status: 'ask' | 'think' | 'done';
  /** All-in and called: both hands are turned up while the rest of the board comes. */
  runout?: boolean;
  ask: Ask | null;
  result: PlayResult | null;
}

export interface PlayResult {
  /** How the hand ended; `winner` null: a tie. */
  end: 'fold' | 'showdown';
  winner: Who | null;
  /** The player's chips won or lost (bb), blinds and ante included. */
  net: number;
  /** EV the graded decisions lost (bb), and how many were graded. */
  lost: number;
  graded: number;
  /** The same against the best exploit of a flawed bot (0 against the GTO bot). */
  exploitLost: number;
  exploitGraded: number;
}

export interface LiveSolve {
  sol: PostflopSolution;
  actionEv(node: number, reach: Float64Array, skew?: PlayerSkew): Promise<Float64Array>;
}

export interface SolveLimits { targetExploitability: number; maxIterations: number; maxMs: number }

export interface PlayDeps {
  preflop(game: PreflopGame, opener: number): Promise<PreflopSolution>;
  /** The sub-game with the bot's preflop flaws and the player's best response to them (bots.ts exploitPreflop). */
  exploit(game: PreflopGame, opener: number, bot: Bot, botOpens: boolean): Promise<Solution>;
  flop(spot: PlaySpot, pot: CalledPot, i: number): Promise<unknown>;
  solve(config: PostflopConfig, limits: SolveLimits): Promise<LiveSolve>;
  /** Asks the player. */
  choose(view: PlayView): Promise<Choice>;
  /** Waits between the streets once both are all-in (none: at once). */
  pause?(): Promise<void>;
  /** Whether solved flop `i` of the pot was seen lately and should not come again yet. */
  seen?(spot: PlaySpot, pot: CalledPot, i: number): boolean;
  /** Called with a new view after every change. */
  show(view: PlayView): void;
}

/**
 * A loss below this share of the pot is within the error of our solutions (docs/POSTFLOP.md P4-3) and is never called a
 * mistake; the limits above it are shares of the pot too, so that a grade means the same in small and big pots.
 */
export const POT_LIMITS = { noise: 0.03, inaccuracy: 0.08, mistake: 0.2 } as const;
/** A decision the opponent's range reaches less often than this (share of its range at the start of the street) is not graded. */
export const THIN_SHARE = 0.05;
/** A live solve stopped this far (% pot) from the equilibrium, on a slow device, is too rough to grade with (QA T-11a P-4). */
export const MAX_ROUGH = 1;
/** The bot never picks an action its hand plays less often than this: such shares are what is left of the first iterations. */
export const MIN_BOT_FREQ = 0.02;
/** An action the solver's whole range takes less often than this tells nothing about the hand: the range is kept as it was. */
const UNREAD_SHARE = 0.001;
/** Weight (of a range's top weight) under which a combo is left out of a live solve; the two real hands stay in with it. */
const LIVE_FLOOR = 0.002;

/** Grade of a postflop decision: the best action, or one the solver often plays, or a loss within the noise is right. */
export function potGrade(loss: number, pot: number, freq: number): DrillGrade {
  if (loss < 1e-9) return 'best';
  if (loss < POT_LIMITS.noise * pot) return freq >= 0.25 ? 'best' : 'correct';
  return loss < POT_LIMITS.inaccuracy * pot ? 'inaccuracy' : loss < POT_LIMITS.mistake * pot ? 'mistake' : 'blunder';
}

const PASSIVE = ['fold', 'check', 'call'];
/** An action the solver plays this often cannot lose much: a big loss beside it means the branch is unfinished (realism 4, P-4). */
const PLAYED_SHARE = 0.1;
export const unfinished = (loss: number, pot: number, freq: number): boolean => freq >= PLAYED_SHARE && loss >= POT_LIMITS.inaccuracy * pot;

/**
 * Grade of the player's choice `i` against the best exploit (realism 4, P-1); `gtoLoss`: what it loses against the solver.
 * - `thin`, a line the solver hardly takes: the answers to a bet or raise are unfinished there, so nothing that rests on them is
 *   graded; calls, checks and folds still are.
 * - `calls`, a hand under 50 % against a bot that calls too much: a bet or raise as the best exploit is not believed (realism 4, R-4).
 * - A standard bet or raise is never worse than "inaccuracy" for not slow-playing: the exploit waits for bluffs of the bot, which no
 *   table reads as a serious mistake. Not so for a bluff against a bot that calls too much, or where the hand should fold.
 */
export function exploitGrade(kinds: readonly ActionKind[], loss: readonly number[], i: number, pot: number, thin: boolean, gtoLoss: number | null, calls = false): DrillGrade | null {
  const best = loss.reduce((b, x, a) => (x < loss[b] ? a : b), 0), waits = !calls && !PASSIVE.includes(kinds[i]) && ['check', 'call'].includes(kinds[best]);
  if (thin && (!PASSIVE.includes(kinds[i]) || !PASSIVE.includes(kinds[best]))) return null;
  if (calls && !PASSIVE.includes(kinds[best])) return null;
  // the solver's frequencies say nothing about the best exploit, so they cannot make a loss "best"
  const g = potGrade(loss[i], pot, 0);
  return waits && gtoLoss !== null && gtoLoss < POT_LIMITS.noise * pot && (g === 'mistake' || g === 'blunder') ? 'inaccuracy' : g;
}

/** Index drawn by weight. */
export function drawIndex(w: readonly number[], rand: () => number): number {
  let x = rand() * w.reduce((s, v) => s + v, 0);
  for (let i = 0; i < w.length; i++) if ((x -= w[i]) < 0) return i;
  return w.reduce((b, v, i) => (v > w[b] ? i : b), 0);
}

/** How likely the bot is to pick each option: its frequencies without the slivers and the options not `allowed`. */
export function botOdds(freq: readonly number[], allowed: (i: number) => boolean = () => true): number[] {
  const ok = freq.map((f, i) => (allowed(i) ? f : 0));
  const top = Math.max(...ok);
  if (!(top > 0)) return freq.map((_, i) => (i ? 0 : 1)); // every list starts with the passive option (fold or check)
  const kept = ok.map((f) => (f >= Math.min(MIN_BOT_FREQ, top) ? f : 0)), sum = kept.reduce((s, f) => s + f, 0);
  return kept.map((f) => f / sum);
}

/** The bot's choice. */
export const botChoice = (freq: readonly number[], rand: () => number, allowed?: (i: number) => boolean): number => drawIndex(botOdds(freq, allowed), rand);

const total = (x: Float64Array): number => x.reduce((s, v) => s + v, 0);

/** Share of `reach` that takes action `i` of `strategy` ([action][hand]). */
const shareOf = (reach: Float64Array, strategy: Float64Array, i: number): number => {
  const all = total(reach);
  return all > 0 ? reach.reduce((s, r, h) => s + r * strategy[i * reach.length + h], 0) / all : 0;
};

/** `reach` after an action played with `freq` per hand. */
export function nextReach(reach: Float64Array, freq: (h: number) => number): Float64Array {
  const out = reach.map((r, h) => r * freq(h));
  return total(out) < UNREAD_SHARE * total(reach) ? reach.slice() : out;
}

/**
 * The 1,326 combo weights of a range at the start of a live solve: scaled to 1, without dead cards, the real hand kept in.
 * `played`: a flawed bot's real reach; hands it brings and the solver would not stay in with the smallest weight, so that they
 * get a strategy.
 */
export function liveRange(sol: PostflopSolution, p: 0 | 1, reach: Float64Array, dead: readonly number[], hand: readonly [number, number], played?: Float64Array): Float64Array {
  const out = new Float64Array(NUM_COMBOS);
  let top = 0;
  sol.hands[p].forEach(({ cards }, h) => { if (!cards.some((c) => dead.includes(c))) top = Math.max(top, reach[h]); });
  sol.hands[p].forEach(({ cards: [a, b] }, h) => {
    const w = top > 0 ? reach[h] / top : 1;
    if (w >= LIVE_FLOOR && !dead.includes(a) && !dead.includes(b)) out[comboIndex(a, b)] = w;
  });
  if (played) {
    const most = Math.max(...played);
    sol.hands[p].forEach(({ cards: [a, b] }, h) => {
      const i = comboIndex(a, b);
      if (played[h] >= MIN_RANGE_WEIGHT * most && !dead.includes(a) && !dead.includes(b)) out[i] = Math.max(out[i], LIVE_FLOOR);
    });
  }
  const own = comboIndex(hand[0], hand[1]);
  out[own] = Math.max(out[own], LIVE_FLOOR);
  return out;
}

export const postflopLabel = (kind: ActionKind, to: number): string => {
  const x = String(Math.round(to * 10) / 10);
  return kind === 'fold' ? 'Fold' : kind === 'check' ? 'Check' : kind === 'call' ? `Call ${x}bb` : kind === 'bet' ? `Bet ${x}bb` : kind === 'raise' ? `Raise ${x}bb` : `All-in ${x}bb`;
};

/**
 * The report without its raise when that raise leads to a pot without solved flops (`hasFlops`): the page says beside the buttons that a
 * real table has it. A hand that mostly raises plays its best other action instead.
 */
function playable(r: PreflopReport, spot: PlaySpot): PreflopReport {
  const i = r.actions.indexOf('raise'), pot = POT_OF[`${r.node.kind} raise`];
  if (i < 0 || !pot || hasFlops(spot, pot)) return r;
  const drop = <T>(x: readonly T[]): T[] => x.filter((_, a) => a !== i);
  const evVsFold = drop(r.evVsFold), left = drop(r.freq);
  const best = r.best.map((b, h) => (b === i ? evVsFold.reduce((top, e, a) => (e[h] > evVsFold[top][h] ? a : top), 0) : b > i ? b - 1 : b));
  const freq = left.map((f, a) => f.map((x, h) => (r.freq[i][h] < 0.5 ? x / left.reduce((s, y) => s + y[h], 0) : a === best[h] ? 1 : 0)));
  return { ...r, actions: drop(r.actions), sizes: drop(r.sizes), summary: drop(r.summary), evVsFold, freq, best };
}

type Losses = (node: number, opponent: Float64Array) => Promise<Float64Array | null>;
export type Phase = {
  sol: PostflopSolution;
  /** The ranges as the solver plays them, and the bot's as it plays (the same for the GTO bot). */
  reach: [Float64Array, Float64Array];
  played: Float64Array;
  /** Whether the solver's range at the start of the street holds the hand (others are in the solve with next to no weight). */
  known: [boolean[], boolean[]];
  loss: Losses;
  exploit: Losses;
  /** Turn and river: the street solved again with the player's own sizes. */
  again?: (own: OwnSize[]) => Promise<Pick<Phase, 'sol' | 'loss' | 'exploit'>>;
};

/** The table of a hand between the player and the bot: the view the page shows, the chips, and the question to the player. */
export function openTable(deps: Pick<PlayDeps, 'choose' | 'show'>, first: PlayView, start: Record<Who, number>, deadChips: number) {
  /** Chips in the middle that are not bets of the current street. */
  let dead = deadChips;
  /** Chips each has put in, ante left out. */
  const paid: Record<Who, number> = { ...first.bet };
  const t = {
    v: first,
    paid,
    show(over: Partial<PlayView> = {}) {
      t.v = { ...t.v, ...over };
      t.v = { ...t.v, pot: dead + t.v.bet.hero + t.v.bet.bot, stack: { hero: start.hero - paid.hero, bot: start.bot - paid.bot } };
      deps.show(t.v);
    },
    putTo(w: Who, to: number) {
      paid[w] += to - t.v.bet[w];
      t.v = { ...t.v, bet: { ...t.v.bet, [w]: to } };
    },
    record(d: PlayDecision) { t.v = { ...t.v, log: [...t.v.log, d] }; },
    /** The bets of the street go to the middle. */
    collect() {
      dead += t.v.bet.hero + t.v.bet.bot;
      t.v = { ...t.v, bet: { hero: 0, bot: 0 } };
    },
    async askHero(options: PlayOption[], size?: SizeRange): Promise<Choice> {
      t.show({ status: 'ask', ask: { street: t.v.street, options, pot: t.v.pot, toCall: Math.min(t.v.stack.hero, Math.max(0, t.v.bet.bot - t.v.bet.hero)), ...(size ? { size } : {}) } });
      const i = await deps.choose(t.v);
      if (!fits(i, options, size)) throw new Error('Lựa chọn không hợp lệ');
      t.show({ status: 'think', ask: null });
      return i;
    },
  };
  return t;
}
type Table = ReturnType<typeof openTable>;

/** Plays one hand to the end. `heroOpens`: the player sits in the opener's seat, else in the BB. Same seed and choices, same cards. */
export async function playHand(spot: PlaySpot, heroOpens: boolean, seed: number, deps: PlayDeps, opponent: Bot = GTO_BOT): Promise<PlayView> {
  const rand = rng(seed);
  const game = playGame(spot), k = spot.opener, bbs = bbSeat(spot);
  /** Heads-up every deal is played: a fold of the SB is part of the match. At the full table it would end the hand before the player acts. */
  const allDeals = spot.players === 2;
  const res = await deps.preflop(game, k);
  const flawed = isFlawed(opponent);
  /** The bot's nodes: as it plays; the player's: what each action is worth against it. */
  const pushFold = game.allowRaise === false, strays = !!flawsOf(opponent, pushFold);
  const real = strays ? await deps.exploit(game, k, opponent, !heroOpens) : res;
  const seatOf = (w: Who) => ((w === 'hero') === heroOpens ? k : bbs);
  const live = preflopSizes(game, k).allIn;
  const pots = new Map(spot.pots.map((p) => [p, preflopSpot(game, res, bbs, p, true)]));
  const realPots = strays ? new Map(spot.pots.map((p) => [p, botSpot(game, res, real, p, !heroOpens)])) : pots;
  /** The range the postflop solution of the pot was made for holds class `cls` in that seat. */
  const holds = (s: PreflopSpot | null | undefined, seat: number, cls: number) => !!s && s.ranges[s.seats.indexOf(seat)][cls] > 0;
  /** How often the opener plays class `cls` as a raise or limp the postflop solution knows, or all-in. */
  const opens = (cls: number) => res.open.actions.reduce((s, a, i) =>
    s + (a === 'allin' || (a !== 'fold' && holds(pots.get(a === 'raise' ? 'srp' : 'limpPot'), k, cls)) ? res.open.freq[i][cls] : 0), 0);
  const { cards, deck } = deal(heroOpens || allDeals ? null : opens, rand);
  const pick2 = (w: Who) => cards[seatOf(w) === k ? 0 : 1];
  const blind = (seat: number) => (seat === bbs ? 1 : seat === bbs - 1 ? 0.5 : 0);

  const first: PlayView = {
    seed, spot, opponent, hero: { seat: seatOf('hero'), cards: pick2('hero') }, bot: { seat: seatOf('bot'), cards: pick2('bot') },
    heroOop: inPosition(game.n, k, bbs) === heroOpens, street: 'preflop', board: [], pot: 0,
    bet: { hero: blind(seatOf('hero')), bot: blind(seatOf('bot')) }, stack: { hero: 0, bot: 0 }, log: [], status: 'think', ask: null, result: null,
  };
  const start = { hero: live[seatOf('hero')], bot: live[seatOf('bot')] };
  // heads-up both have what the shorter one can put in; at the full table the opener keeps the ante the BB has paid
  if (allDeals) start.hero = start.bot = Math.min(start.hero, start.bot);
  const t = openTable(deps, first, start, 1 + (k === bbs - 1 ? 0 : 0.5));

  const finish = (end: 'fold' | 'showdown', winner: Who | null): PlayView => {
    // an uncalled part of a bet goes back first
    const matched = Math.min(t.paid.hero, t.paid.bot);
    const anteOf = (w: Who) => (seatOf(w) === bbs ? 1 : 0);
    const lostBlind = k === bbs - 1 ? 0 : 0.5;
    const pot = 2 * matched + 1 + lostBlind;
    const net = (winner === 'hero' ? pot : winner === null ? pot / 2 : 0) - matched - anteOf('hero');
    const excess = Math.max(t.paid.hero, t.paid.bot) - matched;
    if (excess > 0) {
      const w: Who = t.paid.hero > t.paid.bot ? 'hero' : 'bot';
      t.paid[w] -= excess;
      t.v = { ...t.v, bet: { ...t.v.bet, [w]: Math.max(0, t.v.bet[w] - excess) } };
    }
    const graded = t.v.log.filter((d) => d.who === 'hero' && d.grade !== null);
    const lost = graded.reduce((s, d) => s + d.loss![d.chosen], 0);
    const exploits = t.v.log.filter((d) => d.exploit?.grade);
    const exploitLost = exploits.reduce((s, d) => s + d.exploit!.loss![d.chosen], 0);
    // the pot goes to the winner: the stacks shown are those of the next hand (B-101)
    for (const w of ['hero', 'bot'] as const) t.paid[w] -= winner === null ? pot / 2 : winner === w ? pot : 0;
    t.show({ status: 'done', ask: null, result: { end, winner, net, lost, graded: graded.length, exploitLost, exploitGraded: exploits.length } });
    return t.v;
  };
  const showdown = async (): Promise<PlayView> => {
    while (t.v.board.length < 5) {
      t.show({ runout: true });
      await deps.pause?.();
      const n = t.v.board.length ? 1 : 3;
      const cards = Array.from({ length: n }, () => deck.pop()!);
      if (n === 3) cards.sort((a, b) => b - a);
      t.show({ board: [...t.v.board, ...cards], street: n === 3 ? 'flop' : t.v.board.length === 3 ? 'turn' : 'river' });
      if (t.v.board.length === 5) await deps.pause?.();
    }
    const score = (w: Who) => evaluate([...t.v[w].cards, ...t.v.board]);
    const d = score('hero') - score('bot');
    return finish('showdown', d > 0 ? 'hero' : d < 0 ? 'bot' : null);
  };

  // ---- preflop
  const whoIs = (seat: number): Who => (seat === seatOf('hero') ? 'hero' : 'bot');
  const preflopStep = async (kind: PreflopNodeKind): Promise<ActionKind> => {
    const node: PreflopNode = isOpenerHero(kind) ? { kind, hero: k, opener: k, responder: bbs } : { kind, hero: bbs, opener: k };
    const who = whoIs(node.hero), cls = classOf(...t.v[who].cards);
    const full = preflopReport(res, node), r = playable(full, spot);
    const labels = actionLabels(r), chips = (x: number) => fmtBb(allDeals ? Math.round(10 * x) / 10 : x); // heads-up stacks are any number of bb
    const cap = Math.min(start.hero, start.bot);
    const to = r.actions.map((a, i) => (a === 'fold' ? t.v.bet[who] : a === 'call' ? Math.min(t.v.bet[other(who)], start[who]) : a === 'allin' ? start[who] : r.sizes[i]));
    const options = r.actions.map((a, i): PlayOption => ({ label: a === 'call' && to[i] - t.v.bet[who] > 0 && kind !== 'rfi' ? `Call ${chips(Math.min(to[i], cap) - t.v.bet[who])}bb` : a === 'allin' && allDeals ? `All-in ${chips(to[i])}bb` : labels[i], kind: a === 'call' && kind === 'vsLimp' ? 'check' : a, adds: to[i] - t.v.bet[who] }));
    const freq = r.freq.map((f) => f[cls]);
    const versus = strays ? playable(preflopReport(real, node), spot) : r;
    // the hand must still be in the range the postflop solution was made for
    const stays = (i: number) => {
      const a = r.actions[i];
      if (a === 'fold' && kind === 'rfi') return allDeals; // else only hands the bot opens are dealt
      const pot = POT_OF[`${kind} ${a}`];
      return !pot || holds(realPots.get(pot), node.hero, cls);
    };
    const chosen = who === 'hero' ? (await t.askHero(options)) as number : botChoice(versus.freq.map((f) => f[cls]), rand, stays);
    const s = scorePreflop(r, cls, chosen);
    const reached = r.reach === null || r.reach[cls] >= 0.005;
    // facing an all-in what a call is worth does not depend on how the hand got here
    const facesJam = r.actions.length === 2 && r.actions.includes('fold') && r.actions.includes('call');
    const top = s.ev[s.best];
    // a hand the solver would not bring here, or whose own main action "loses" chips, has no reliable EV
    const unsure: NoGrade | undefined = !reached ? (facesJam ? undefined : 'offRange') : freq.some((f, i) => f >= 0.25 && top - s.ev[i] >= 0.3) ? 'unstable' : undefined;
    // the softened losses are for grading the player; the bot's are the plain EV gaps (review.ts botPlay)
    const fair = who === 'hero' ? fairPreflop(r, cls, chosen) : null;
    const noGrade: NoGrade | undefined = unsure ?? (fair && !fair.grade ? 'model' : undefined);
    const loss = noGrade ? null : fair ? fair.loss : s.ev.map((e) => Math.max(0, top - e));
    const seen = { who, street: 'preflop' as const, options, chosen, pot: t.v.pot, freq: reached ? freq : null, loss, node };
    // `stays` knows the ranges of this opponent: another type with a flaw here also calls with hands that this one never does
    const oddsFor = (b: Bot) => {
      const all = preflopPlay(res, kind, b, cls, pushFold)?.filter((_, i) => r.actions.includes(full.actions[i]));
      const own = all?.some((f) => f > 0) ? all : null; // null too for a hand that only makes the raise left out
      return botOdds(own ?? freq, own && b !== opponent ? (i) => r.actions[i] === 'call' || stays(i) : stays)[chosen];
    };
    if (who === 'bot') t.record({ ...seen, grade: null, odds: BOTS.map(oddsFor), asGto: botOdds(freq, stays), ...(strays ? { played: versus.freq.map((f) => f[cls]) } : {}) });
    else {
      const own = { loss, grade: noGrade ? null : fair!.grade, noGrade, best: s.best };
      let exploit: ExploitGrade = own;
      if (strays) {
        const { loss, grade, best } = fairExploit(r, versus, cls, chosen);
        exploit = noGrade ? { loss: null, grade: null, noGrade } : { loss, grade, best };
      }
      t.record({ ...seen, ...own, ...(!noGrade && fair!.note ? { note: fair!.note } : {}), ...(flawed ? { exploit } : {}) });
    }
    t.putTo(who, to[chosen]);
    t.show();
    return r.actions[chosen];
  };
  t.show();
  const openerWho = whoIs(k), bb = whoIs(bbs);
  let called: CalledPot | null = null;
  const open = await preflopStep('rfi');
  if (open === 'fold') return finish('fold', bb);
  if (open === 'allin') return (await preflopStep('vsJam')) === 'fold' ? finish('fold', openerWho) : showdown();
  const limped = open === 'call'; // only the SB may
  const answer = await preflopStep(limped ? 'vsLimp' : 'vsRaise');
  if (answer === 'fold') return finish('fold', openerWho);
  if (answer === 'allin') return (await preflopStep(limped ? 'vsLimpJam' : 'vs3betJam')) === 'fold' ? finish('fold', bb) : showdown();
  if (answer === 'call') called = limped ? 'limpPot' : 'srp';
  else {
    const back = await preflopStep(limped ? 'vsIso' : 'vs3bet');
    if (back === 'fold') return finish('fold', bb);
    if (back === 'allin') return (await preflopStep(limped ? 'vsLimpRaise' : 'vs4betJam')) === 'fold' ? finish('fold', openerWho) : showdown();
    called = limped ? 'isoPot' : 'threeBetPot';
  }

  // ---- flop, turn, river
  const pre = pots.get(called)!, realPre = realPots.get(called)!;
  const seat = (p: 0 | 1): Who => whoIs(pre.seats[p]);
  const botSeat: 0 | 1 = seat(0) === 'bot' ? 0 : 1;
  t.collect();

  const { file, suits } = await drawFlop(deps, spot, called, [...cards[0], ...cards[1]], rand);
  const solved = fitPot(decodeFlop(file, suits, opponent.id), pre.pot);
  for (const c of solved.flop) deck.splice(deck.indexOf(c), 1);
  t.show({ street: 'flop', board: solved.flop.slice().sort((a, b) => b - a) });
  // a heads-up match has any stack, the flop file the nearest solved one: the ranges and the all-ins are those of this hand
  const flopSol = fitStack(solved.sol, solved.stack, pre.stack);
  const rangeOn = (s: typeof pre, p: 0 | 1) => Float64Array.from(flopSol.hands[p], (h) => s.ranges[p][classOf(...h.cards)]);
  const reach: Phase['reach'] = [rangeOn(pre, 0), rangeOn(pre, 1)];
  const phase: Phase = {
    sol: flopSol,
    reach,
    played: rangeOn(realPre, botSeat),
    known: knownOf(reach, 0),
    loss: async (node) => solved.loss.get(node) ?? null,
    // a pot this bot plays like the solver has no losses of its own
    exploit: async (node) => (solved.exploit.size ? solved.exploit : solved.loss).get(node) ?? null,
  };
  const end = await playStreets(t, phase, {
    deps, rand, opponent, seat, called, leader: pre.oopRaised ? 0 : 1, draw: () => deck.pop()!, easesTopPair: called === 'srp' && t.v.hero.seat === bbs,
  });
  return end === 'showdown' ? showdown() : finish('fold', other(end.folder));
}

const knownOf = (reach: Phase['reach'], floor: number) => reach.map((r) => Array.from(r, (w) => w > floor)) as Phase['known'];

/** A street solved live: `config` gives its game for the player's own sizes so far. `played`: weight of the bot's hands as it plays, by combo index (none: as solved). */
export async function livePhase(
  deps: Pick<PlayDeps, 'solve'>, config: (own: OwnSize[]) => PostflopConfig, limits: SolveLimits, skew: PlayerSkew, played?: (combo: number) => number,
): Promise<Phase> {
  const solve = async (own: OwnSize[]) => {
    const next = await deps.solve(config(own), limits);
    const losses = (s?: PlayerSkew): Losses => async (node, villain) => {
      const n = next.sol.nodes[node] as PostflopNode & { type: 'decision' };
      return lossOf(await next.actionEv(node, villain, s), next.sol.hands[n.player].length);
    };
    return { sol: next.sol, loss: losses(), exploit: losses(skew) };
  };
  const first = await solve([]);
  const reach = [0, 1].map((p) => Float64Array.from(first.sol.hands[p], (h) => h.weight)) as Phase['reach'];
  return {
    ...first, again: solve, reach, known: knownOf(reach, LIVE_FLOOR),
    played: Float64Array.from(first.sol.hands[skew.player], (h) => (played ? played(comboIndex(...h.cards)) : h.weight)),
  };
}

/** What the streets need to know of the hand besides the table and the first solution. */
export interface StreetsOf {
  deps: Pick<PlayDeps, 'solve'>;
  rand: () => number;
  opponent: Bot;
  /** The pot the flop was dealt in; absent: not one of the bot game's (the GTO bot plays it). */
  called?: CalledPot;
  /** Who sits out of position (0) and in position (1). */
  seat(p: 0 | 1): Who;
  /** Who bet or raised last before the first street. */
  leader: 0 | 1 | null;
  /** The next board card. */
  draw(): number;
  /** Exploitability (% pot) up to which a solve is good enough to grade with (default MAX_ROUGH). */
  maxRough?: number;
  /** The opponent does not go all-in over a bet for more than this many pots: with few sizes in the tree it would do so too often. */
  maxJam?: number;
  /** What the results of a street that starts with this pot and stack are worth, when not their chips (ICM). */
  worth?: (pot: number, stack: number) => PostflopConfig['utility'];
  /** The player's calls with top pair on the flop are graded mildly (fairGrade.ts). */
  easesTopPair?: boolean;
}

/** Plays the streets from the one `phase` was solved for: who folds, or that the hands are shown (the board may not be complete). */
export async function playStreets(t: Table, phase: Phase, { deps, rand, opponent, called, seat, leader, draw, worth, easesTopPair, maxRough = MAX_ROUGH, maxJam = Infinity }: StreetsOf): Promise<'showdown' | { folder: Who }> {
  const botSeat: 0 | 1 = seat(0) === 'bot' ? 0 : 1, flawed = isFlawed(opponent);
  const skew = { player: botSeat, skew: postOf(opponent, called) };
  for (let s = t.v.board.length - 3; ; s++) {
    const street = STREETS[s];
    const end = await playStreet(phase, street);
    if (end.type === 'fold') return { folder: seat(end.folder) };
    // with a size of the player's own the chips can be in before the solved line is all-in, or the other way round
    if (end.type === 'showdown' || Math.min(t.v.stack.hero, t.v.stack.bot) < 0.05) return 'showdown';
    t.collect();
    leader = end.leader;
    const card = draw();
    const board = [...t.v.board, card];
    t.show({ street: STREETS[s + 1], board });
    const { sol, reach, played } = phase;
    const range = (p: 0 | 1) => liveRange(sol, p, reach[p], board, t.v[seat(p)].cards, flawed && p === botSeat ? played : undefined);
    const pot = t.v.pot, stack = Math.min(t.v.stack.hero, t.v.stack.bot);
    const base = { board, pot, stack, ranges: [range(0), range(1)] as [Float64Array, Float64Array], utility: worth?.(pot, stack) };
    const was = new Map(sol.hands[botSeat].map(({ cards: [a, b] }, h) => [comboIndex(a, b), played[h]]));
    phase = await livePhase(deps, (own) => liveConfig({ ...base, own }), LIVE_LIMITS[STREETS[s + 1] as 'turn' | 'river'], skew, flawed ? (c) => was.get(c) ?? 0 : undefined);
  }

  /** One betting round. Leaves the ranges that reach its end in `ph.reach`. */
  async function playStreet(ph: Phase, street: Street): Promise<{ type: 'fold'; folder: 0 | 1 } | { type: 'showdown' } | { type: 'chance' | 'runout'; leader: 0 | 1 | null }> {
    /** How much of each range takes the line so far on this street (counted also where `nextReach` keeps the range as it was). */
    const share = [1, 1];
    /** The same for the bot's range as it really plays. */
    let playedShare = 1;
    const equity = ph.sol.hands[botSeat].map((h) => h.equity);
    const hand = [0, 1].map((p) => handIndex(ph.sol, p as 0 | 1, t.v[seat(p as 0 | 1)].cards));
    /** At the start of the street: the shorter stack and the pot. */
    const behind = Math.min(t.v.stack.hero, t.v.stack.bot), startPot = t.v.pot;
    /** The solved actions so far. */
    const line: { kind: ActionKind; to: number }[] = [];
    /** A flop bet of the player's own size was answered as another one: the chips are no longer those of the solved line. */
    let off = false;
    /** The bot takes a very small bet as a check: it does not fold. */
    let noFold = false;
    /** The bet the bot faces is bigger than every solved size (shares of the pot). */
    let over: { share: number; solved: number } | undefined;
    /** The player's own size, once the street is solved again with it. */
    let own: number | null = null;
    /** All of his own sizes on this street: a later solve must keep the earlier ones, or its tree lacks the line so far. */
    const owns: OwnSize[] = [];
    let last: 0 | 1 | null = null;
    for (let id = 0; ;) {
      const { sol } = ph;
      const n: PostflopNode = sol.nodes[id];
      if (n.type === 'chance' || n.type === 'runout') return { type: n.type, leader: last };
      if (n.type === 'fold') return { type: 'fold', folder: n.folder };
      if (n.type !== 'decision') return { type: n.type };
      const p = n.player, who = seat(p), h = hand[p], nh = sol.hands[p].length;
      const mine = t.v.bet[who], facing = t.v.bet[other(who)];
      /** What each action brings the bet of the street to, in steps of 0.1bb. */
      const tos = n.actions.map(({ kind, to }) => {
        if (kind === 'fold' || kind === 'check') return mine;
        if (kind === 'call') return facing;
        const x = round1(off && n.x[1 - p] > 0 ? (to * facing) / n.x[1 - p] : to); // off the solved line a raise keeps its share of the bet
        return kind === 'allin' || (off && x > ALLIN_FROM * behind) ? behind : x;
      });
      if (own !== null) {
        // the solver lifts a minimum raise by the rounding of the bet it answers: the solved size is still the one he typed
        const typed: number = own, gap = (a: number): number => (['bet', 'raise'].includes(n.actions[a].kind) ? Math.abs(tos[a] - typed) : Infinity);
        const near = tos.reduce((b, _, a) => (gap(a) < gap(b) ? a : b), 0);
        if (gap(near) < 0.151) tos[near] = typed;
      }
      const strategy = over ? facingMore(n.strategy, ph.reach[p], sol.hands[p].map((x) => x.equity), n.actions.findIndex((a) => a.kind === 'fold'), n.actions.findIndex((a) => a.kind === 'call'), over) : n.strategy;
      const kinds = n.actions.map((a, i) => (a.kind === 'raise' && tos[i] === behind ? 'allin' : a.kind));
      const all = kinds.map((kind, i): PlayOption => ({ label: postflopLabel(kind, kind === 'call' ? facing - mine : tos[i]), kind, adds: Math.max(0, tos[i] - mine) }));
      /** Actions that exist with the real chips: off the solved line a raise can be too small, or the same as the all-in. */
      const raises = (i: number) => !['fold', 'check', 'call'].includes(kinds[i]);
      const real = all.flatMap((_, i) => (!off || !raises(i) || (tos[i] >= Math.min(behind, 2 * facing - mine) - 0.05 && tos[i] > facing && tos.indexOf(tos[i]) === i) ? [i] : []));
      const options = real.map((i) => all[i]);
      const ofReal = <T,>(x: readonly T[]): T[] => real.map((i) => x[i]);
      /** OOP may lead into the last aggressor here. */
      const lead = id === 0 && leader === 1;
      const flawOf = (b: Bot) => (lead ? skewLead(postOf(b, called)[street]) : postOf(b, called)[street]), flaw = flawOf(opponent);
      /** What a call pays, with the chips really on the table. */
      const price = Math.max(0, facing - mine) / (t.v.pot + Math.max(0, facing - mine));
      let i = 0;
      /** Chips of a flop size of the player's own, in place of those of the solved action. */
      let paidTo: number | null = null;
      if (real.length > 1) {
        const inRange = h >= 0 && ph.known[p][h];
        const freq = h >= 0 ? n.actions.map((_, a) => strategy[a * nh + h]) : null;
        const pot = t.v.pot, opponent = ph.reach[1 - p];
        const thin = share[1 - p] < THIN_SHARE;
        // asked for while the player thinks; a failure only costs the grade
        const ask = (f: Losses, reach: Float64Array) => (h >= 0 ? f(id, reach).catch(() => null) : null);
        const pending = ask(ph.loss, opponent), exploits = flawed && who === 'hero' ? ask(ph.exploit, ph.played) : null;
        const mineOf = async (losses: Promise<Float64Array | null> | null) => {
          const all = await losses;
          const mine = all && n.actions.map((_, a) => all[a * nh + h]);
          return mine && mine.every(Number.isFinite) ? mine : null;
        };
        const seen = { who, street, options, pot, equity: h >= 0 ? sol.hands[p][h].equity : undefined };
        if (who === 'bot') {
          const loss = await mineOf(pending);
          // the frequencies are unfinished on a line the player's range hardly ever takes, or in a solve cut short: keep to the good actions
          const guard = !over && (thin || sol.exploitability > maxRough) ? loss : null;
          const open = (a: number) => real.includes(a) && !(noFold && kinds[a] === 'fold') && !(kinds[a] === 'allin' && facing > mine && tos[a] - facing > maxJam * pot);
          const good = (a: number) => open(a) && (!guard || guard[a] <= POT_LIMITS.noise * pot);
          if (freq) {
            const kept = freq.map((f, a) => (good(a) ? (guard ? Math.max(f, MIN_BOT_FREQ) : f) : 0)), sum = kept.reduce((s, f) => s + f, 0);
            const call = Math.max(0, kinds.indexOf('call'));
            const base = Float64Array.from(kept, (f, a) => (sum > 0 ? f / sum : a === call ? 1 : 0));
            const played = [...skewStrategy(flaw, kinds, [equity[h]], base, price)];
            i = botChoice(played, rand, open);
            const odds = BOTS.map((b) => botOdds([...skewStrategy(flawOf(b), kinds, [equity[h]], base, price)], open)[i]);
            t.record({ ...seen, chosen: real.indexOf(i), freq: off ? null : ofReal(freq), loss: loss && !off ? ofReal(loss) : null, grade: null, odds, asGto: ofReal(botOdds([...base])), ...(flaw ? { played: ofReal(played) } : {}), ...(guard ? { rare: true as const } : {}) });
          } else t.record({ ...seen, chosen: 0, freq, loss, grade: null });
          noFold = false;
        } else {
          const size = n.actions.some((_, a) => raises(a)) ? ownSize(mine, facing, pot, behind) : null;
          const answer: Choice = own === null ? await t.askHero(options, size ?? undefined) : { to: own };
          let to: number | null = null;
          if (typeof answer === 'number') i = real[answer];
          else {
            to = answer.to > ALLIN_FROM * behind ? behind : round1(answer.to);
            const same = real.find((a) => raises(a) && Math.abs(tos[a] - to!) < 0.051);
            if (same !== undefined) { i = same; to = null; }
          }
          if (to !== null && own === null && ph.again && !off && to < behind) {
            // turn and river: the street is solved again with this size, so the bot answers it and it is graded like the others
            owns.push({ player: p, kind: size!.kind, share: shareAt(n.x, p, startPot, to), raises: line.filter((x) => x.kind === 'bet' || x.kind === 'raise' || x.kind === 'allin').length });
            // a solve that fails costs the grade, not the hand: the size is answered as the nearest solved one
            const next = await ph.again(owns).catch((e) => { if ((e as Error)?.name === 'AbortError') throw e; return null; });
            const at = next && follow(next.sol, line);
            if (next && at !== null) { Object.assign(ph, next); id = at; own = to; continue; }
          }
          own = null;
          const no: NoGrade | undefined = to !== null || off ? 'size' : undefined;
          if (to !== null) {
            // the flop is solved ahead: the bot answers as to one of the solved sizes around this one
            // off the solved line the share comes from the real bets, not from those of the solved node
            const bets: [number, number] = p === 0 ? [mine, facing] : [facing, mine];
            const near = closestSize(n, startPot, shareAt(off ? bets : n.x, p, startPot, to), rand)!;
            i = near.action;
            noFold = near.passive;
            over = near.over;
            off = true;
            paidTo = to;
          }
          const loss = no ? null : await mineOf(pending);
          const why = (x: number[] | null, rare: boolean): NoGrade | undefined => no ?? (h < 0 ? 'offRange' : !x || sol.exploitability > maxRough ? 'unstable' : rare ? 'thin' : undefined);
          const rough: NoGrade | undefined = loss && inRange && unfinished(loss[i], pot, freq![i]) ? 'unstable' : undefined;
          const noGrade = why(loss, thin) ?? rough;
          // the BB's range has no sets here, so the solver raises top pair where players call (fairGrade.ts)
          const capped = POT_LIMITS.inaccuracy * pot * 0.99;
          const eased = !noGrade && easesTopPair && street === 'flop' && kinds[i] === 'call' && facing < behind && loss![i] > capped && topPairOrBetter(t.v.hero.cards, t.v.board);
          if (eased) loss![i] = capped;
          let exploit: ExploitGrade | undefined;
          if (flawed) {
            const x = no ? null : await mineOf(exploits), none = why(x, playedShare < THIN_SHARE) ?? rough; // the exploit is valued on the same unfinished branch
            const grade = none ? null : exploitGrade(kinds, x!.map((l, a) => (real.includes(a) ? l : Infinity)), i, pot, thin, loss && loss[i], !!flaw?.call && (seen.equity ?? 1) < 0.5);
            exploit = { loss: x && ofReal(x), noGrade: none ?? (grade ? undefined : thin ? 'thin' : 'unstable'), grade };
          }
          const kind: ActionKind = to === behind ? 'allin' : size?.kind ?? 'bet';
          const typed = to === null ? null : { label: postflopLabel(kind, to), kind, adds: to - mine };
          t.record({
            ...seen, ...(typed ? { options: [...options, typed] } : {}), chosen: typed ? options.length : real.indexOf(i), freq: inRange && !no ? ofReal(freq!) : null, loss: loss && ofReal(loss),
            noGrade, grade: noGrade ? null : potGrade(loss![i], pot, inRange ? freq![i] : 0), ...(eased ? { note: TOP_PAIR_NOTE } : {}), ...(exploit ? { exploit } : {}),
          });
        }
        if (flawed && p === botSeat) {
          const s = skewStrategy(flaw, kinds, equity, strategy, price);
          playedShare *= shareOf(ph.played, s, i);
          ph.played = nextReach(ph.played, (x) => s[i * nh + x]);
        }
        share[p] *= shareOf(ph.reach[p], strategy, i);
        ph.reach[p] = nextReach(ph.reach[p], (x) => strategy[i * nh + x]);
        if (who === 'bot') over = undefined;
      } else {
        // no bet size fits: a check without a choice
        i = real[0];
        t.record({ who, street, options, chosen: 0, pot: t.v.pot, freq: null, loss: null, grade: null });
      }
      const act = n.actions[i];
      if (act.kind === 'bet' || act.kind === 'raise' || (act.kind === 'allin' && act.to > n.x[1 - p] + 1e-9)) last = p;
      if (act.kind !== 'fold' && act.kind !== 'check') t.putTo(who, paidTo ?? tos[i]);
      t.show();
      line.push(act);
      id = act.child;
    }
  }
}

/** The node of a solved street after the actions of `line`; null: this tree does not have them. */
function follow(sol: PostflopSolution, line: readonly { kind: ActionKind; to: number }[]): number | null {
  let id = 0;
  for (const x of line) {
    const n = sol.nodes[id];
    const a = n.type === 'decision' ? n.actions.find((y) => y.kind === x.kind && Math.abs(y.to - x.to) < 0.01) : undefined;
    if (!a) return null;
    id = a.child;
  }
  return id;
}

/**
 * The two hands ([opener, BB]) and the rest of the deck. `opens` (the bot is the opener): how often it opens a class; only
 * deals where it does are kept, as the hand would end at once otherwise. Both hands are drawn again each time, which keeps
 * the player's cards as likely as they are when such an opener opens.
 */
export function deal(opens: ((cls: number) => number) | null, rand: () => number): { cards: [[number, number], [number, number]]; deck: number[] } {
  for (;;) {
    const deck = Array.from({ length: 52 }, (_, c) => c);
    for (let i = 51; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    const a: [number, number] = [deck.pop()!, deck.pop()!], b: [number, number] = [deck.pop()!, deck.pop()!];
    if (!opens || rand() < opens(classOf(...a))) return { cards: [a, b], deck };
  }
}

/**
 * A solved flop that shares no card with the four dealt, with its suits renamed at random. Flop and renaming are drawn
 * again together: keeping the flop and drawing only new suits would forget that dealt ranks are less likely to come, and
 * pocket pairs would flop nearly twice as many sets (QA T-11a P-1).
 */
export async function drawFlop(deps: Pick<PlayDeps, 'flop' | 'seen'>, spot: PlaySpot, pot: CalledPot, dealt: number[], rand: () => number) {
  for (;;) {
    const i = Math.floor(rand() * flopsOf(pot));
    if (deps.seen?.(spot, pot, i)) continue;
    const file = await deps.flop(spot, pot, i);
    const flop = flopCards(file);
    const suits = SUIT_MAPS[Math.floor(rand() * SUIT_MAPS.length)];
    if (!flop.some((c) => dealt.includes(mapCard(suits, c)))) return { file, suits };
  }
}
