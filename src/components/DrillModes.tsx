// RNG and speed modes of the drill (T-B: T-5 RNG, T-3 timebank): own lazy chunk with lib/drillRng.ts and
// lib/drillTimebank.ts. DrillTab loads it together with the first spot's solve (and for the toggles in the config
// panel), so it is always there when a hand is shown.
//
// The user's own toggles (modeStore, used under Tự chọn), the dealing / scoring of a hand in its modes, and the decision
// clock: a countdown of the hand's timebank, or a stopwatch (decision time) without one. The clock starts when the hero
// cards are committed and pauses while the page is hidden, the settings dialog is open or the drill view is unmounted.
// Its ticks only update timerStore, so only the timer bar re-renders.
import { moduleStore } from './moduleStore';
import type { DealtHand, DrillAction, DrillScore } from '../lib/drill';
import { CustomModes, DrillLevel, DrillModes, levelModes } from '../lib/drillLevel';
import { dealRng, drawRoll, RngInfo, RNG_NOTE, rngScore } from '../lib/drillRng';
import {
  Countdown, decisionMs, DEFAULT_TIMEBANK_S, elapsed, remaining, setPause, startCountdown, TIMEBANK_CHOICES, timeoutScore,
} from '../lib/drillTimebank';
import type { StudyReport } from '../lib/study';

/** The user's own RNG / speed toggles (Tự chọn; not part of the drill config: no re-solve, apply from the next hand). */
export const modeStore = moduleStore<CustomModes>({ rng: false, speed: false, secs: DEFAULT_TIMEBANK_S });
/** Timebank of the shown hand (ms left, total, paused). */
const timerStore = moduleStore({ left: 0, total: 0, paused: false });

/** The hand's modes at `level` (null: Tự chọn = the user's toggles). */
export const modesAt = (level: DrillLevel | null): DrillModes => levelModes(level, modeStore.get());

/** Deals in RNG mode (dealRng around the level's dealing) and draws the roll; without RNG, the level's dealing as is. */
export function dealModes(r: Parameters<typeof dealRng>[0], modes: DrillModes, deal: () => DealtHand): { deal: DealtHand; roll?: number } {
  if (modes.timebank) timerStore.set({ left: modes.timebank * 1000, total: modes.timebank * 1000, paused: false });
  if (!modes.rng) return { deal: deal() };
  return { deal: dealRng(r, deal), roll: drawRoll() };
}

/** Score of an answer ('timeout': the worse-EV action, ≥ Inaccuracy), then RNG grading when the hand has a roll. */
export function scoreModes(
  r: Parameters<typeof timeoutScore>[0] & Pick<StudyReport, 'diffBb'>, cls: number, action: DrillAction | 'timeout', roll: number | undefined,
  score: (a: DrillAction) => DrillScore,
): { score: DrillScore; rng?: RngInfo } {
  const timeout = action === 'timeout';
  const s = timeout ? timeoutScore(r, cls) : score(action);
  return roll === undefined ? { score: s } : rngScore(r, cls, roll, s, timeout);
}

// ---------------------------------------------------------------------------------------------
// Decision clock
// ---------------------------------------------------------------------------------------------

/** Clock of the shown hand (`key`: its Prepared object); `live`: still shown and unanswered; `onTimeout`: answers it. */
let clock: { key: object; timed: boolean; c: Countdown; live: () => boolean; onTimeout: () => void } | null = null;
/** Active pause reasons ('hidden', 'dialog', 'view'), also applied to the next hand's clock. */
const pauses = new Set<string>(['view']);
let ticker: ReturnType<typeof setInterval> | null = null;
const TICK_MS = 100;

function stopTicker() {
  if (ticker !== null) clearInterval(ticker);
  ticker = null;
}

const timing = (): boolean => !!clock && clock.timed && clock.live();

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

/** The hero cards of hand `key` are committed: a new clock (new hand) or back in view (same hand). */
export function clockShow(key: object, timebank: number | null, live: () => boolean, onTimeout: () => void) {
  pauses.delete('view');
  const now = performance.now();
  if (clock?.key !== key) clock = { key, timed: !!timebank, c: startCountdown(timebank ? timebank * 1000 : Infinity, now, [...pauses]), live, onTimeout };
  else clock.c = setPause(clock.c, 'view', false, now);
  sync();
}

/** Sets / clears a pause reason (page hidden, settings dialog, drill view unmounted). */
export function clockPause(why: string, on: boolean) {
  if (on) pauses.add(why); else pauses.delete(why);
  if (!clock) return;
  clock.c = setPause(clock.c, why, on, performance.now());
  sync();
}

/** Stops the clock of hand `key` on its answer: the decision time (ms, capped; 0 for another hand). */
export function clockStop(key: object): number {
  stopTicker();
  return clock?.key === key ? decisionMs(elapsed(clock.c, performance.now())) : 0;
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
  return (
    <>
      <div className="row dr-modes">
        <label><input type="checkbox" checked={m.rng} disabled={locked} onChange={(e) => modeStore.set({ rng: e.target.checked })} /> Chế độ RNG (tay hỗn hợp chơi theo tần suất)</label>
        <label><input type="checkbox" checked={m.timebank !== null} disabled={locked} onChange={(e) => modeStore.set({ speed: e.target.checked })} /> Chế độ tốc độ</label>
        <label>Timebank{' '}
          <select aria-label="Timebank" value={m.timebank ?? custom.secs} disabled={locked || !custom.speed} onChange={(e) => modeStore.set({ secs: +e.target.value })}>
            {TIMEBANK_CHOICES.map((x) => <option key={x} value={x}>{x} giây</option>)}
          </select>
        </label>
      </div>
      <p className="muted small">
        {RNG_NOTE} Hết giờ tính như hành động tệ nhất (ít nhất Inaccuracy). Đổi chế độ có hiệu lực từ tay kế tiếp.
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
      <div className={`dr-timer-fill${frac < 0.25 ? ' low' : ''}`} style={{ width: `${(frac * 100).toFixed(1)}%` }} />
      <span className="small">{(left / 1000).toFixed(1)} s{paused ? ' (tạm dừng)' : ''}</span>
    </div>
  );
}
