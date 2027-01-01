// The opponents of the bot game (T-11b, docs/BOTS.md): the GTO bot and bots with one deliberate weakness. A weakness moves
// probability between the actions of the solver's strategy, by share and by hand strength: before the flop here
// (`exploitPreflop`), after it in postflop/skew.ts. They are teaching models, not data about real players.
//
// The shipped flops hold the best exploit of every bot (flopSet.ts): after a change to `post` or `pre`, run
// `npm run build:flops` again (tests/play-flops.test.ts compares BOTS_KEY).
import type { TieEquityMatrix } from '../chips';
import { HAND_CLASSES } from '../hands';
import { CalledPot, evaluatePreflopProfile, PfAction, PreflopGame, PreflopNodeSolution, PreflopOpenerResult, PreflopSeatNode, resultProfile } from '../preflop';
import { fnv1a64 } from '../preflopGrid';
import type { PreflopNodeKind } from '../preflopStudy';
import { MIN_RANGE_WEIGHT, PreflopSpot, preflopSpot } from '../postflop/preflopSpot';
import type { StreetSkews } from '../postflop/skew';
import { bbSeat, EXTRA_SHARE, EXTRA_WEIGHT, playGame, PlaySpot } from './spots';

export type BotId = 'gto' | 'bluffer' | 'floater' | 'light3bet' | 'folder' | 'station';

/** Change of a preflop call / fold decision. */
export interface PreflopSkew {
  /** Share of the folds that become a call (where there is none: an all-in), for hands that lose less than `within` by it (bb; absent: every hand). */
  call?: number;
  within?: number;
  /** Share of the calls (or all-ins) that become a fold, for hands whose call gains less than `below` over folding (bb). */
  fold?: number;
  below?: number;
}

/** The decisions of a push/fold hand: the SB's all-in, the BB's call. */
type ShortNode = 'open' | 'vsJam';
type FlawNode = 'vsRaise' | 'vs3bet' | 'vsResponderJam' | 'vsIso' | 'vsLimpJam';

export interface Bot {
  id: BotId;
  name: string;
  /** What it does wrong, as the player reads it. */
  weakness: string;
  post: StreetSkews;
  /** The only pots `post` is played in; absent: every pot. */
  postPots?: readonly CalledPot[];
  pre?: Partial<Record<FlawNode, PreflopSkew>>;
  /** The weakness with a push/fold stack (under 12.5bb, the mini-tournament), and how the player reads it. No flop is dealt there, so it is not part of BOTS_KEY. */
  short?: { skew: Partial<Record<ShortNode, PreflopSkew>>; text: string };
  /** The weakness only shows when the bot opens and the player 3-bets. */
  opensOnly?: true;
}

