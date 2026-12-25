// RNG and speed modes of the push/fold drill (T-B: T-5 RNG, T-3 timebank), part of the lazy DrillRun chunk: DrillTab
// prefetches it when the Drill view mounts and every start awaits it, so it is always there when a hand is shown.
// The user's own toggles (ModeToggles.tsx), the hand's modes and the decision clock (decisionClock.tsx); the roll of a hand
// is drawn by DrillRun show, its scoring is lib/drillTimebank.ts scoreModes.
import { decisionClock } from './decisionClock';
import { GRADE_LABELS } from '../lib/drill';
import { modeToggles, ModeToggles } from './ModeToggles';
import { DrillLevel, DrillModes, LEVEL4_TIMEBANK_S, levelModes } from '../lib/drillLevel';
import { RNG_NOTE } from '../lib/drillRng';

/** The user's own RNG / speed toggles (Tự chọn; not part of the drill config: no re-solve, apply from the next hand). */
const modeStore = modeToggles('gto.drillModes');

/** The hand's modes at `level` (null: Tự chọn = the user's toggles). */
export const modesAt = (level: DrillLevel | null): DrillModes => levelModes(level, modeStore.get());

export const clock = decisionClock();
export const { show: clockShow, pause: clockPause, stop: clockStop } = clock;

/** RNG / speed toggles with the note that says honestly how little RNG changes in push/fold. */
export function ModesRow({ level }: { level: DrillLevel | null }) {
  return (
    <ModeToggles
      store={modeStore} level={level} modes={levelModes(level, modeStore.use())}
      note={`${RNG_NOTE} Hết giờ tính như hành động tệ hơn (theo EV), ít nhất ${GRADE_LABELS.inaccuracy}. Cấp 4 dùng timebank ${LEVEL4_TIMEBANK_S} giây.`}
    />
  );
}
