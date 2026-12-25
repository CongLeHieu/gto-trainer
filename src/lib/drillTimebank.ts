// Speed mode / timebank of the drill (T-3). Pure module: the timeout's scoring and a pausable countdown model (the UI
// drives it with its own clock and timer, so tests can use fake times).
//
// The countdown starts when the hero cards are shown (not while solving) and pauses while the page is hidden, the
// settings dialog is open or the drill view is not shown. On timeout the hand is folded, as at a real
// table (never an all-in the player did not choose, realism review 2 D-1): the loss is the fold's EV loss, the grade at
// least Inaccuracy, so a timeout is never Best or Correct. An answer recorded when no time is left counts as a timeout too (QA T-B T-2: the ticks run every 100 ms, so a
// late click can land before the tick that fires the timeout). Every answer records its decision time (ms, the
// countdown's running time; capped at MS_CAP, and at the timebank when there is one).
//
// Defaults (QA T-B P-8): Cấp 4 runs a 10 s timebank (LEVEL4_TIMEBANK_S: each hand is a new table to read); the Tự chọn
// speed toggle keeps its own default of 8 s, its user picks 5 / 8 / 10 / 15 s.
import { DrillAction, DrillGrade, DrillScore, GRADE_LABELS, GRADES, scoreDecision, softFold } from './drill';
import { RngInfo, rngInfo } from './drillRng';
import type { StudyReport } from './study';

/** Timebank choices of "Chế độ tốc độ" (seconds) and its default (Cấp 4's is LEVEL4_TIMEBANK_S in drillLevel.ts). */
export const TIMEBANK_CHOICES = [5, 8, 10, 15] as const;
export const DEFAULT_TIMEBANK_S = 8;
/** Largest decision time stored (ms): 10 minutes. */
export const MS_CAP = 600_000;

/** Feedback line of a timeout. */
export const TIMEOUT_LINE = `Hết giờ thì tự fold như ở bàn thật, và chấm ít nhất ${GRADE_LABELS.inaccuracy}.`;

/** The grade `g` but at least `floor` (GRADES order: best < correct < inaccuracy < mistake < blunder). */
export const atLeast = (g: DrillGrade, floor: DrillGrade): DrillGrade => (GRADES.indexOf(g) >= GRADES.indexOf(floor) ? g : floor);

type EvReport = Parameters<typeof scoreDecision>[0];

/** Score of a timeout: a fold, its EV loss, grade at least Inaccuracy. */
export function timeoutScore(r: EvReport, cls: number): DrillScore {
  const s = scoreDecision(r, cls, 'fold');
  return { ...s, grade: atLeast(s.grade, 'inaccuracy') };
}

/** Score of an answer in its modes ('timeout': timeoutScore, else scoreDecision), and the RNG tag (drillRng rngInfo) when the hand has a roll. */
export function scoreModes(
  r: EvReport & Pick<StudyReport, 'diffBb'>, cls: number, action: DrillAction | 'timeout', roll: number | undefined,
): { score: DrillScore; rng?: RngInfo } {
  const timeout = action === 'timeout';
  const score = timeout ? timeoutScore(r, cls) : softFold(scoreDecision(r, cls, action), r, true);
  return roll === undefined ? { score } : { score, rng: rngInfo(r, cls, roll, score, timeout) };
}

/** Decision time to store: whole ms in [0, MS_CAP] (non-finite → MS_CAP). */
export const decisionMs = (ms: number): number => (Number.isFinite(ms) ? Math.min(MS_CAP, Math.max(0, Math.round(ms))) : MS_CAP);

/**
 * A pausable countdown (times in ms from any monotonic clock). `total` Infinity = a stopwatch (decision time without a
 * timebank). `used`: running time before `since`; `since`: when it last started running, null while paused. Why it is
 * paused is the caller's state (DrillModes' pause set), not the countdown's.
 */
export interface Countdown { total: number; used: number; since: number | null }

/** A countdown of `total` ms, running from `now` (or paused when `running` is false). */
export const startCountdown = (total: number, now: number, running = true): Countdown => ({ total, used: 0, since: running ? now : null });

/** Running time so far (ms). */
export const elapsed = (c: Countdown, now: number): number => c.used + (c.since === null ? 0 : Math.max(0, now - c.since));

/** Time left (ms, ≥ 0). */
export const remaining = (c: Countdown, now: number): number => Math.max(0, c.total - elapsed(c, now));

/** The countdown running or paused from `now` (the same object when it already is). */
export function setRunning(c: Countdown, running: boolean, now: number): Countdown {
  if (running === (c.since !== null)) return c;
  return running ? { ...c, since: now } : { ...c, used: elapsed(c, now), since: null };
}