/** Bets fewer of his weak hands. */
const PASSIVE = { weak: 0.4, hold: 0.7 };
const FOLDS = { fold: 0.5, below: 1 };
export const BOTS: readonly Bot[] = [
  { id: 'gto', name: 'Bot GTO', weakness: 'Đánh theo tần suất của solver, có cả bluff và call nhẹ.', post: {} },
  {
    id: 'bluffer', name: 'Hay bluff', weakness: 'Raise và bet quá nhiều tay yếu sau flop, rõ nhất ở turn và river.',
    post: { flop: { weak: 0.42, bluff: 0.5, raise: 0.25 }, turn: { weak: 0.4, bluff: 0.5, raise: 0.2 }, river: { weak: 0.4, bluff: 0.5, raise: 0.2 } },
    short: { skew: { open: { call: 0.7, within: 1 } }, text: 'Stack ngắn: all-in từ SB với quá nhiều tay yếu.' },
  },
  {
    id: 'floater', name: 'Call air (float)', weakness: 'Call flop với cả tay rác, rồi bet cướp pot ở turn hoặc river khi bạn check.',
    // floats a c-bet, not an all-in: the bigger the bet, the better the hand
    post: { flop: { call: 0.6, callPrice: 0.8 }, turn: { weak: 0.4, bluff: 0.5 }, river: { weak: 0.4, bluff: 0.4 } },
  },
  {
    id: 'light3bet', name: 'Call 3-bet nhẹ', weakness: 'Open xong bị 3-bet thì call với quá nhiều tay yếu, sau đó ít khi bluff.',
    // he called to see cards, not to bluff: weak hands mostly check when they could bet
    post: { flop: PASSIVE, turn: PASSIVE, river: PASSIVE }, postPots: ['threeBetPot'], pre: { vs3bet: { call: 0.6 }, vsResponderJam: { call: 0.15 } }, opensOnly: true,
  },
  {
    id: 'folder', name: 'Fold quá nhiều', weakness: 'Bỏ bài quá dễ khi bị bet, raise hoặc 3-bet.',
    post: { flop: { fold: 0.45, foldMax: 0.65 }, turn: { fold: 0.45, foldMax: 0.7 }, river: { fold: 0.45, foldMax: 0.8 } },
    pre: { vsRaise: FOLDS, vs3bet: { fold: 0.5, below: 2 }, vsResponderJam: FOLDS, vsIso: FOLDS, vsLimpJam: FOLDS },
    short: { skew: { open: { fold: 0.6, below: 0.5 }, vsJam: { fold: 0.6, below: 2 } }, text: 'Stack ngắn: chờ bài đẹp, all-in và call all-in quá ít.' },
  },
  {
    id: 'station', name: 'Call quá rộng', weakness: 'Sau flop call quá nhiều, rất ít khi raise.',
    post: {
      flop: { call: 0.55, callMin: 0.2, callPrice: 1, soften: 0.6 }, turn: { call: 0.55, callMin: 0.2, callPrice: 1.1, soften: 0.6 },
      // no card to come: a high card alone does not call an all-in
      river: { call: 0.5, callMin: 0.15, callPrice: 1.3, soften: 0.6 },
    },
    short: { skew: { vsJam: { call: 0.7, within: 1.5 } }, text: 'Stack ngắn: call all-in quá rộng.' },
  },
];
export const GTO_BOT = BOTS[0];
/** The bot has a weakness: the player is graded against its best exploit too. */
export const isFlawed = (b: Bot): boolean => b !== GTO_BOT;
/** How the bot deviates after the flop in this pot. */
export const postOf = (b: Bot, pot: CalledPot | undefined): StreetSkews => (!b.postPots || (pot && b.postPots.includes(pot)) ? b.post : {});
export const botOf = (id: unknown): Bot => BOTS.find((b) => b.id === id) ?? GTO_BOT;

/** The bot's preflop flaws in hands of this kind (`pushFold`: all-in or fold only). */
export const flawsOf = (b: Bot, pushFold: boolean): Partial<Record<FlawNode | ShortNode, PreflopSkew>> | undefined => (pushFold ? b.short?.skew : b.pre);

/** What the shipped flops depend on: every bot's changes. */
export const BOTS_KEY = fnv1a64(JSON.stringify(BOTS.map(({ id, post, pre, postPots }) => [id, post, pre ?? null, postPots ?? null])));

/** Whether the spot can show the bot's weakness. */
export const botPlays = (b: Bot, s: PlaySpot): boolean => !b.opensOnly || s.pots.includes('threeBetPot');

function skewNode(s: PreflopNodeSolution, k: PreflopSkew): Float64Array[] {
  const rows = s.freq.map((f) => Float64Array.from(f)), f = s.actions.indexOf('fold'), c = s.actions.indexOf(s.actions.includes('call') ? 'call' : 'allin');
  if (f < 0 || c < 0) return rows;
  for (let h = 0; h < rows[f].length; h++) {
    const folds = rows[f][h], calls = rows[c][h];
    const on = s.ev[f][h] - s.ev[c][h] < (k.within ?? Infinity) ? (k.call ?? 0) * folds : 0, off = s.ev[c][h] - s.ev[f][h] < (k.below ?? 0) ? (k.fold ?? 0) * calls : 0;
    rows[f][h] = folds - on + off;
    rows[c][h] = calls + on - off;
  }
  return rows;
}

/** The bot's flawed preflop decisions, by the name the Study view gives them. */
const FLAW_NODES: Partial<Record<PreflopNodeKind, FlawNode | ShortNode>> = { rfi: 'open', vsJam: 'vsJam', vsRaise: 'vsRaise', vs3bet: 'vs3bet', vs3betJam: 'vsResponderJam', vsIso: 'vsIso', vsLimpJam: 'vsLimpJam' };

