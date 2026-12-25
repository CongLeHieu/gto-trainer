// One heads-up hand against the GTO bot (T-11a, docs/BOTS.md): preflop from the shipped preflop solution, the flop from a
// solved set (flopSet.ts), turn and river solved live from the ranges that reach them. The bot samples the solver's
// frequencies and never looks at the player's cards; every choice of the player is graded by its EV loss.
// A flawed bot (T-11b, bots.ts) plays the same solutions with its flaw on top: its range is then followed twice, as the solver
// would bring it (for the solves and the GTO grade) and as it really plays (for the grade against the best exploit).
// Pure: the page passes the loaders, the live solver and the function that asks the player (PlayDeps).
import { rng } from '../cards';
import { DrillGrade } from '../drill';
import { actionLabels, pfLosses, scorePreflop } from '../drillPreflop';
import { evaluate } from '../evaluator';
import { classOf } from '../hands';
import { fmtBb } from '../format';
import { CalledPot, inPosition, PreflopGame, preflopSizes } from '../preflop';
import { isOpenerHero, PreflopNode, PreflopNodeKind, preflopReport } from '../preflopStudy';
import type { PreflopSolution } from '../preflopService';
import { ActionKind, comboIndex, handIndex, mapCard, NUM_COMBOS, PostflopConfig, PostflopNode, PostflopSolution, Street, STREETS } from '../postflop/postflop';
import { MIN_RANGE_WEIGHT, PreflopSpot, preflopSpot } from '../postflop/preflopSpot';
import { PlayerSkew, skewLead, skewStrategy } from '../postflop/skew';
import { Bot, BOTS, botSpot, GTO_BOT, isFlawed, preflopPlay, Solution } from './bots';
import { decodeFlop, fitStack, flopCards, lossOf, SUIT_MAPS } from './flopSet';
import { bbSeat, flopsOf, LIVE_LIMITS, liveConfig, playGame, PlaySpot } from './spots';

/** The called pot an action leads to ("node action"), where the hand must be in the range its postflop solution was made for. */
const POT_OF: Partial<Record<string, CalledPot>> = {
  'rfi raise': 'srp', 'rfi call': 'limpPot', 'vsRaise call': 'srp', 'vsRaise raise': 'threeBetPot', 'vs3bet call': 'threeBetPot',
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
export type NoGrade = 'offRange' | 'thin' | 'unstable';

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
  /** Postflop: equity of the hand against the other player's whole range at the start of the street. */
  equity?: number;
}

export interface Ask { street: PlayStreet; options: PlayOption[]; pot: number; toCall: number }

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

