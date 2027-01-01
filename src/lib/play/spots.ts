// The spots of the bot game (T-11a, docs/BOTS.md): who opens, at what stack, and the pots that have a set of solved flops.
// Both the flop builder (scripts/build-flops.ts) and the game use this list, so they cannot disagree.
import { CalledPot, calledPotChips, PreflopGame } from '../preflop';
import type { PreflopSpot } from '../postflop/preflopSpot';
import { classesToCombos, PostflopConfig, StreetSizes } from '../postflop/postflop';

export interface PlaySpot {
  id: string;
  /** Seats at the table: 9, or 2 (the mini-tournament, T-11d). */
  players?: 2;
  /** Opener's seat (action order); the opponent is always the BB (the only seat that calls a raise). */
  opener: number;
  stackBb: number;
  /** Called pots of the spot. Stacks stay below 60 bb: from there on the solution has small 4-bets it almost never plays. */
  pots: readonly CalledPot[];
  label: string;
  /** Other stacks played with these flops: hands that only come there are in the solves too, with EXTRA_WEIGHT. */
  covers?: readonly number[];
}

export const PLAY_SPOTS: readonly PlaySpot[] = [
  { id: 'btn40', opener: 6, stackBb: 40, pots: ['srp', 'threeBetPot'], label: 'BTN – BB, 40bb' },
  { id: 'co30', opener: 5, stackBb: 30, pots: ['srp', 'threeBetPot'], label: 'CO – BB, 30bb' },
  { id: 'sb25', opener: 7, stackBb: 25, pots: ['srp', 'threeBetPot', 'limpPot', 'isoPot'], label: 'SB – BB, 25bb' },
  { id: 'btn20', opener: 6, stackBb: 20, pots: ['srp', 'threeBetPot'], label: 'BTN – BB, 20bb' },
  // an early open: a tight range against the BB's calls, the other end of BTN – BB
  { id: 'utg40', opener: 0, stackBb: 40, pots: ['srp', 'threeBetPot'], label: 'UTG – BB, 40bb' },
];

/**
 * Heads-up depths with solved flops, deepest first (T-11d). Before the flop a match is solved at its real stack; the flop comes
 * from the nearest of these depths (`huSpot`), the turn and river are solved live with the real stacks again.
 */
export const HU_SPOTS: readonly PlaySpot[] = [
  { id: 'hu40', players: 2, opener: 0, stackBb: 40, pots: ['srp', 'threeBetPot', 'limpPot', 'isoPot'], label: 'SB – BB tay đôi, 40bb', covers: [38, 35] },
  { id: 'hu30', players: 2, opener: 0, stackBb: 30, pots: ['srp', 'threeBetPot', 'limpPot', 'isoPot'], label: 'SB – BB tay đôi, 30bb', covers: [34.5, 31.5, 28, 26] },
  { id: 'hu22', players: 2, opener: 0, stackBb: 22, pots: ['srp', 'threeBetPot', 'limpPot', 'isoPot'], label: 'SB – BB tay đôi, 22bb', covers: [25.5, 24, 20] },
  // at 15bb the SB has no small raise left and the BB none over a limp: 17bb keeps their ranges real
  { id: 'hu17', players: 2, opener: 0, stackBb: 17, pots: ['srp', 'limpPot', 'isoPot'], label: 'SB – BB tay đôi, 17bb', covers: [19, 15, 12.5] },
];
/** Below this stack a heads-up hand is push/fold: fold or all-in, call or fold. */
export const HU_RAISE_BB = 12.5;

/** The heads-up hand at a real stack `stackBb` (at most the deepest depth): solved flops of the nearest depth, by ratio. */
export function huSpot(stackBb: number): PlaySpot {
  if (stackBb < HU_RAISE_BB) return { id: 'hupf', players: 2, opener: 0, stackBb, pots: [], label: 'SB – BB tay đôi, push/fold' };
  const far = (s: PlaySpot) => Math.abs(Math.log(s.stackBb / stackBb));
  const near = HU_SPOTS.reduce((b, s) => (far(s) < far(b) ? s : b));
  return { ...near, stackBb };
}