/** How often `bot` plays each action there with class `cls`; null: like the solver. */
export function preflopPlay(res: PreflopOpenerResult, kind: PreflopNodeKind, bot: Bot, cls: number, pushFold = false): number[] | null {
  const node = FLAW_NODES[kind], k = node && flawsOf(bot, pushFold)?.[node], s = node && (node === 'open' ? res.open : res[node][res.n - 1]);
  return k && s ? skewNode(s, k).map((f) => f[cls]) : null;
}

/** A solved sub-game with the opener's raising range as it reaches each seat (PreflopSolution). */
export type Solution = PreflopOpenerResult & { raiseReach: (number[] | null)[] };

const OPENER_NODES: PreflopSeatNode[] = ['vs3bet', 'vsResponderJam', 'vs5bet', 'vsIso', 'vsLimpJam'];
const RESPONDER_NODES: PreflopSeatNode[] = ['vsJam', 'vsRaise', 'vs4bet', 'vs4betRaise', 'vsLimp', 'vsLimpRaise'];

/**
 * The preflop sub-game with the bot (the opener, or the BB) playing its skewed strategy and the player (the other of the
 * two) the best response to it: the frequencies of the bot's nodes are what it plays, the EVs of the player's nodes are what
 * each action is worth against this bot. Same model as the solution (called pots by equity realization), so the bot's flaws
 * after the flop are not priced in here.
 */
export function exploitPreflop(m: TieEquityMatrix, game: PreflopGame, res: Solution, bot: Bot, botOpens: boolean): Solution {
  const flaws = flawsOf(bot, game.allowRaise === false);
  if (!flaws) return res;
  const profile = resultProfile(res), bb = game.n - 1;
  const put = (node: PreflopSeatNode, rows: ArrayLike<number>[]) => { profile[node] = profile[node].map((x, j) => (j === bb ? rows : x)); };
  for (const [node, k] of Object.entries(flaws) as [FlawNode | ShortNode, PreflopSkew][]) {
    if (node === 'open') { if (botOpens) profile.open = skewNode(res.open, k); continue; }
    const s = res[node][bb];
    if (s && !['vsRaise', 'vsJam'].includes(node) === botOpens) put(node, skewNode(s, k));
  }
  const best = (s: PreflopNodeSolution) => {
    const rows = s.freq.map((f) => new Float64Array(f.length));
    for (let h = 0; h < rows[0].length; h++) rows[s.ev.reduce((b, e, a) => (e[h] > s.ev[b][h] ? a : b), 0)][h] = 1;
    return rows;
  };
  const evaluate = () => evaluatePreflopProfile(m, game, res.k, profile, null, { iterations: res.iterations, target: res.target });
  // the player has at most three decisions in a row: the last one is right after the first pass, then the one before it
  let out = evaluate();
  for (let pass = 0; pass < 3; pass++) {
    if (!botOpens) profile.open = best(out.open);
    for (const node of botOpens ? RESPONDER_NODES : OPENER_NODES) {
      const s = out[node][bb];
      if (s) put(node, best(s));
    }
    out = evaluate();
  }
  return { ...out, raiseReach: res.raiseReach };
}

/**
 * A called pot with the bot's own range in its seat (`real`: exploitPreflop) and the solver's in the player's: the player's best
 * exploit may never go there (never check behind the over-folder's limp), but the player can.
 */
export function botSpot(game: PreflopGame, res: Solution, real: Solution, pot: CalledPot, botOpens: boolean): PreflopSpot | null {
  const own = botOpens ? { vs3bet: real.vs3bet, vsIso: real.vsIso } : { vsRaise: real.vsRaise };
  return preflopSpot(game, { ...res, ...own }, game.n - 1, pot, true);
}

/** The 169-class weights a bot brings to a called pot, its preflop flaws included; null when it never plays the pot. */
export function botRange(m: TieEquityMatrix, spot: PlaySpot, res: Solution, pot: CalledPot, bot: Bot, botOpens: boolean): { range: number[]; player: 0 | 1 } | null {
  const game = playGame(spot);
  const s = botSpot(game, res, exploitPreflop(m, game, res, bot, botOpens), pot, botOpens);
  if (!s) return null;
  const player = s.seats[0] === (botOpens ? spot.opener : bbSeat(spot)) ? 0 : 1;
  return { range: s.ranges[player], player };
}

