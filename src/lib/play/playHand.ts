// One heads-up hand against the GTO bot (T-11a, docs/BOTS.md): preflop from the shipped preflop solution, the flop from a
// solved set (flopSet.ts), turn and river solved live from the ranges that reach them. The bot samples the solver's
// frequencies and never looks at the player's cards; every choice of the player is graded by its EV loss.
// Pure: the page passes the loaders, the live solver and the function that asks the player (PlayDeps).
import { rng } from '../cards';
import { DrillGrade } from '../drill';
import { actionLabels, scorePreflop } from '../drillPreflop';
import { evaluate } from '../evaluator';
import { classOf } from '../hands';
import { fmtBb } from '../format';
import { CalledPot, PreflopGame, preflopSizes } from '../preflop';
import { PreflopNode, PreflopNodeKind, preflopReport } from '../preflopStudy';
import type { PreflopSolution } from '../preflopService';
import { ActionKind, comboIndex, handIndex, mapCard, NUM_COMBOS, PostflopConfig, PostflopNode, PostflopSolution, Street, STREETS } from '../postflop/postflop';
import { PreflopSpot, preflopSpot } from '../postflop/preflopSpot';
import { decodeFlop, flopCards, lossOf, SUIT_MAPS } from './flopSet';
import { FLOPS_PER_POT, LIVE_LIMITS, liveConfig, PLAY_BB, playGame, PlaySpot } from './spots';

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
  /** Postflop: equity of the hand against the other player's whole range at the start of the street. */
  equity?: number;
}

export interface Ask { street: PlayStreet; options: PlayOption[]; pot: number; toCall: number }

export interface PlayView {
  seed: number;
  spot: PlaySpot;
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
}

export interface LiveSolve {
  sol: PostflopSolution;
  actionEv(node: number, reach: Float64Array): Promise<Float64Array>;
}