/** Every spot with flops to solve ahead (scripts/build-flops.ts). */
export const FLOP_SPOTS: readonly PlaySpot[] = [...PLAY_SPOTS, ...HU_SPOTS];

/** Where the player sits: in the opener's seat, in the BB (the bot opens), or either at random. */
export type Seat = 'opener' | 'bb' | 'random';

/** The seat of the BB, the responder: at the 9-handed table, and at the table of any spot. */
export const PLAY_BB = 8;
export const bbSeat = (s: Pick<PlaySpot, 'players'>): number => (s.players ?? 9) - 1;

/** Where the SB opens he may limp (B-46b), except in the push/fold hands. */
export const playGame = (s: Pick<PlaySpot, 'stackBb' | 'players' | 'pots'>): PreflopGame => ({
  n: s.players ?? 9, stackBb: s.stackBb, ante: { type: 'bb', amount: 1 }, openBb: 2.2, ...(s.pots.length ? (s.pots.includes('limpPot') ? { sbLimp: true } : {}) : { allowRaise: false }),
});

/** A flop file is played with a pot up to this many times bigger or smaller than its own, every bet in the same share of the pot. */
const POT_SCALE_MAX = 1.3;
/** The hand can go on to the flop in this called pot: the spot has solved flops for it, near enough in size (short stacks 3-bet smaller). */
export function hasFlops(s: PlaySpot, pot: CalledPot): boolean {
  const solved = FLOP_SPOTS.find((x) => x.id === s.id);
  if (!solved || !s.pots.includes(pot)) return false;
  const potOf = (x: PlaySpot) => calledPotChips(playGame(x), s.opener, bbSeat(s), pot)?.pot;
  const f = (potOf(s) ?? 0) / (potOf(solved) ?? 0);
  return f >= 1 / POT_SCALE_MAX && f <= POT_SCALE_MAX;
}

/** Solved flops per called pot (fewer after a limp: those files are the largest). */
export const FLOPS_PER_POT = 30;
export const flopsOf = (pot: CalledPot): number => (pot === 'limpPot' || pot === 'isoPot' ? 20 : FLOPS_PER_POT);
/** Stop of the flop solves (% pot) and their iteration cap (never a time limit: the build is reproducible). */
export const FLOP_TARGET = 0.3;
export const FLOP_MAX_ITERATIONS = 150;

const same = (bets: number[], raises: number[], maxRaises: number): StreetSizes => ({ betSizes: [bets, bets], raiseSizes: [raises, raises], maxRaises });

/**
 * Weight in the flop solves of a hand that only a flawed bot brings (T-11b: the light 3-bet caller): enough to give it a
 * strategy, too little to change the others'. Real range weights are at least MIN_RANGE_WEIGHT (0.02).
 */
export const EXTRA_WEIGHT = 0.01;
/** All of these hands together are at most this share of the range they join. */
export const EXTRA_SHARE = 0.05;

/** An all-in is offered as a bet, and as a raise over a bet, up to this many pots: bigger ones are almost never played, so answers to them are poor. */
const MAX_JAM = 2.5;
/** A size that is always all-in. */
const JAM = 1000;
const withJam = (sizes: number[], pot: number, stack: number) => (stack <= MAX_JAM * pot ? [...sizes, JAM] : sizes);

/** Bet size (share of the pot) of the flop for the player without the lead: a donk bet, or a bet after a check of the raiser. */
export const DONK_BET = 0.33;
/** Under this stack behind (bb: only hu17, played down to 12.5bb) a raise that leaves a little is all-in: at the shorter stacks it would cost more than there is. */
const SHALLOW = 14;
/** In a 3-bet pot a raise that would leave less than this share of the pot is all-in (nobody folds the rest; qa/reports/donk P-5). */
const COMMITTED = 0.3;
/** Flop bet sizes of the last raiser before the flop; in a limped pot, of both players. */
export const FLOP_BETS: Partial<Record<CalledPot, number[]>> = { srp: [0.33, 0.75], isoPot: [0.33, 0.75], threeBetPot: [0.33], limpPot: [0.33, 0.75] };