export interface PlayDeps {
  preflop(game: PreflopGame, opener: number): Promise<PreflopSolution>;
  /** The sub-game with the bot's preflop flaws and the player's best response to them (bots.ts exploitPreflop). */
  exploit(game: PreflopGame, opener: number, bot: Bot, botOpens: boolean): Promise<Solution>;
  flop(spot: PlaySpot, pot: CalledPot, i: number): Promise<unknown>;
  solve(config: PostflopConfig, limits: { targetExploitability: number; maxIterations: number; maxMs: number }): Promise<LiveSolve>;
  /** Asks the player: the index of an option. */
  choose(view: PlayView): Promise<number>;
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

const postflopLabel = (kind: ActionKind, to: number): string => {
  const x = String(Math.round(to * 10) / 10);
  return kind === 'fold' ? 'Fold' : kind === 'check' ? 'Check' : kind === 'call' ? `Call ${x}bb` : kind === 'bet' ? `Bet ${x}bb` : kind === 'raise' ? `Raise ${x}bb` : `All-in ${x}bb`;
};

type Losses = (node: number, opponent: Float64Array) => Promise<Float64Array | null>;
type Phase = {
  sol: PostflopSolution;
  /** The ranges as the solver plays them, and the bot's as it plays (the same for the GTO bot). */
  reach: [Float64Array, Float64Array];
  played: Float64Array;
  /** Whether the solver's range at the start of the street holds the hand (others are in the solve with next to no weight). */
  known: [boolean[], boolean[]];
  loss: Losses;
  exploit: Losses;
};

/** Plays one hand to the end. `heroOpens`: the player sits in the opener's seat, else in the BB. Same seed and choices, same cards. */
export async function playHand(spot: PlaySpot, heroOpens: boolean, seed: number, deps: PlayDeps, opponent: Bot = GTO_BOT): Promise<PlayView> {
  const rand = rng(seed);
  const game = playGame(spot), k = spot.opener, bbs = bbSeat(spot);
  /** Heads-up every deal is played: a fold of the SB is part of the match. At the full table it would end the hand before the player acts. */
  const allDeals = spot.players === 2;
  const res = await deps.preflop(game, k);
  const flawed = isFlawed(opponent);
  /** The bot's nodes: as it plays; the player's: what each action is worth against it. */
  const real = opponent.pre ? await deps.exploit(game, k, opponent, !heroOpens) : res;
  const seatOf = (w: Who) => ((w === 'hero') === heroOpens ? k : bbs);
  const live = preflopSizes(game, k).allIn;
  const pots = new Map(spot.pots.map((p) => [p, preflopSpot(game, res, bbs, p)]));
  const realPots = opponent.pre ? new Map(spot.pots.map((p) => [p, botSpot(game, res, real, p, !heroOpens)])) : pots;
  /** The range the postflop solution of the pot was made for holds class `cls` in that seat. */
  const holds = (s: PreflopSpot | null | undefined, seat: number, cls: number) => !!s && s.ranges[s.seats.indexOf(seat)][cls] > 0;
  /** How often the opener plays class `cls` as a raise or limp the postflop solution knows, or all-in. */
  const opens = (cls: number) => res.open.actions.reduce((s, a, i) =>
    s + (a === 'allin' || (a !== 'fold' && holds(pots.get(a === 'raise' ? 'srp' : 'limpPot'), k, cls)) ? res.open.freq[i][cls] : 0), 0);
  const { cards, deck } = deal(heroOpens || allDeals ? null : opens, rand);
  const pick2 = (w: Who) => cards[seatOf(w) === k ? 0 : 1];
  const blind = (seat: number) => (seat === bbs ? 1 : seat === bbs - 1 ? 0.5 : 0);

  let v: PlayView = {
    seed, spot, opponent, hero: { seat: seatOf('hero'), cards: pick2('hero') }, bot: { seat: seatOf('bot'), cards: pick2('bot') },
    heroOop: inPosition(game.n, k, bbs) === heroOpens, street: 'preflop', board: [], pot: 0,
    bet: { hero: blind(seatOf('hero')), bot: blind(seatOf('bot')) }, stack: { hero: 0, bot: 0 }, log: [], status: 'think', ask: null, result: null,
  };
  /** Chips in the middle that are not bets of the current street. */
  let dead = 1 + (k === bbs - 1 ? 0 : 0.5);
  const start = { hero: live[seatOf('hero')], bot: live[seatOf('bot')] };
  // heads-up both have what the shorter one can put in; at the full table the opener keeps the ante the BB has paid
  if (allDeals) start.hero = start.bot = Math.min(start.hero, start.bot);
  /** Chips each has put in, ante left out. */
  const paid: Record<Who, number> = { ...v.bet };
  const show = (over: Partial<PlayView> = {}) => {
    v = { ...v, ...over };
    v = { ...v, pot: dead + v.bet.hero + v.bet.bot, stack: { hero: start.hero - paid.hero, bot: start.bot - paid.bot } };
    deps.show(v);
  };
  const putTo = (w: Who, to: number) => {
    paid[w] += to - v.bet[w];
    v = { ...v, bet: { ...v.bet, [w]: to } };
  };
  const record = (d: PlayDecision) => { v = { ...v, log: [...v.log, d] }; };
  const askHero = async (options: PlayOption[]): Promise<number> => {
    show({ status: 'ask', ask: { street: v.street, options, pot: v.pot, toCall: Math.min(v.stack.hero, Math.max(0, v.bet.bot - v.bet.hero)) } });
    const i = await deps.choose(v);
    if (!(Number.isInteger(i) && i >= 0 && i < options.length)) throw new Error('Lựa chọn không hợp lệ');
    show({ status: 'think', ask: null });
    return i;
  };

  const finish = (end: 'fold' | 'showdown', winner: Who | null): PlayView => {
    // an uncalled part of a bet goes back first
    const matched = Math.min(paid.hero, paid.bot);
    const anteOf = (w: Who) => (seatOf(w) === bbs ? 1 : 0);
    const lostBlind = k === bbs - 1 ? 0 : 0.5;
    const pot = 2 * matched + 1 + lostBlind;
    const net = (winner === 'hero' ? pot : winner === null ? pot / 2 : 0) - matched - anteOf('hero');
    const excess = Math.max(paid.hero, paid.bot) - matched;
    if (excess > 0) {
      const w: Who = paid.hero > paid.bot ? 'hero' : 'bot';
      paid[w] -= excess;
      v = { ...v, bet: { ...v.bet, [w]: Math.max(0, v.bet[w] - excess) } };
    }
    const graded = v.log.filter((d) => d.who === 'hero' && d.grade !== null);
    const lost = graded.reduce((s, d) => s + d.loss![d.chosen], 0);
    const exploits = v.log.filter((d) => d.exploit?.grade);
    const exploitLost = exploits.reduce((s, d) => s + d.exploit!.loss![d.chosen], 0);
    show({ status: 'done', ask: null, result: { end, winner, net, lost, graded: graded.length, exploitLost, exploitGraded: exploits.length } });
    return v;
  };
  const showdown = (): PlayView => {
    while (v.board.length < 5) v = { ...v, board: [...v.board, deck.pop()!] };
    const score = (w: Who) => evaluate([...v[w].cards, ...v.board]);
    const d = score('hero') - score('bot');
    return finish('showdown', d > 0 ? 'hero' : d < 0 ? 'bot' : null);
  };

  // ---- preflop
  const whoIs = (seat: number): Who => (seat === seatOf('hero') ? 'hero' : 'bot');
  const preflopStep = async (kind: PreflopNodeKind): Promise<ActionKind> => {
    const node: PreflopNode = isOpenerHero(kind) ? { kind, hero: k, opener: k, responder: bbs } : { kind, hero: bbs, opener: k };
    const who = whoIs(node.hero), cls = classOf(...v[who].cards);
    const r = preflopReport(res, node);
    const labels = actionLabels(r), chips = (x: number) => fmtBb(allDeals ? Math.round(10 * x) / 10 : x); // heads-up stacks are any number of bb
    const cap = Math.min(start.hero, start.bot);
    const to = r.actions.map((a, i) => (a === 'fold' ? v.bet[who] : a === 'call' ? Math.min(v.bet[other(who)], start[who]) : a === 'allin' ? start[who] : r.sizes[i]));
    const options = r.actions.map((a, i): PlayOption => ({ label: a === 'call' && to[i] - v.bet[who] > 0 && kind !== 'rfi' ? `Call ${chips(Math.min(to[i], cap) - v.bet[who])}bb` : a === 'allin' && allDeals ? `All-in ${chips(to[i])}bb` : labels[i], kind: a === 'call' && kind === 'vsLimp' ? 'check' : a, adds: to[i] - v.bet[who] }));
    const freq = r.freq.map((f) => f[cls]);
    const versus = opponent.pre ? preflopReport(real, node) : r;
    // the hand must still be in the range the postflop solution was made for
    const stays = (i: number) => {
      const a = r.actions[i];
      if (a === 'fold' && kind === 'rfi') return allDeals; // else only hands the bot opens are dealt
      const pot = POT_OF[`${kind} ${a}`];
      return !pot || holds(realPots.get(pot), node.hero, cls);
    };
    const chosen = who === 'hero' ? await askHero(options) : botChoice(versus.freq.map((f) => f[cls]), rand, stays);
    const s = scorePreflop(r, cls, chosen);
    const reached = r.reach === null || r.reach[cls] >= 0.005;
    const top = s.ev[s.best];
    // a hand the solver would not bring here, or whose own main action "loses" chips, has no reliable EV
    const noGrade: NoGrade | undefined = !reached ? 'offRange' : freq.some((f, i) => f >= 0.25 && top - s.ev[i] >= 0.3) ? 'unstable' : undefined;
    // the softened losses are for grading the player; the bot's are the plain EV gaps (review.ts botPlay)
    const loss = noGrade ? null : who === 'hero' ? pfLosses(r, cls).loss : s.ev.map((e) => Math.max(0, top - e));
    const seen = { who, street: 'preflop' as const, options, chosen, pot: v.pot, freq: reached ? freq : null, loss };
    // `stays` knows the ranges of this opponent: another type with a flaw here also calls with hands that this one never does
    const oddsFor = (b: Bot) => {
      const own = preflopPlay(res, kind, b, cls);
      return botOdds(own ?? freq, own && b !== opponent ? (i) => r.actions[i] === 'call' || stays(i) : stays)[chosen];
    };
    if (who === 'bot') record({ ...seen, grade: null, odds: BOTS.map(oddsFor), asGto: botOdds(freq, stays), ...(opponent.pre ? { played: versus.freq.map((f) => f[cls]) } : {}) });
    else {
      const own = { loss, grade: noGrade ? null : s.grade, noGrade, best: s.best };
      let exploit: ExploitGrade = own;
      if (opponent.pre) {
        const x = scorePreflop(versus, cls, chosen);
        exploit = noGrade ? { loss: null, grade: null, noGrade } : { loss: pfLosses(versus, cls).loss, grade: x.grade, best: x.best };
      }
      record({ ...seen, ...own, ...(flawed ? { exploit } : {}) });
    }
    putTo(who, to[chosen]);
    show();
    return r.actions[chosen];
  };
  show();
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
  const skew = { player: botSeat, skew: opponent.post };
  const collect = () => {
    dead += v.bet.hero + v.bet.bot;
    v = { ...v, bet: { hero: 0, bot: 0 } };
  };
  collect();

  const { file, suits } = await drawFlop(deps, spot, called, [...cards[0], ...cards[1]], rand);
  const solved = decodeFlop(file, suits, opponent.id);
  for (const c of solved.flop) deck.splice(deck.indexOf(c), 1);
  show({ street: 'flop', board: solved.flop.slice().sort((a, b) => b - a) });
  // a heads-up match has any stack, the flop file the nearest solved one: the ranges and the all-ins are those of this hand
  const flopSol = fitStack(solved.sol, solved.stack, pre.stack);
  const rangeOn = (s: typeof pre, p: 0 | 1) => Float64Array.from(flopSol.hands[p], (h) => s.ranges[p][classOf(...h.cards)]);
  const knownOf = (reach: Phase['reach'], floor: number) => reach.map((r) => Array.from(r, (w) => w > floor)) as Phase['known'];
  const reach: Phase['reach'] = [rangeOn(pre, 0), rangeOn(pre, 1)];
  let phase: Phase = {
    sol: flopSol,
    reach,
    played: rangeOn(realPre, botSeat),
    known: knownOf(reach, 0),
    loss: async (node) => solved.loss.get(node) ?? null,
    // a pot this bot plays like the solver has no losses of its own
    exploit: async (node) => (solved.exploit.size ? solved.exploit : solved.loss).get(node) ?? null,
  };
  let leader: 0 | 1 | null = pre.oopRaised ? 0 : 1;

  for (let s = 0; ; s++) {
    const street = STREETS[s];
    const end = await playStreet(phase, street);
    if (end.type === 'fold') return finish('fold', other(seat(end.folder)));
    if (end.type !== 'chance') return showdown();
    collect();
    leader = end.leader;
    const card = deck.pop()!;
    const board = [...v.board, card];
    show({ street: STREETS[s + 1], board });
    const { sol, reach, played } = phase;
    const range = (p: 0 | 1) => liveRange(sol, p, reach[p], board, v[seat(p)].cards, flawed && p === botSeat ? played : undefined);
    const next = await deps.solve(
      liveConfig({ board, pot: v.pot, stack: Math.min(v.stack.hero, v.stack.bot), ranges: [range(0), range(1)] }),
      LIVE_LIMITS[STREETS[s + 1] as 'turn' | 'river'],
    );
    const losses = (s?: typeof skew): Losses => async (node, villain) => {
      const n = next.sol.nodes[node] as PostflopNode & { type: 'decision' };
      return lossOf(await next.actionEv(node, villain, s), next.sol.hands[n.player].length);
    };
    const was = new Map(sol.hands[botSeat].map(({ cards: [a, b] }, h) => [comboIndex(a, b), played[h]]));
    const weights = [0, 1].map((p) => Float64Array.from(next.sol.hands[p], (h) => h.weight)) as Phase['reach'];
    phase = {
      sol: next.sol,
      reach: weights,
      played: Float64Array.from(next.sol.hands[botSeat], (h) => (flawed ? was.get(comboIndex(...h.cards)) ?? 0 : h.weight)),
      known: knownOf(weights, LIVE_FLOOR),
      loss: losses(),
      exploit: losses(skew),
    };
  }

  /** One betting round. Leaves the ranges that reach its end in `ph.reach`. */
  async function playStreet(ph: Phase, street: Street): Promise<{ type: 'fold'; folder: 0 | 1 } | { type: 'showdown' | 'runout' } | { type: 'chance'; leader: 0 | 1 | null }> {
    const { sol } = ph;
    /** How much of each range takes the line so far on this street (counted also where `nextReach` keeps the range as it was). */
    const share = [1, 1];
    /** The same for the bot's range as it really plays. */
    let playedShare = 1;
    const equity = sol.hands[botSeat].map((h) => h.equity);
    const hand = [0, 1].map((p) => handIndex(sol, p as 0 | 1, v[seat(p as 0 | 1)].cards));
    let last: 0 | 1 | null = null;
    for (let id = 0; ;) {
      const n: PostflopNode = sol.nodes[id];
      if (n.type === 'chance') return { type: 'chance', leader: last };
      if (n.type === 'fold') return { type: 'fold', folder: n.folder };
      if (n.type !== 'decision') return { type: n.type };
      const p = n.player, who = seat(p), h = hand[p], nh = sol.hands[p].length;
      const options = n.actions.map((a): PlayOption => ({ label: postflopLabel(a.kind, a.kind === 'call' ? a.to - n.x[p] : a.to), kind: a.kind, adds: Math.max(0, a.to - n.x[p]) }));
      const kinds = n.actions.map((a) => a.kind);
      /** OOP may lead into the last aggressor here. */
      const lead = id === 0 && leader === 1;
      const flawOf = (b: Bot) => (lead ? skewLead(b.post[street]) : b.post[street]), flaw = flawOf(opponent);
      let i = 0;
      if (n.actions.length > 1) {
        const inRange = h >= 0 && ph.known[p][h];
        const freq = h >= 0 ? n.actions.map((_, a) => n.strategy[a * nh + h]) : null;
        const pot = v.pot, opponent = ph.reach[1 - p];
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
          const guard = thin || sol.exploitability > MAX_ROUGH ? loss : null;
          const good = (a: number) => !guard || guard[a] <= POT_LIMITS.noise * pot;
          if (freq) {
            const kept = freq.map((f, a) => (good(a) ? (guard ? Math.max(f, MIN_BOT_FREQ) : f) : 0)), sum = kept.reduce((s, f) => s + f, 0);
            const base = Float64Array.from(kept, (f) => (sum > 0 ? f / sum : 0));
            const played = [...skewStrategy(flaw, kinds, [equity[h]], base)];
            i = botChoice(played, rand);
            const odds = BOTS.map((b) => botOdds([...skewStrategy(flawOf(b), kinds, [equity[h]], base)])[i]);
            record({ ...seen, chosen: i, freq, loss, grade: null, odds, asGto: botOdds([...base]), ...(flaw ? { played } : {}) });
          } else record({ ...seen, chosen: 0, freq, loss, grade: null });
        } else {
          i = await askHero(options);
          const loss = await mineOf(pending);
          const why = (x: number[] | null, rare: boolean): NoGrade | undefined => (h < 0 ? 'offRange' : !x || sol.exploitability > MAX_ROUGH ? 'unstable' : rare ? 'thin' : undefined);
          const noGrade = why(loss, thin);
          let exploit: ExploitGrade | undefined;
          if (flawed) {
            const x = await mineOf(exploits), no = why(x, playedShare < THIN_SHARE);
            // the solver's frequencies say nothing about the best exploit, so they cannot make a loss "best"
            exploit = { loss: x, noGrade: no, grade: no ? null : potGrade(x![i], pot, 0) };
          }
          record({ ...seen, chosen: i, freq: inRange ? freq : null, loss, noGrade, grade: noGrade ? null : potGrade(loss![i], pot, inRange ? freq![i] : 0), ...(exploit ? { exploit } : {}) });
        }
        if (flawed && p === botSeat) {
          const s = skewStrategy(flaw, kinds, equity, n.strategy);
          playedShare *= shareOf(ph.played, s, i);
          ph.played = nextReach(ph.played, (x) => s[i * nh + x]);
        }
        share[p] *= shareOf(ph.reach[p], n.strategy, i);
        ph.reach[p] = nextReach(ph.reach[p], (x) => n.strategy[i * nh + x]);
      } else {
        // no bet size fits: a check without a choice
        record({ who, street, options, chosen: 0, pot: v.pot, freq: null, loss: null, grade: null });
      }
      const act = n.actions[i];
      if (act.kind === 'bet' || act.kind === 'raise' || (act.kind === 'allin' && act.to > n.x[1 - p] + 1e-9)) last = p;
      if (act.kind !== 'fold' && act.kind !== 'check') putTo(who, act.to);
      show();
      id = act.child;
    }
  }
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
export async function drawFlop(deps: Pick<PlayDeps, 'flop'>, spot: PlaySpot, pot: CalledPot, dealt: number[], rand: () => number) {
  for (;;) {
    const file = await deps.flop(spot, pot, Math.floor(rand() * flopsOf(pot)));
    const flop = flopCards(file);
    const suits = SUIT_MAPS[Math.floor(rand() * SUIT_MAPS.length)];
    if (!flop.some((c) => dealt.includes(mapCard(suits, c)))) return { file, suits };
  }
}