export interface PlayDeps {
  preflop(game: PreflopGame, opener: number): Promise<PreflopSolution>;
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

/** The bot's choice: the solver's frequencies without the slivers and the options not `allowed`. */
export function botChoice(freq: readonly number[], rand: () => number, allowed: (i: number) => boolean = () => true): number {
  const ok = freq.map((f, i) => (allowed(i) ? f : 0));
  const top = Math.max(...ok);
  if (!(top > 0)) return 0; // every list starts with the passive option (fold or check)
  return drawIndex(ok.map((f) => (f >= Math.min(MIN_BOT_FREQ, top) ? f : 0)), rand);
}

const total = (x: Float64Array): number => x.reduce((s, v) => s + v, 0);

/** `reach` after an action played with `freq` per hand. */
export function nextReach(reach: Float64Array, freq: (h: number) => number): Float64Array {
  const out = reach.map((r, h) => r * freq(h));
  return total(out) < UNREAD_SHARE * total(reach) ? reach.slice() : out;
}

/** The 1,326 combo weights of a range at the start of a live solve: scaled to 1, without dead cards, the real hand kept in. */
export function liveRange(sol: PostflopSolution, p: 0 | 1, reach: Float64Array, dead: readonly number[], hand: readonly [number, number]): Float64Array {
  const out = new Float64Array(NUM_COMBOS);
  let top = 0;
  sol.hands[p].forEach(({ cards }, h) => { if (!cards.some((c) => dead.includes(c))) top = Math.max(top, reach[h]); });
  sol.hands[p].forEach(({ cards: [a, b] }, h) => {
    const w = top > 0 ? reach[h] / top : 1;
    if (w >= LIVE_FLOOR && !dead.includes(a) && !dead.includes(b)) out[comboIndex(a, b)] = w;
  });
  const own = comboIndex(hand[0], hand[1]);
  out[own] = Math.max(out[own], LIVE_FLOOR);
  return out;
}

const postflopLabel = (kind: ActionKind, to: number): string => {
  const x = String(Math.round(to * 10) / 10);
  return kind === 'fold' ? 'Fold' : kind === 'check' ? 'Check' : kind === 'call' ? `Call ${x}bb` : kind === 'bet' ? `Bet ${x}bb` : kind === 'raise' ? `Raise ${x}bb` : `All-in ${x}bb`;
};

type Phase = { sol: PostflopSolution; reach: [Float64Array, Float64Array]; loss(node: number, opponent: Float64Array): Promise<Float64Array | null> };

/** Plays one hand to the end. `heroOpens`: the player sits in the opener's seat, else in the BB. Same seed and choices, same cards. */
export async function playHand(spot: PlaySpot, heroOpens: boolean, seed: number, deps: PlayDeps): Promise<PlayView> {
  const rand = rng(seed);
  const game = playGame(spot), k = spot.opener;
  const res = await deps.preflop(game, k);
  const seatOf = (w: Who) => ((w === 'hero') === heroOpens ? k : PLAY_BB);
  const live = preflopSizes(game, k).allIn;
  const pots = new Map(spot.pots.map((p) => [p, preflopSpot(game, res, PLAY_BB, p)]));
  const srp = pots.get('srp')!;
  /** How often the opener plays class `cls` as a raise the postflop solution knows, or all-in. */
  const opens = (cls: number) => res.open.actions.reduce((s, a, i) => s + (a === 'fold' || (a === 'raise' && !(srp.ranges[srp.seats.indexOf(k)][cls] > 0)) ? 0 : res.open.freq[i][cls]), 0);
  const { cards, deck } = deal(heroOpens ? null : opens, rand);
  const pick2 = (w: Who) => cards[seatOf(w) === k ? 0 : 1];
  const blind = (seat: number) => (seat === PLAY_BB ? 1 : seat === PLAY_BB - 1 ? 0.5 : 0);

  let v: PlayView = {
    seed, spot, hero: { seat: seatOf('hero'), cards: pick2('hero') }, bot: { seat: seatOf('bot'), cards: pick2('bot') },
    heroOop: seatOf('hero') === srp.seats[0], street: 'preflop', board: [], pot: 0,
    bet: { hero: blind(seatOf('hero')), bot: blind(seatOf('bot')) }, stack: { hero: 0, bot: 0 }, log: [], status: 'think', ask: null, result: null,
  };
  /** Chips in the middle that are not bets of the current street. */
  let dead = 1 + (k === PLAY_BB - 1 ? 0 : 0.5);
  const start = { hero: live[seatOf('hero')], bot: live[seatOf('bot')] };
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
    const anteOf = (w: Who) => (seatOf(w) === PLAY_BB ? 1 : 0);
    const lostBlind = k === PLAY_BB - 1 ? 0 : 0.5;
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
    show({ status: 'done', ask: null, result: { end, winner, net, lost, graded: graded.length } });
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
    const opener = kind === 'rfi' || kind === 'vs3bet' || kind === 'vs3betJam';
    const node: PreflopNode = opener ? { kind, hero: k, opener: k, responder: PLAY_BB } : { kind, hero: PLAY_BB, opener: k };
    const who = whoIs(node.hero), cls = classOf(...v[who].cards);
    const r = preflopReport(res, node);
    const labels = actionLabels(r);
    const cap = Math.min(start.hero, start.bot);
    const to = r.actions.map((a, i) => (a === 'fold' ? v.bet[who] : a === 'call' ? Math.min(v.bet[other(who)], start[who]) : a === 'allin' ? start[who] : r.sizes[i]));
    const options = r.actions.map((a, i): PlayOption => ({ label: a === 'call' ? `Call ${fmtBb(Math.min(to[i], cap) - v.bet[who])}bb` : labels[i], kind: a, adds: to[i] - v.bet[who] }));
    const freq = r.freq.map((f) => f[cls]);
    // the hand must still be in the range the postflop solution was made for
    const stays = (i: number) => {
      const a = r.actions[i];
      if (a === 'fold' && kind === 'rfi') return false; // only hands the bot opens are dealt
      const pot = a === 'raise' ? (kind === 'rfi' ? 'srp' : 'threeBetPot') : a === 'call' ? (kind === 'vsRaise' ? 'srp' : kind === 'vs3bet' ? 'threeBetPot' : null) : null;
      if (!pot) return true;
      const s = pots.get(pot);
      return !!s && s.ranges[s.seats.indexOf(node.hero)][cls] > 0;
    };
    const chosen = who === 'hero' ? await askHero(options) : botChoice(freq, rand, stays);
    const s = scorePreflop(r, cls, chosen);
    const reached = r.reach === null || r.reach[cls] >= 0.005;
    const top = s.ev[s.best];
    // a hand the solver would not bring here, or whose own main action "loses" chips, has no reliable EV
    const noGrade: NoGrade | undefined = !reached ? 'offRange' : freq.some((f, i) => f >= 0.25 && top - s.ev[i] >= 0.3) ? 'unstable' : undefined;
    const loss = noGrade ? null : s.ev.map((e) => Math.max(0, top - e));
    record({ who, street: 'preflop', options, chosen, pot: v.pot, freq: reached ? freq : null, loss, ...(who === 'hero' ? { grade: noGrade ? null : s.grade, noGrade } : { grade: null }) });
    putTo(who, to[chosen]);
    show();
    return r.actions[chosen];
  };
  show();
  const openerWho = whoIs(k), bb = whoIs(PLAY_BB);
  let called: CalledPot | null = null;
  const open = await preflopStep('rfi');
  if (open === 'fold') return finish('fold', bb);
  if (open === 'allin') return (await preflopStep('vsJam')) === 'fold' ? finish('fold', openerWho) : showdown();
  const answer = await preflopStep('vsRaise');
  if (answer === 'fold') return finish('fold', openerWho);
  if (answer === 'allin') return (await preflopStep('vs3betJam')) === 'fold' ? finish('fold', bb) : showdown();
  if (answer === 'call') called = 'srp';
  else {
    const back = await preflopStep('vs3bet');
    if (back === 'fold') return finish('fold', bb);
    if (back === 'allin') return (await preflopStep('vs4betJam')) === 'fold' ? finish('fold', openerWho) : showdown();
    called = 'threeBetPot';
  }

