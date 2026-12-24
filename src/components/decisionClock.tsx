// Decision clock of a drill (T-B; shared with the preflop drill since B-45b): a countdown of the hand's timebank, or a
// stopwatch (decision time) without one. It starts when the hero cards are committed and pauses while the page is hidden,
// the settings dialog or the glossary is open, or the drill view is unmounted. Its ticks only update its own store, so
// only the timer bar re-renders. Each drill has its own clock: a hand left in one view keeps its time.
//
// Pause state (QA T-B R-5): the set `pauses` is the single source of truth. The Countdown only runs or not (setRunning
// with `pauses.size === 0`) whenever a reason changes or a hand is shown, so the order in which the page's effects
// (hidden, dialog) and the hand's (view) run does not matter.
import { fmtSecs } from './display';
import { moduleStore } from './moduleStore';
import { Countdown, decisionMs, elapsed, remaining, setRunning, startCountdown } from '../lib/drillTimebank';
import type { DrillModes } from '../lib/drillLevel';

const TICK_MS = 100;

export function decisionClock() {
  /** Timebank of the shown hand (ms left, total, paused). */
  const timer = moduleStore({ left: 0, total: 0, paused: false });
  /**
   * Clock of the shown hand (`key`: its object); `live`: still shown and unanswered; `onTimeout`: answers it. Timed (a
   * countdown) iff `c.total` is finite; a stopwatch otherwise.
   */
  let clock: { key: object; c: Countdown; live: () => boolean; onTimeout: () => void } | null = null;
  /** Active pause reasons ('hidden', 'dialog', 'glossary', 'view'): the clock runs while it is empty. */
  const pauses = new Set<string>(['view']);
  let ticker: ReturnType<typeof setInterval> | null = null;

  function stopTicker() {
    if (ticker !== null) clearInterval(ticker);
    ticker = null;
  }

  const timing = (): boolean => !!clock && Number.isFinite(clock.c.total) && clock.live();

  /** Updates the timer bar and fires the timeout (the drill's answer guard blocks a second answer in the same tick). */
  function tick() {
    if (!clock || !timing()) return stopTicker();
    const left = remaining(clock.c, performance.now());
    timer.set({ left, paused: clock.c.since === null });
    if (left <= 0) {
      stopTicker();
      clock.onTimeout();
    }
  }

  /** Timer bar up to date; the ticker runs only while the timed hand's countdown runs. */
  function sync() {
    stopTicker();
    if (!clock || !timing()) return;
    tick();
    if (clock && timing() && clock.c.since !== null) ticker = setInterval(tick, TICK_MS);
  }

  return {
    timer,

    /**
     * The hero cards of hand `p` are committed: a new clock (new hand; `p.modes.timebank` s, or a stopwatch without one;
     * the timer bar starts full) or back in view (same hand). Back in view, the clock takes the new `live` / `onTimeout`
     * (QA T-B R-1: the old ones belong to the unmounted view and its user).
     */
    show(p: { modes: DrillModes }, live: () => boolean, onTimeout: () => void) {
      pauses.delete('view');
      const now = performance.now();
      if (clock?.key !== p) {
        const tb = p.modes.timebank;
        const total = tb ? tb * 1000 : Infinity;
        clock = { key: p, c: startCountdown(total, now, pauses.size === 0), live, onTimeout };
        if (tb) timer.set({ left: total, total, paused: false });
      } else {
        clock.live = live;
        clock.onTimeout = onTimeout;
        clock.c = setRunning(clock.c, pauses.size === 0, now);
      }
      sync();
    },

    /** Sets / clears a pause reason (page hidden, settings dialog, drill view unmounted). */
    pause(why: string, on: boolean) {
      if (on) pauses.add(why); else pauses.delete(why);
      if (clock) clock.c = setRunning(clock.c, pauses.size === 0, performance.now());
      sync();
    },

    /**
     * Stops the clock of hand `key` on its answer: the decision time (ms; capped at MS_CAP and at the timebank) and
     * whether the timebank was already used up (QA T-B T-2). Undefined when the clock is another hand's (QA T-B R-4: e.g.
     * an answer before the view's effect started this hand's clock), so no bogus time is stored.
     */
    stop(key: object): { ms: number; expired: boolean } | undefined {
      stopTicker();
      if (clock?.key !== key) return undefined;
      // Answered: nothing may time it out any more, and the view's callbacks are not kept.
      clock.live = () => false;
      clock.onTimeout = () => {};
      const now = performance.now();
      const ms = decisionMs(elapsed(clock.c, now));
      const total = clock.c.total;
      return Number.isFinite(total) ? { ms: Math.min(ms, total), expired: remaining(clock.c, now) <= 0 } : { ms, expired: false };
    },
  };
}
export type DecisionClock = ReturnType<typeof decisionClock>;

/** Timebank bar of the shown hand: the only part that re-renders on the clock's ticks (role=timer: no aria-live). */
export function TimerBar({ clock }: { clock: DecisionClock }) {
  const { left, total, paused } = clock.timer.use();
  const frac = total > 0 ? Math.max(0, Math.min(1, left / total)) : 0;
  return (
    <div className="dr-timer" role="timer" aria-label={`Timebank ${Math.round(total / 1000)} giây`}>
      {/* scaleX, not width (perf T-B F-4): the bar animates on the compositor, with no layout per frame. */}
      <div className={`dr-timer-fill${frac < 0.25 ? ' low' : ''}`} style={{ transform: `scaleX(${frac.toFixed(3)})` }} />
      <span className="small">{fmtSecs(left)}{paused ? ' (tạm dừng)' : ''}</span>
    </div>
  );
}