/**
 * The flop game that is solved ahead: one or two bet sizes and one raise, which can be answered with an all-in, and a single 66 % bet
 * without raises on later streets. OOP may always open the flop. It cannot lead into the aggressor on the later streets of this
 * solve (`donk`), which would make the tree too large; the live turn and river games let it.
 */
export function flopConfig(s: Omit<PreflopSpot, 'shares'>, pot: CalledPot, flop: number[]): PostflopConfig {
  const lead = FLOP_BETS[pot]!, jam = (sizes: number[]) => withJam(sizes, s.pot, s.stack);
  const bets = [0, 1].map((p) => jam(pot === 'limpPot' || (p === 0) === s.oopRaised ? lead : [DONK_BET])) as [number[], number[]];
  return {
    pot: s.pot, stack: s.stack, board: flop, ...same([0.66], [0.5], 0),
    streets: { flop: { betSizes: bets, raiseSizes: [jam([0.5]), jam([0.5])], maxRaises: 1, lastAllin: true } },
    allinThreshold: pot === 'threeBetPot' ? COMMITTED : s.stack < SHALLOW ? 0.15 : 0.1, addAllin: false, donk: false, oopRaised: true,
    ranges: [classesToCombos(s.ranges[0]), classesToCombos(s.ranges[1])],
  };
}

/** A size the player typed, added to his own on the street: share of the pot (for a raise: of the pot after a call). */
export interface OwnSize { player: 0 | 1; kind: 'bet' | 'raise'; share: number; /** Raises on the street, this one included. */ raises: number }

/**
 * The turn and river games, solved live from the ranges that reach them. The turn solve plays the river with one size; the
 * river is solved again with all of its own. OOP may always open the street (a donk bet when IP bet or raised last before it);
 * inside the turn solve it cannot lead into the turn's aggressor on the river (`donk`), only in the river's own solve.
 */
export function liveConfig(o: { board: number[]; pot: number; stack: number; ranges: [Float64Array, Float64Array]; own?: OwnSize[]; utility?: PostflopConfig['utility'] }): PostflopConfig {
  const turn = o.board.length === 4, own = o.own ?? [];
  const withOwn = (sizes: StreetSizes): StreetSizes => own.reduce((s, x) => {
    const add = (sizes: [number[], number[]]) => sizes.map((y, p) => (p === x.player ? [...y, x.share].sort((a, b) => a - b) : y)) as [number[], number[]];
    return x.kind === 'bet' ? { ...s, betSizes: add(s.betSizes) } : { ...s, raiseSizes: add(s.raiseSizes), maxRaises: Math.max(s.maxRaises, x.raises) };
  }, sizes);
  return {
    pot: o.pot, stack: o.stack, board: o.board,
    ...(turn ? same([0.75], [0.75], 1) : withOwn(same([0.33, 0.75, 1.5], [0.75], 2))), lastAllin: !turn,
    ...(turn ? { streets: { turn: { ...withOwn(same(withJam([0.5, 1], o.pot, o.stack), withJam([0.75], o.pot, o.stack), 1)), lastAllin: true } } } : {}),
    allinThreshold: own.length ? 0 : 0.15, addAllin: !turn && o.stack <= MAX_JAM * o.pot, donk: false, oopRaised: true, ranges: o.ranges, utility: o.utility,
  };
}

/** Stops of the live solves: exploitability (% pot), iterations and time. A river is solved in well under a second. */
export const LIVE_LIMITS = {
  turn: { targetExploitability: 0.3, maxIterations: 400, maxMs: 12_000 },
  river: { targetExploitability: 0.1, maxIterations: 1000, maxMs: 6_000 },
} as const;
