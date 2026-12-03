// RNG mode of the drill (T-5): mixed hands are played by frequency with a visible roll 0–99. Pure module.
//
// A roll 0–99 (uniform) is drawn when a hand is shown and displayed for EVERY hand, so its presence does not tell which
// hands are mixed. A hand is mixed iff the solver plays it between MIXED_MIN and 1 − MIXED_MIN of the time AND its EV
// gap |EV(play) − EV(fold)| is below the Inaccuracy limit (bb of the hero's stack): a 10–90% frequency with a real EV gap
// is a non-converged solver frequency, not a mix. Threshold T = round(100 · freq); the roll says play iff roll < T.
//
// Grading of a mixed hand: following the roll is Best; against the roll it is the EV grade but at least Inaccuracy (the
// recorded EV loss stays the true, tiny one, so EV accuracy is unchanged). Pure hands are graded exactly as without RNG.
//
// Honest limit (RNG_NOTE): push/fold Nash is almost pure. Each node has only a few classes near the threshold, the EV of
// the two actions there differs by < 0.05bb, and the solver frequencies carry convergence error. RNG trains frequency
// discipline, it does not win EV.
import { DrillAction, DrillGrade, DrillScore, GRADE_LIMITS, GRADES, heroDiffBb } from './drill';
import type { StudyReport } from './study';
import { Dealt, dealWeighted } from './trainer';

/** Solver frequency range of a mixed hand: [MIXED_MIN, 1 − MIXED_MIN]. */
export const MIXED_MIN = 0.1;
/** Share of the deals drawn from the mixed classes in RNG mode (when the node has any). */
export const RNG_MIXED_SHARE = 0.25;

export const RNG_NOTE = 'Push/fold Nash gần như thuần: mỗi node chỉ vài tay sát ngưỡng là hỗn hợp, EV hai hành động ở đó chênh < 0.05bb, và tần suất solver có sai số hội tụ. RNG ở đây để luyện kỷ luật tần suất, không phải để kiếm thêm EV.';
export const PURE_LINE = 'Tay thuần — RNG không đổi hành động';

type MixReport = Pick<StudyReport, 'freq' | 'diffBb'> & Partial<Pick<StudyReport, 'chipValue' | 'heroChipValue' | 'mode'>>;

/** Class h is mixed at this node (10–90% and an EV gap below the Inaccuracy limit). */
export function isMixed(r: MixReport, h: number): boolean {
  const f = r.freq[h];
  return f >= MIXED_MIN && f <= 1 - MIXED_MIN && Math.abs(heroDiffBb(r, h)) < GRADE_LIMITS.inaccuracy;
}

/** Every mixed class of the node. */
export function mixedClasses(r: MixReport): number[] {
  const out: number[] = [];
  for (let h = 0; h < r.freq.length; h++) if (isMixed(r, h)) out.push(h);
  return out;
}

/** A roll 0–99 (uniform). */
export const drawRoll = (rand: () => number = Math.random): number => Math.min(99, Math.floor(rand() * 100));

/** Threshold of a frequency: round(100 · freq). */
export const rngThreshold = (freq: number): number => Math.round(100 * freq);

/** The action the roll indicates at threshold t: play iff roll < t. */
export const rngAction = (roll: number, t: number): DrillAction => (roll < t ? 'play' : 'fold');

/**
 * RNG dealing: with probability RNG_MIXED_SHARE a mixed class (combo-weighted; flagged hard, mixed classes are within
 * HARD_BB of the line), else `fallback` (the level's / config's dealing). No mixed class at the node → always fallback.
 */
export function dealRng(r: MixReport, fallback: () => Dealt, rand: () => number = Math.random): Dealt {
  const mixed = mixedClasses(r);
  if (mixed.length && rand() < RNG_MIXED_SHARE) return { ...dealWeighted(mixed, 1, rand), hard: true };
  return fallback();
}

/** What is stored in `spot.rng`: roll, threshold, mixed, followed (pure hands: followed = the action is EV-best). */
export interface RngInfo { roll: number; t: number; mixed: boolean; followed: boolean }

/** The grade `g` but at least `floor` (GRADES order: best < correct < inaccuracy < mistake < blunder). */
export const atLeast = (g: DrillGrade, floor: DrillGrade): DrillGrade => (GRADES.indexOf(g) >= GRADES.indexOf(floor) ? g : floor);

/**
 * RNG grading of a scored answer for class `cls` with `roll`. Mixed: followed → Best, against → at least Inaccuracy
 * (lossBb / stakeBb untouched). Pure: the score as is (followed = the score's action is the EV-best one). `timeout`:
 * no answer was given, so a mixed hand counts as not followed (the timeout's own grade already is ≥ Inaccuracy).
 */
export function rngScore(r: MixReport, cls: number, roll: number, s: DrillScore, timeout = false): { score: DrillScore; rng: RngInfo } {
  const t = rngThreshold(r.freq[cls]);
  if (!isMixed(r, cls)) return { score: s, rng: { roll, t, mixed: false, followed: !timeout && s.action === s.best } };
  const followed = !timeout && s.action === rngAction(roll, t);
  return { score: { ...s, grade: followed ? 'best' : atLeast(s.grade, 'inaccuracy') }, rng: { roll, t, mixed: true, followed } };
}

/**
 * Feedback line of an RNG answer (`word`: shove / call). Mixed followed: "Đúng tần suất: RNG 37 → shove (solver shove
 * 42%)"; against: "Sai tần suất: RNG 37 → nên shove (solver shove 42%)"; pure: PURE_LINE.
 */
export function rngLine(x: RngInfo, word: string): string {
  if (!x.mixed) return PURE_LINE;
  const act = rngAction(x.roll, x.t) === 'play' ? word : 'fold';
  return x.followed ? `Đúng tần suất: RNG ${x.roll} → ${act} (solver ${word} ${x.t}%)` : `Sai tần suất: RNG ${x.roll} → nên ${act} (solver ${word} ${x.t}%)`;
}
