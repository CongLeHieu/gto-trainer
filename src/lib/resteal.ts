// Resteal exercise (BACKLOG R-4, realism round 5): a preflop-drill preset. The hero has 15–25bb and faces one open; every option of
// the solution is there (fold, call, small 3-bet where it has one, all-in). Dealt from the hands around the all-in range, which is the
// decision short stacks meet every orbit. Pure module.
import { dealable, type PfdConfig, type PfdModel } from './drillPreflop';
import type { PreflopReport } from './preflopStudy';

/** The grid's stacks from which people re-shove over an open. */
export const RESTEAL_STACKS: readonly number[] = [15, 20, 25];
/** A seat that re-shoves fewer hands than this (%) has nothing to practise. */
const MIN_JAM_PCT = 3;
/** An all-in that trails the best play by less than this (bb) is a hand to think about. */
const NEAR_BB = 0.3;
/** Decisions on both sides of the line, or the answer would be known before the cards. */
const MIN_CLASSES = 6;

export const restealConfig = (model: PfdModel): PfdConfig => ({ kinds: ['vsRaise'], stacks: RESTEAL_STACKS.slice(), model, hardShare: 0.85, resteal: true });

/** The hands to go all-in with at a node and the ones just short of it, or null when the seat hardly re-shoves. */
export function restealClasses(r: PreflopReport): { jams: number[]; others: number[] } | null {
  const jam = r.actions.indexOf('allin');
  if (r.node.kind !== 'vsRaise' || jam < 0 || (r.summary[jam]?.pct ?? 0) < MIN_JAM_PCT) return null;
  const near = r.best.flatMap((b, h) => (dealable(r, h) && (b === jam || r.evVsFold[b][h] - r.evVsFold[jam][h] < NEAR_BB) ? [h] : []));
  const jams = near.filter((h) => r.best[h] === jam), others = near.filter((h) => r.best[h] !== jam);
  return jams.length >= MIN_CLASSES && others.length >= MIN_CLASSES ? { jams, others } : null;
}

/** The side of the next hand first, all-in or not equally often: the other side has several times the hands. */
export const restealSide = (c: { jams: number[]; others: number[] }, rand: () => number): number[] => (rand() < 0.5 ? c.jams : c.others);