/** A hand counts as one a player brings when the step that brings it loses at most this much against folding (bb): a fold is then no clear advice. */
const NEAR_FOLD = 0.1;
/** At most this many combos per player: each one makes the flop slower to solve and bigger to load. Most in the pot that comes up most. */
const nearCombos = (pot: CalledPot) => (pot === 'srp' ? 200 : 100);
/**
 * Hands the solution never brings to the pot but a player does (R-11: a pair flatted in the BB, AK that calls a 3-bet, an open a little too wide):
 * those worth most after the last step into the pot, per [OOP, IP].
 */
export function nearHands(game: PreflopGame, res: Solution, s: PreflopSpot, pot: CalledPot): [number[], number[]] {
  const bb = game.n - 1, raise = res.raiseReach[bb] ?? [], limp = res.open.freq[res.open.actions.indexOf('call')] ?? [];
  type Step = [PreflopNodeSolution | null | undefined, PfAction, ArrayLike<number>?];
  const steps: Partial<Record<CalledPot, [Step, Step]>> = {
    srp: [[res.open, 'raise'], [res.vsRaise[bb], 'call']],
    threeBetPot: [[res.vs3bet[bb], 'call', raise], [res.vsRaise[bb], 'raise']],
    limpPot: [[res.open, 'call'], [res.vsLimp[bb], 'call']],
    isoPot: [[res.vsIso[bb], 'call', limp], [res.vsLimp[bb], 'raise']],
  };
  const pick = ([node, action, before]: Step, own: readonly number[]): number[] => {
    const i = node?.actions.indexOf(action) ?? -1;
    if (!node || i < 0) return [];
    const fold = node.actions.indexOf('fold'), ev = node.ev[i];
    let left = nearCombos(pot);
    return own.flatMap((w, h) => (w <= 0 && (!before || before[h] >= MIN_RANGE_WEIGHT) && (fold < 0 || ev[h] >= node.ev[fold][h] - NEAR_FOLD) ? [h] : []))
      .sort((a, b) => ev[b] - ev[a] || a - b).filter((h) => (left -= HAND_CLASSES[h].combos.length) >= 0);
  };
  const at = steps[pot];
  return s.seats.map((seat, p) => (at ? pick(at[seat === res.k ? 0 : 1], s.ranges[p]) : [])) as [number[], number[]];
}

/**
 * What a flop of the pot is solved with: the solver's ranges plus the hands only a flawed bot or a player brings (nearHands), or that only come at one of the other
 * stacks the flops are used for (`covers`: the solutions at `spot.covers`); and those bots.
 */
export function flopRanges(m: TieEquityMatrix, spot: PlaySpot, res: Solution, pot: CalledPot, covers: readonly Solution[] = []): { spot: PreflopSpot; bots: { bot: Bot; range: number[]; player: 0 | 1 }[] } | null {
  const s = preflopSpot(playGame(spot), res, bbSeat(spot), pot, true);
  if (!s) return null;
  const flawed = (at: PlaySpot, sol: Solution) => BOTS.filter((b) => isFlawed(b) && botPlays(b, spot)).flatMap((bot) => [true, false].flatMap((opens) => {
    // the light 3-bet caller only differs in the pot where it called one
    if (bot.opensOnly && (!opens || pot !== 'threeBetPot')) return [];
    const r = botRange(m, at, sol, pot, bot, opens);
    return r ? [{ bot, ...r }] : [];
  }));
  const bots = flawed(spot, res);
  const others = covers.flatMap((sol, i) => {
    const at = { ...spot, stackBb: spot.covers![i] }, own = preflopSpot(playGame(at), sol, bbSeat(spot), pot, true);
    return own ? [...own.ranges.map((range, player) => ({ range, player })), ...flawed(at, sol)] : [];
  });
  const near = nearHands(playGame(spot), res, s, pot);
  const ranges = s.ranges.map((range, p) => {
    const extra = range.map((w, h) => w <= 0 && (near[p].includes(h) || [...bots, ...others].some((b) => b.player === p && b.range[h] > 0))), n = extra.filter(Boolean).length;
    // a narrow range (heads-up 3-bet pots) must not fill up with them
    const weight = Math.min(EXTRA_WEIGHT, (EXTRA_SHARE * range.reduce((a, w) => a + w, 0)) / n);
    return range.map((w, h) => (extra[h] ? weight : w));
  }) as PreflopSpot['ranges'];
  return { spot: { ...s, ranges }, bots };
}