  // ---- flop, turn, river
  const pre: PreflopSpot = pots.get(called)!;
  const seat = (p: 0 | 1): Who => whoIs(pre.seats[p]);
  const collect = () => {
    dead += v.bet.hero + v.bet.bot;
    v = { ...v, bet: { hero: 0, bot: 0 } };
  };
  collect();

  const { file, suits } = await drawFlop(deps, spot, called, [...cards[0], ...cards[1]], rand);
  const solved = decodeFlop(file, suits);
  for (const c of solved.flop) deck.splice(deck.indexOf(c), 1);
  show({ street: 'flop', board: solved.flop.slice().sort((a, b) => b - a) });
  let phase: Phase = {
    sol: solved.sol,
    reach: [0, 1].map((p) => Float64Array.from(solved.sol.hands[p], (h) => h.weight)) as Phase['reach'],
    loss: async (node) => solved.loss.get(node) ?? null,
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
    const { sol, reach } = phase;
    const range = (p: 0 | 1) => liveRange(sol, p, reach[p], board, v[seat(p)].cards);
    const next = await deps.solve(
      liveConfig({ board, pot: v.pot, stack: Math.min(v.stack.hero, v.stack.bot), leader, ranges: [range(0), range(1)] }),
      LIVE_LIMITS[STREETS[s + 1] as 'turn' | 'river'],
    );
    phase = {
      sol: next.sol,
      reach: [0, 1].map((p) => Float64Array.from(next.sol.hands[p], (h) => h.weight)) as Phase['reach'],
      loss: async (node, opponent) => {
        const n = next.sol.nodes[node] as PostflopNode & { type: 'decision' };
        return lossOf(await next.actionEv(node, opponent), next.sol.hands[n.player].length);
      },
    };
  }

