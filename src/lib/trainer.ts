import { classOf, HAND_CLASSES, Range } from './hands';

/**
 * A class is "near the boundary" of a range when it is mixed (0 < f < 1) or one of its 8 grid
 * neighbours has a different frequency. These are the hands worth drilling; pure hands deep
 * inside / outside the range are trivial.
 */
export function isNearBoundary(range: Range, cls: number): boolean {
  const f = +range[cls];
  if (f > 0 && f < 1) return true;
  const row = Math.floor(cls / 13), col = cls % 13;
  for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
    const r = row + dr, c = col + dc;
    if ((dr || dc) && r >= 0 && r < 13 && c >= 0 && c < 13 && +range[r * 13 + c] !== f) return true;
  }
  return false;
}

const boundaryCache = new WeakMap<Range, number[]>();

/** Near-boundary class indices of a range (memoized per range object; treat ranges as immutable). */
export function boundaryClasses(range: Range): number[] {
  let out = boundaryCache.get(range);
  if (!out) boundaryCache.set(range, (out = HAND_CLASSES.filter((h) => isNearBoundary(range, h.index)).map((h) => h.index)));
  return out;
}

/** Share of deals drawn from near-boundary hands (the rest are uniformly random cards). */
export const HARD_SHARE = 0.5;

/** Dealt hero cards, their class and whether they came from the weighted ("hard") classes. */
export interface Dealt {
  cards: [number, number];
  cls: number;
  hard: boolean;
  /** Drill (B-60): dealt from the premium hands of an ICM node that plays ≤ 5% (drill.ts dealPremium). */
  prem?: true;
}

/**
 * With probability `share` a class drawn from `classes` (weighted by combo count) and one of its combos in random
 * order, otherwise two uniformly random cards. Shared by the RFI drill and the tournament drill (drill.ts dealHand).
 */
export function dealWeighted(classes: readonly number[], share: number, rand: () => number = Math.random): Dealt {
  if (classes.length && rand() < share) {
    const total = classes.reduce((s, i) => s + HAND_CLASSES[i].combos.length, 0);
    let x = rand() * total;
    let cls = classes[classes.length - 1];
    for (const i of classes) {
      x -= HAND_CLASSES[i].combos.length;
      if (x < 0) { cls = i; break; }
    }
    const combos = HAND_CLASSES[cls].combos;
    const [a, b] = combos[(rand() * combos.length) | 0];
    return { cards: rand() < 0.5 ? [a, b] : [b, a], cls, hard: true };
  }
  const a = (rand() * 52) | 0;
  let b: number;
  do b = (rand() * 52) | 0; while (b === a);
  return { cards: [a, b], cls: classOf(a, b), hard: false };
}

/**
 * Deal two cards for a drill. With probability HARD_SHARE the hand class is drawn from the
 * near-boundary classes (weighted by combo count), otherwise two uniformly random cards.
 */
export const dealCards = (range: Range, rand: () => number = Math.random): [number, number] =>
  dealWeighted(boundaryClasses(range), HARD_SHARE, rand).cards;

export type Verdict = 'correct' | 'mixed' | 'minor' | 'severe';

export interface Grade {
  /** Frequency of the chosen action in the reference range. */
  freq: number;
  /** Raise frequency of the hand in the reference range. */
  raise: number;
  /** Counted as correct for stats (chosen action played >= 25% of the time). */
  correct: boolean;
  verdict: Verdict;
}

/**
 * correct: pure spot answered right; mixed: mixed spot where the chosen action is played >= 25%;
 * minor: wrong but the hand is near the range boundary; severe: the chosen action is never played
 * and the hand is far from the boundary (e.g. folding AA, opening 72o).
 */
export function grade(range: Range, cls: number, action: 'raise' | 'fold'): Grade {
  const raise = +range[cls];
  const freq = action === 'raise' ? raise : 1 - raise;
  const correct = freq >= 0.25;
  let verdict: Verdict;
  if (correct) verdict = raise > 0 && raise < 1 ? 'mixed' : 'correct';
  else verdict = freq === 0 && !isNearBoundary(range, cls) ? 'severe' : 'minor';
  return { freq, raise, correct, verdict };
}

