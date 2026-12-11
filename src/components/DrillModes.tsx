// RNG and speed modes of the drill (T-B: T-5 RNG, T-3 timebank), part of the lazy DrillRun chunk (with
// lib/drillRng.ts and lib/drillTimebank.ts): DrillTab prefetches it when the Drill view mounts and every start awaits it,
// so it is always there when a hand is shown.
//
// The user's own toggles (modeStore, used under Tự chọn; the roll of a hand is drawn by DrillRun show, its scoring is
// lib/drillTimebank.ts scoreModes), and the decision clock: a countdown of the hand's timebank, or a stopwatch (decision
// time) without one. The clock starts when the hero cards are committed and pauses while the page is hidden, the
// settings dialog is open or the drill view is unmounted. Its ticks only update timerStore, so only the timer bar
// re-renders.
//
// Pause state (QA T-B R-5): the module set `pauses` is the single source of truth. The clock's Countdown only runs or
// not (setRunning with `pauses.size === 0`) whenever a reason changes or a hand is shown, so the order in which
// DrillTab's effects (hidden, dialog) and SpotView's (view) run does not matter.
import { fmtSecs } from './display';
import { moduleStore } from './moduleStore';
import { CustomModes, DrillLevel, DrillModes, LEVEL4_TIMEBANK_S, levelModes } from '../lib/drillLevel';
import { RNG_NOTE } from '../lib/drillRng';
import {
  Countdown, decisionMs, DEFAULT_TIMEBANK_S, elapsed, remaining, setRunning, startCountdown, TIMEBANK_CHOICES,
} from '../lib/drillTimebank';

/** The user's own RNG / speed toggles (Tự chọn; not part of the drill config: no re-solve, apply from the next hand). */
export const modeStore = moduleStore<CustomModes>({ rng: false, speed: false, secs: DEFAULT_TIMEBANK_S });
/** Timebank of the shown hand (ms left, total, paused). */
const timerStore = moduleStore({ left: 0, total: 0, paused: false });

/** The hand's modes at `level` (null: Tự chọn = the user's toggles). */
export const modesAt = (level: DrillLevel | null): DrillModes => levelModes(level, modeStore.get());

// ---------------------------------------------------------------------------------------------
// Decision clock
// ---------------------------------------------------------------------------------------------

/**
 * Clock of the shown hand (`key`: its Prepared object); `live`: still shown and unanswered; `onTimeout`: answers it.
 * Timed (a countdown) iff `c.total` is finite; a stopwatch otherwise.
 */
let clock: { key: object; c: Countdown; live: () => boolean; onTimeout: () => void } | null = null;
/** Active pause reasons ('hidden', 'dialog', 'view'): the single source of truth; the clock runs while it is empty. */
const pauses = new Set<string>(['view']);
let ticker: ReturnType<typeof setInterval> | null = null;
const TICK_MS = 100;

function stopTicker() {
  if (ticker !== null) clearInterval(ticker);
  ticker = null;
}

const timing = (): boolean => !!clock && Number.isFinite(clock.c.total) && clock.live();

