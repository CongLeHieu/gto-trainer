// Resteal exercise (BACKLOG R-4, realism round 5): a preflop-drill preset. The hero has 15–25bb and faces one open; every option of
// the solution is there (fold, call, small 3-bet where it has one, all-in). Dealt from the hands around the all-in range, which is the
// decision short stacks meet every orbit. Pure module.
import { dealable, type PfdConfig, type PfdModel, type PfdUnit } from './drillPreflop';
import { pick } from './drill';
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

/** How often each seat's open is dealt, from the SB back (SB, BTN, CO, HJ, LJ, the rest): late seats open the most hands, and a resteal is mostly against them. */
const OPENER_WEIGHT = [4, 8, 6, 4, 3, 2];
/** The next spot among the live ones on a table of `n`: the opener by OPENER_WEIGHT, then any of his spots. null: none left. */
export function drawResteal(units: readonly PfdUnit[], dead: ReadonlySet<string>, n: number, rand: () => number): PfdUnit | null {
  const alive = units.filter((u) => !dead.has(u.key)), openers = [...new Set(alive.map((u) => u.node.opener))];
  if (!openers.length) return null;
  const opener = pick(openers.flatMap((k) => Array<number>(OPENER_WEIGHT[Math.min(n - 2 - k, OPENER_WEIGHT.length - 1)]).fill(k)), rand);
  return pick(alive.filter((u) => u.node.opener === opener), rand);
}

/** The side of the next hand first, all-in or not equally often: the other side has several times the hands. */
export const restealSide = (c: { jams: number[]; others: number[] }, rand: () => number): number[] => (rand() < 0.5 ? c.jams : c.others);