  /** One betting round. Leaves the ranges that reach its end in `ph.reach`. */
  async function playStreet(ph: Phase, street: Street): Promise<{ type: 'fold'; folder: 0 | 1 } | { type: 'showdown' | 'runout' } | { type: 'chance'; leader: 0 | 1 | null }> {
    const { sol } = ph;
    /** How much of each range takes the line so far on this street (counted also where `nextReach` keeps the range as it was). */
    const share = [1, 1];
    const hand = [0, 1].map((p) => handIndex(sol, p as 0 | 1, v[seat(p as 0 | 1)].cards));
    let last: 0 | 1 | null = null;
    for (let id = 0; ;) {
      const n: PostflopNode = sol.nodes[id];
      if (n.type === 'chance') return { type: 'chance', leader: last };
      if (n.type === 'fold') return { type: 'fold', folder: n.folder };
      if (n.type !== 'decision') return { type: n.type };
      const p = n.player, who = seat(p), h = hand[p], nh = sol.hands[p].length;
      const options = n.actions.map((a): PlayOption => ({ label: postflopLabel(a.kind, a.kind === 'call' ? a.to - n.x[p] : a.to), kind: a.kind, adds: Math.max(0, a.to - n.x[p]) }));
      let i = 0;
      if (n.actions.length > 1) {
        const inRange = h >= 0 && sol.hands[p][h].weight > LIVE_FLOOR;
        const freq = h >= 0 ? n.actions.map((_, a) => n.strategy[a * nh + h]) : null;
        const pot = v.pot, opponent = ph.reach[1 - p];
        const thin = share[1 - p] < THIN_SHARE;
        // asked for while the player thinks; a failure only costs the grade
        const pending = h >= 0 ? ph.loss(id, opponent).catch(() => null) : null;
        const lossHere = async () => {
          const all = await pending;
          const mine = all && n.actions.map((_, a) => all[a * nh + h]);
          return mine && mine.every(Number.isFinite) ? mine : null;
        };
        const seen = { who, street, options, pot, equity: h >= 0 ? sol.hands[p][h].equity : undefined };
        if (who === 'bot') {
          const loss = await lossHere();
          // the frequencies are unfinished on a line the player's range hardly ever takes, or in a solve cut short: keep to the good actions
          const guard = thin || sol.exploitability > MAX_ROUGH ? loss : null;
          const good = (a: number) => !guard || guard[a] <= POT_LIMITS.noise * pot;
          i = freq ? botChoice(freq.map((f, a) => (guard && good(a) ? Math.max(f, MIN_BOT_FREQ) : f)), rand, good) : 0;
          record({ ...seen, chosen: i, freq, loss, grade: null });
        } else {
          i = await askHero(options);
          const loss = await lossHere();
          const noGrade: NoGrade | undefined = h < 0 ? 'offRange' : !loss || sol.exploitability > MAX_ROUGH ? 'unstable' : thin ? 'thin' : undefined;
          record({ ...seen, chosen: i, freq: inRange ? freq : null, loss, noGrade, grade: noGrade ? null : potGrade(loss![i], pot, inRange ? freq![i] : 0) });
        }
        const before = total(ph.reach[p]);
        share[p] *= before > 0 ? ph.reach[p].reduce((s, r, x) => s + r * n.strategy[i * nh + x], 0) / before : 0;
        ph.reach[p] = nextReach(ph.reach[p], (x) => n.strategy[i * nh + x]);
      } else {
        // the model has no bet into the last aggressor: a check without a choice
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
function deal(opens: ((cls: number) => number) | null, rand: () => number): { cards: [[number, number], [number, number]]; deck: number[] } {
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
    const file = await deps.flop(spot, pot, Math.floor(rand() * FLOPS_PER_POT));
    const flop = flopCards(file);
    const suits = SUIT_MAPS[Math.floor(rand() * SUIT_MAPS.length)];
    if (!flop.some((c) => dealt.includes(mapCard(suits, c)))) return { file, suits };
  }
}
