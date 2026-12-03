// Speed mode / timebank of the drill (T-3). Pure module: the timeout's scoring and a pausable countdown model (the UI
// drives it with its own clock and timer, so tests can use fake times).
//
// The countdown starts when the hero cards are shown (not while solving) and pauses while the page is hidden, the
// settings dialog is open or the drill view is not shown. On timeout the recorded action is the WORSE-EV action (exact EV
// tie: fold), the loss is its EV loss, and the grade is gradeOf(loss) but at least Inaccuracy: a timeout is never Best or
// Correct. An answer recorded when no time is left counts as a timeout too (QA T-B T-2: the ticks run every 100 ms, so a
// late click can land before the tick that fires the timeout). Every answer records its decision time (ms, the
// countdown's running time; capped at MS_CAP, and at the timebank when there is one).
//
// Defaults (QA T-B P-8): Cấp 4 runs a 10 s timebank (LEVEL4_TIMEBANK_S: each hand is a new table to read); the Tự chọn
// speed toggle keeps its own default of 8 s, its user picks 5 / 8 / 10 / 15 s.
import { DrillAction, DrillGrade, DrillScore, GRADES, scoreDecision } from './drill';
import { RngInfo, rngScore } from './drillRng';
import type { StudyReport } from './study';

/** Timebank choices of "Chế độ tốc độ" (seconds) and its default (Cấp 4's is LEVEL4_TIMEBANK_S in drillLevel.ts). */
export const TIMEBANK_CHOICES = [5, 8, 10, 15] as const;
export const DEFAULT_TIMEBANK_S = 8;
/** Largest decision time stored (ms): 10 minutes. */
export const MS_CAP = 600_000;

/** Feedback line of a timeout (QA T-B P-7: with two actions it is the worse one, by EV). */
export const TIMEOUT_LINE = (action: string) => `Hết giờ: tính như hành động tệ hơn (theo EV): ${action}.`;

/** The grade `g` but at least `floor` (GRADES order: best < correct < inaccuracy < mistake < blunder). */
export const atLeast = (g: DrillGrade, floor: DrillGrade): DrillGrade => (GRADES.indexOf(g) >= GRADES.indexOf(floor) ? g : floor);

type EvReport = Parameters<typeof scoreDecision>[0];

/** The worse-EV action of class `cls` (exact tie: fold). */
export function worseAction(r: Pick<EvReport, 'evAction' | 'evFold'>, cls: number): DrillAction {
  return r.evAction[cls] < r.evFold[cls] ? 'play' : 'fold';
}

/** Score of a timeout: the worse-EV action, its EV loss, grade at least Inaccuracy. */
export function timeoutScore(r: EvReport, cls: number): DrillScore {
  const s = scoreDecision(r, cls, worseAction(r, cls));
  return { ...s, grade: atLeast(s.grade, 'inaccuracy') };
}

/** Score of an answer in its modes ('timeout': timeoutScore), then the RNG tag (drillRng rngScore) when the hand has a roll. */
export function scoreModes(
  r: EvReport & Pick<StudyReport, 'diffBb'>, cls: number, action: DrillAction | 'timeout', roll: number | undefined,
  score: (a: DrillAction) => DrillScore,
): { score: DrillScore; rng?: RngInfo } {
  const timeout = action === 'timeout';
  const s = timeout ? timeoutScore(r, cls) : score(action);
  return roll === undefined ? { score: s } : rngScore(r, cls, roll, s, timeout);
}

/** Decision time to store: whole ms in [0, MS_CAP] (non-finite → MS_CAP). */
export const decisionMs = (ms: number): number => (Number.isFinite(ms) ? Math.min(MS_CAP, Math.max(0, Math.round(ms))) : MS_CAP);

/**
 * A pausable countdown (times in ms from any monotonic clock). `total` Infinity = a stopwatch (decision time without a
 * timebank). `used`: running time before `since`; `since`: when it last started running, null while paused. `pauses`:
 * the active pause reasons (it runs only with none).
 */
export interface Countdown { total: number; used: number; since: number | null; pauses: readonly string[] }

/** A countdown of `total` ms, running from `now` unless `pauses` are active. */
export const startCountdown = (total: number, now: number, pauses: readonly string[] = []): Countdown =>
  ({ total, used: 0, since: pauses.length ? null : now, pauses: [...pauses] });

/** Running time so far (ms). */
export const elapsed = (c: Countdown, now: number): number => c.used + (c.since === null ? 0 : Math.max(0, now - c.since));

/** Time left (ms, ≥ 0). */
export const remaining = (c: Countdown, now: number): number => Math.max(0, c.total - elapsed(c, now));

/** The countdown with pause reason `why` set (on) or cleared (off); it runs while no reason is set. */
export function setPause(c: Countdown, why: string, on: boolean, now: number): Countdown {
  const has = c.pauses.includes(why);
  if (has === on) return c;
  const pauses = on ? [...c.pauses, why] : c.pauses.filter((p) => p !== why);
  if (pauses.length && c.since !== null) return { ...c, used: elapsed(c, now), since: null, pauses };
  if (!pauses.length && c.since === null) return { ...c, since: now, pauses };
  return { ...c, pauses };
}
