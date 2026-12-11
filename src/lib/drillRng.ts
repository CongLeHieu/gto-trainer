// RNG mode of the drill (T-5): mixed hands are played by frequency with a visible roll 0–99. Pure module.
//
// A roll 0–99 (uniform) is drawn when a hand is shown and displayed for EVERY hand, so its presence does not tell which
// hands are mixed. A hand is mixed iff the solver plays it between MIXED_MIN and 1 − MIXED_MIN of the time AND its EV
// gap |EV(play) − EV(fold)| is below the Inaccuracy limit (bb of the hero's stack): a 10–90% frequency with a real EV gap
// is a non-converged solver frequency, not a mix. Threshold T = round(100 · freq); the roll says play iff roll < T
// (RNG_RULE, shown with the roll before the answer, QA T-B P-3).
//
// Grading (QA T-B P-1): every hand keeps its EV grade. The drill's solve (STUDY_SOLVE) leaves the frequencies of these
// near-indifferent hands far from converged (QA measured |Δfreq| median 0.10 and 14 of 26 mixed classes flipping or
// turning pure against a 10× tighter solve), so following the roll or not is only an informational tag
// ("Đúng / Sai tần suất") and the "Đúng tần suất x/y" stat; Cấp 3 → 4 gates on that stat (drillLevel.ts). A
// stability-aware mixed test (frequency at an intermediate solver checkpoint vs the final one, P-1 option c) would need
// a snapshot inside the CFR+ loop and a new result field through the worker and its caches: not done (BACKLOG).
//
// Honest limit (RNG_NOTE): push/fold Nash is almost pure; about half of the nodes have no mixed class, the others
// usually 1–3, with an EV gap below 0.3bb (usually < 0.05bb). RNG trains frequency discipline, it does not win EV.
import { actName, DrillAction, DrillScore, GRADE_LIMITS, heroDiffBb } from './drill';
import type { StudyReport } from './study';
import { Dealt, dealWeighted } from './trainer';

/** Solver frequency range of a mixed hand: [MIXED_MIN, 1 − MIXED_MIN]. */
export const MIXED_MIN = 0.1;
/** Share of the deals drawn from the mixed classes in RNG mode (when the node has any). */
export const RNG_MIXED_SHARE = 0.25;

/** The roll rule (`word`: shove / call), stated before the answer (QA T-B P-3). */
// Worded conditionally (B-65b): the line shows on every hand, so it must not claim this hand is mixed (that would be a hint).
export const RNG_RULE = (word: string): string => `nếu tay hỗn hợp: ${word} khi RNG < tần suất ${word} của solver (%), ngược lại fold; tay thuần: bỏ qua RNG`;
export const RNG_NOTE = 'Push/fold Nash gần như thuần: khoảng một nửa số node không có tay hỗn hợp nào, các node còn lại thường chỉ 1–3 tay. '
  + 'EV hai hành động ở đó gần như bằng nhau (chênh < 0.3bb, thường < 0.05bb), và tần suất solver của các tay này chưa hội tụ hẳn (có thể lệch '
  + 'vài chục %), nên mọi tay vẫn chấm theo EV; Đúng / Sai tần suất chỉ để tham khảo. Tay hỗn hợp: shove/call nếu RNG < tần suất solver (%), '
  + 'ngược lại fold. RNG ở đây để luyện kỷ luật tần suất, không phải để kiếm thêm EV.';
export const PURE_LINE = 'Tay thuần (RNG không áp dụng)';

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

/**
 * RNG tag of an answer (`s`: its score) for class `cls` with `roll` (QA T-B P-1: the tag never changes the score).
 * Mixed: followed = the action is the one the roll indicates. Pure: followed = the action is the EV-best one.
 * `timeout`: no answer was given, so it is never followed.
 */
export function rngInfo(r: MixReport, cls: number, roll: number, s: Pick<DrillScore, 'action' | 'best'>, timeout = false): RngInfo {
  const t = rngThreshold(r.freq[cls]);
  const mixed = isMixed(r, cls);
  const followed = !timeout && s.action === (mixed ? rngAction(roll, t) : s.best);
  return { roll, t, mixed, followed };
}

/**
 * Feedback line of an RNG answer (`word`: shove / call). Mixed followed: "Đúng tần suất: RNG 37 → shove (solver shove
 * 42%)"; against: "Sai tần suất: RNG 37 → nên shove (…)"; timed out (QA T-B P-7: no frequency choice was made):
 * "RNG 37 → lẽ ra shove (…)"; pure: PURE_LINE.
 */
export function rngLine(x: RngInfo, word: string, timeout = false): string {
  if (!x.mixed) return PURE_LINE;
  const act = actName(rngAction(x.roll, x.t), word);
  const sol = `(solver ${word} ${x.t}%)`;
  if (timeout) return `RNG ${x.roll} → lẽ ra ${act} ${sol}`;
  return x.followed ? `Đúng tần suất: RNG ${x.roll} → ${act} ${sol}` : `Sai tần suất: RNG ${x.roll} → nên ${act} ${sol}`;
}
