// The spots of the bot game (T-11a, docs/BOTS.md): who opens, at what stack, and the pots that have a set of solved flops.
// Both the flop builder (scripts/build-flops.ts) and the game use this list, so they cannot disagree.
import type { CalledPot, PreflopGame } from '../preflop';
import type { PreflopSpot } from '../postflop/preflopSpot';
import { classesToCombos, PostflopConfig, StreetSizes } from '../postflop/postflop';

export interface PlaySpot {
  id: string;
  /** Opener's seat (action order) at the 9-handed table; the opponent is always the BB (the only seat that calls a raise). */
  opener: number;
  stackBb: number;
  /** Called pots of the spot. Stacks stay below 60 bb: from there on the solution has small 4-bets it almost never plays. */
  pots: readonly CalledPot[];
  label: string;
}

export const PLAY_SPOTS: readonly PlaySpot[] = [
  { id: 'btn40', opener: 6, stackBb: 40, pots: ['srp', 'threeBetPot'], label: 'BTN – BB, 40bb' },
  { id: 'co30', opener: 5, stackBb: 30, pots: ['srp', 'threeBetPot'], label: 'CO – BB, 30bb' },
  { id: 'sb25', opener: 7, stackBb: 25, pots: ['srp'], label: 'SB – BB, 25bb' },
  { id: 'btn20', opener: 6, stackBb: 20, pots: ['srp'], label: 'BTN – BB, 20bb' },
];

/** Where the player sits: in the opener's seat, in the BB (the bot opens), or either at random. */
export type Seat = 'opener' | 'bb' | 'random';

/** The seat of the BB, the responder of every spot. */
export const PLAY_BB = 8;

export const playGame = (s: Pick<PlaySpot, 'stackBb'>): PreflopGame => ({ n: 9, stackBb: s.stackBb, ante: { type: 'bb', amount: 1 }, openBb: 2.2 });

/** Solved flops per called pot. */
export const FLOPS_PER_POT = 30;
/** Stop of the flop solves (% pot) and their iteration cap (never a time limit: the build is reproducible). */
export const FLOP_TARGET = 0.3;
export const FLOP_MAX_ITERATIONS = 150;

const same = (bets: number[], raises: number[], maxRaises: number): StreetSizes => ({ betSizes: [bets, bets], raiseSizes: [raises, raises], maxRaises });

/**
 * Weight in the flop solves of a hand that only a flawed bot brings (T-11b: the light 3-bet caller): enough to give it a
 * strategy, too little to change the others'. Real range weights are at least MIN_RANGE_WEIGHT (0.02).
 */
export const EXTRA_WEIGHT = 0.01;

/** The flop game that is solved ahead: one bet size, one raise, and a single 66 % bet without raises on later streets. */
export function flopConfig(s: Omit<PreflopSpot, 'shares'>, pot: CalledPot, flop: number[]): PostflopConfig {
  return {
    pot: s.pot, stack: s.stack, board: flop, ...same([0.66], [0.5], 0),
    streets: { flop: same([pot === 'srp' ? 0.5 : 0.33], [0.5], 1) },
    allinThreshold: 0.1, addAllin: false, donk: false, oopRaised: s.oopRaised,
    ranges: [classesToCombos(s.ranges[0]), classesToCombos(s.ranges[1])],
  };
}

/** The river offers an all-in up to this many pots: bigger ones are almost never played, so answers to them are poor. */
const MAX_JAM = 2.5;

/**
 * The turn and river games, solved live from the ranges that reach them. The turn solve plays the river with one size; the
 * river is solved again with all of its own. `leader`: who bet or raised last on the street before (null: checked through).
 */
export function liveConfig(o: { board: number[]; pot: number; stack: number; leader: 0 | 1 | null; ranges: [Float64Array, Float64Array] }): PostflopConfig {
  const turn = o.board.length === 4;
  return {
    pot: o.pot, stack: o.stack, board: o.board,
    ...(turn ? same([0.75], [0.75], 1) : same([0.33, 0.75, 1.5], [0.75], 2)),
    ...(turn ? { streets: { turn: { betSizes: [[0.5, 1], [0.5, 1]], raiseSizes: [[0.75], [0.75]], maxRaises: 1 } } } : {}),
    allinThreshold: 0.15, addAllin: !turn && o.stack <= MAX_JAM * o.pot, donk: false, oopRaised: o.leader !== 1, ranges: o.ranges,
  };
}

/** Stops of the live solves: exploitability (% pot), iterations and time. A river is solved in well under a second. */
export const LIVE_LIMITS = {
  turn: { targetExploitability: 0.3, maxIterations: 400, maxMs: 12_000 },
  river: { targetExploitability: 0.1, maxIterations: 1000, maxMs: 6_000 },
} as const;
