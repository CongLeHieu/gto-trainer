// From a solved preflop sub-game (preflop.ts, the shipped grid) to a postflop spot: which player is in position, both
// ranges as they reach the flop, the pot and the stack behind. Pure; the lab fills its form with it and the bots
// (docs/BOTS.md) will start their hands from it.
import { CalledPot, calledPotChips, inPosition, PreflopGame, PreflopOpenerResult, PreflopNodeSolution, PfAction } from '../preflop';
import { rangeToString, rangeWeight } from '../hands';
import { PRESETS, SpotForm } from './spot';

/** The pots of the picker: the responder calls the raise or the 4-bet, the opener calls the 3-bet; the SB limps and the BB checks or raises. */
export const CALLED_POTS: readonly (readonly [CalledPot, string])[] = [
  ['srp', 'Raise, call'], ['threeBetPot', '3-bet, call'], ['fourBetPot', '4-bet, call'], ['limpPot', 'SB limp, check'], ['isoPot', 'SB limp, raise, call'],
];

/**
 * Hands below this share of the range's most frequent hand are left out: the grid stores frequencies in steps of 0.5 %,
 * and each extra combo makes every node of the postflop tree bigger.
 */
export const MIN_RANGE_WEIGHT = 0.02;

/** See `PreflopSpot.shares`. */
export const RARE_SHARE = 0.005;

export interface PreflopSpot {
  /** Seats (action order) of [OOP, IP]. */
  seats: [number, number];
  /** 169-class weights of [OOP, IP], scaled so that the most frequent hand is 1. */
  ranges: [number[], number[]];
  /**
   * Share of all hands (0..1) each of [OOP, IP] brings to the flop, before scaling: below RARE_SHARE the line is one the
   * preflop solution almost never plays, and its range is mostly solver noise (QA P4-3 P-2).
   */
  shares: [number, number];
  /** Pot and effective stack behind when the flop is dealt (bb). */
  pot: number;
  stack: number;
  /** OOP may open the flop betting: he made the last raise before the flop, or nobody raised (a limped pot). */
  oopRaised: boolean;
}

const freq = (s: PreflopNodeSolution | null | undefined, a: PfAction): ArrayLike<number> | null => {
  const i = s ? s.actions.indexOf(a) : -1;
  return i < 0 ? null : s!.freq[i];
};

/** Product of the steps of a line per class, scaled and trimmed; null when a step does not exist or no hand gets there. */
function lineRange(...steps: (ArrayLike<number> | null)[]): { range: number[]; share: number } | null {
  if (steps.some((s) => !s)) return null;
  const w = Array.from({ length: 169 }, (_, h) => steps.reduce((x, s) => x * s![h], 1));
  const top = Math.max(...w);
  return top > 0 ? { range: w.map((x) => (x / top < MIN_RANGE_WEIGHT ? 0 : x / top)), share: rangeWeight(w) } : null;
}

/**
 * The postflop spot of a called pot between the opener `res.k` and responder `j`. `raiseReach`: the opener's raising range
 * reaching each responder (PreflopSolution.raiseReach). null when the solution has no such pot.
 */
export function preflopSpot(game: PreflopGame, res: PreflopOpenerResult & { raiseReach: (number[] | null)[] }, j: number, pot: CalledPot): PreflopSpot | null {
  const k = res.k;
  const chips = calledPotChips(game, k, j, pot);
  if (!chips) return null;
  const raise = res.raiseReach[j] ?? null, threeBet = freq(res.vsRaise[j], 'raise');
  const [opener, responder] =
    pot === 'srp' ? [lineRange(raise), lineRange(freq(res.vsRaise[j], 'call'))]
      : pot === 'threeBetPot' ? [lineRange(raise, freq(res.vs3bet[j], 'call')), lineRange(threeBet)]
        : pot === 'fourBetPot' ? [lineRange(raise, freq(res.vs3bet[j], 'raise')), lineRange(threeBet, freq(res.vs4betRaise[j], 'call'))]
          : pot === 'limpPot' ? [lineRange(freq(res.open, 'call')), lineRange(freq(res.vsLimp[j], 'call'))]
            : [lineRange(freq(res.open, 'call'), freq(res.vsIso[j], 'call')), lineRange(freq(res.vsLimp[j], 'raise'))];
  if (!opener || !responder) return null;
  const responderIp = inPosition(game.n, k, j);
  const [oop, ip] = responderIp ? [opener, responder] : [responder, opener];
  const openerRaisedLast = pot === 'srp' || pot === 'fourBetPot';
  return {
    seats: responderIp ? [k, j] : [j, k],
    ranges: [oop.range, ip.range],
    shares: [oop.share, ip.share],
    pot: chips.pot,
    stack: chips.behind,
    oopRaised: pot === 'limpPot' || openerRaisedLast === responderIp,
  };
}

const chipText = (x: number) => String(Math.round(x * 1000) / 1000);

/** The lab's form for a preflop spot on `flop` (three cards as text), with the flop sample's bet sizes. */
export function preflopSpotForm(s: PreflopSpot, flop: string): SpotForm {
  return {
    ...PRESETS.flop, board: flop, pot: chipText(s.pot), stack: chipText(s.stack), oopRaised: s.oopRaised,
    oop: rangeToString(s.ranges[0]), ip: rangeToString(s.ranges[1]),
  };
}