/** Updates the timer bar and fires the timeout (DrillTab's answer guard blocks a second answer in the same tick). */
function tick() {
  if (!clock || !timing()) return stopTicker();
  const left = remaining(clock.c, performance.now());
  timerStore.set({ left, paused: clock.c.since === null });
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

/**
 * The hero cards of hand `p` are committed: a new clock (new hand; `p.modes.timebank` s, or a stopwatch without one;
 * the timer bar starts full) or back in view (same hand). Back in view, the clock takes the new `live` / `onTimeout`
 * (QA T-B R-1: the old ones belong to the unmounted view and its user).
 */
export function clockShow(p: { modes: DrillModes }, live: () => boolean, onTimeout: () => void) {
  pauses.delete('view');
  const now = performance.now();
  if (clock?.key !== p) {
    const tb = p.modes.timebank;
    const total = tb ? tb * 1000 : Infinity;
    clock = { key: p, c: startCountdown(total, now, pauses.size === 0), live, onTimeout };
    if (tb) timerStore.set({ left: total, total, paused: false });
  } else {
    clock.live = live;
    clock.onTimeout = onTimeout;
    clock.c = setRunning(clock.c, pauses.size === 0, now);
  }
  sync();
}

/** Sets / clears a pause reason (page hidden, settings dialog, drill view unmounted). */
export function clockPause(why: string, on: boolean) {
  if (on) pauses.add(why); else pauses.delete(why);
  if (clock) clock.c = setRunning(clock.c, pauses.size === 0, performance.now());
  sync();
}

/**
 * Stops the clock of hand `key` on its answer: the decision time (ms; capped at MS_CAP and at the timebank) and whether
 * the timebank was already used up (QA T-B T-2). Undefined when the clock is another hand's (QA T-B R-4: e.g. an
 * answer before the view's effect started this hand's clock), so no bogus time is stored.
 */
export function clockStop(key: object): { ms: number; expired: boolean } | undefined {
  stopTicker();
  if (clock?.key !== key) return undefined;
  // Answered: nothing may time it out any more, and the view's callbacks are not kept.
  clock.live = () => false;
  clock.onTimeout = () => {};
  const now = performance.now();
  const ms = decisionMs(elapsed(clock.c, now));
  const total = clock.c.total;
  return Number.isFinite(total) ? { ms: Math.min(ms, total), expired: remaining(clock.c, now) <= 0 } : { ms, expired: false };
}

// ---------------------------------------------------------------------------------------------
// UI
// ---------------------------------------------------------------------------------------------

/**
 * RNG / speed toggles: the user's own under Tự chọn; under a level they show the level's modes, locked. Apply from the
 * next hand shown. The note says honestly how little RNG changes in push/fold.
 */
export function ModesRow({ level }: { level: DrillLevel | null }) {
  const custom = modeStore.use();
  const m = levelModes(level, custom);
  const locked = level !== null;
  // B-74b: why the controls are locked (the visible line below; one title per control for hover).
  const title = locked ? `Cấp ${level} tự đặt chế độ — chọn Tự chọn để đổi` : undefined;
  return (
    <>
      <div className="row dr-modes">
        <label><input type="checkbox" title={title} checked={m.rng} disabled={locked} onChange={(e) => modeStore.set({ rng: e.target.checked })} /> Chế độ RNG (tay hỗn hợp chơi theo tần suất)</label>
        <label><input type="checkbox" title={title} checked={m.timebank !== null} disabled={locked} onChange={(e) => modeStore.set({ speed: e.target.checked })} /> Chế độ tốc độ</label>
        <label>Timebank{' '}
          <select aria-label="Timebank" title={title} value={m.timebank ?? custom.secs} disabled={locked || !custom.speed} onChange={(e) => modeStore.set({ secs: +e.target.value })}>
            {TIMEBANK_CHOICES.map((x) => <option key={x} value={x}>{x} giây</option>)}
          </select>
        </label>
      </div>
      {title && <p className="muted small dr-modes-lock">{title}</p>}
      <p className="muted small">
        {RNG_NOTE} Hết giờ tính như hành động tệ hơn (theo EV), ít nhất Inaccuracy. Cấp 4 dùng timebank {LEVEL4_TIMEBANK_S} giây. Đổi chế độ có hiệu lực từ tay kế tiếp.
      </p>
    </>
  );
}

/** Timebank bar of the shown hand: the only part that re-renders on the clock's ticks (role=timer: no aria-live). */
export function TimerBar() {
  const { left, total, paused } = timerStore.use();
  const frac = total > 0 ? Math.max(0, Math.min(1, left / total)) : 0;
  return (
    <div className="dr-timer" role="timer" aria-label={`Timebank ${Math.round(total / 1000)} giây`}>
      {/* scaleX, not width (perf T-B F-4): the bar animates on the compositor, with no layout per frame. */}
      <div className={`dr-timer-fill${frac < 0.25 ? ' low' : ''}`} style={{ transform: `scaleX(${frac.toFixed(3)})` }} />
      <span className="small">{fmtSecs(left)}{paused ? ' (tạm dừng)' : ''}</span>
    </div>
  );
}
