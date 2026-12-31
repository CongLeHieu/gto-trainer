// Difficulty level controls shared by the push/fold drill (T-2) and the preflop drill (B-45b): the "Độ khó" select with
// the Tự động checkbox, and the adaptive progress line of the session panel.
import { useMemo } from 'react';
import { GOOD_LABEL } from '../lib/drill';
import { fmtSecs } from './display';
import { fmtFloor } from '../lib/format';
import {
  DEMOTE_GOOD, DEMOTE_MIN_N, DEMOTE_TIMEOUT_MIN_N, DEMOTE_TIMEOUT_PCT, DrillLevel, LEVELS, levelLabel, LevelState, LEVEL_WINDOW, MAX_LEVEL, PROMOTE_ACC,
  PROMOTE_FOLLOW, PROMOTE_GOOD, PROMOTE_HARD_GOOD, PROMOTE_HARD_MIN_N, PROMOTE_MEDIAN_MS, PROMOTE_MIN_N, PROMOTE_MIXED_MIN_N, windowStats,
} from '../lib/drillLevel';

/**
 * Not part of the drill config (no re-solve, no "Áp dụng" state). `desc`: what a level drills (option tooltip);
 * `locked`: both controls are disabled, for this reason.
 */
export function LevelPicker({ state, set, desc, locked }: { state: LevelState; set: (s: LevelState) => void; desc: (l: DrillLevel) => string; locked?: string }) {
  const { level, auto } = state;
  return (
    <>
      <label className="dr-level-pick" title={locked}>Độ khó{' '}
        <select
          aria-label="Độ khó" value={level ?? 'custom'} disabled={!!locked}
          // A manual change clears the window (the progress counts answers at the new level).
          onChange={(e) => set({ ...state, level: e.target.value === 'custom' ? null : (+e.target.value as DrillLevel), window: [] })}
        >
          {LEVELS.map((l) => <option key={l} value={l} title={desc(l)}>{levelLabel(l)}</option>)}
          <option value="custom">Tự chọn (theo cấu hình)</option>
        </select>
      </label>
      <label title={locked}>
        <input type="checkbox" checked={auto} disabled={!!locked || level === null} onChange={(e) => set({ ...state, auto: e.target.checked })} /> Tự động lên/xuống cấp
      </label>
    </>
  );
}

/**
 * Adaptive level progress (session panel): window size and stats, and the promotion / demotion rule (Cấp 1: every
 * decision; Cấp 2+: Best/Correct on the hard-dealt decisions, QA T-A P-1, and timeouts; Cấp 3 → 4 also "Đúng tần suất"
 * and the median decision time, Cấp 4 → 3 also the timeout share, QA T-B P-4 / P-5). The thresholds are heuristics.
 */
export function LevelProgress({ state, medianMs = PROMOTE_MEDIAN_MS }: { state: LevelState; medianMs?: number }) {
  const l = state.level!;
  const w = useMemo(() => windowStats(state.window), [state.window]);
  // Sentences, each "part · part · …", ended by a period: the window stats, then the promotion and demotion rules.
  const stats = [`Cấp ${l} · ${w.n}/${LEVEL_WINDOW} quyết định`];
  const rules: string[] = [];
  if (l === 1) {
    stats.push(`${GOOD_LABEL} ${w.n ? `${fmtFloor(w.goodPct)}%` : '—'}`, `Accuracy ${w.n ? `${fmtFloor(w.accuracy)}/100` : '—'}`);
    rules.push(`Lên cấp khi ≥ ${PROMOTE_GOOD}% và Accuracy ≥ ${PROMOTE_ACC}/100 sau ${PROMOTE_MIN_N} quyết định`);
  } else {
    stats.push(`tay khó${l === 4 ? ' / hết giờ' : ''} ${w.hardN}: ${GOOD_LABEL} ${w.hardN ? `${fmtFloor(w.hardGoodPct)}%` : '—'}`);
    const up = [`≥ ${PROMOTE_HARD_GOOD}% sau ${PROMOTE_HARD_MIN_N} tay khó`];
    const down = [`${GOOD_LABEL} trên tay khó < ${DEMOTE_GOOD}% sau ${DEMOTE_MIN_N} tay khó`];
    if (l === 3) {
      stats.push(`Đúng tần suất ${w.mixedFollowed}/${w.mixedN} tay hỗn hợp`, `thời gian trung vị ${w.msN ? fmtSecs(w.medianMs) : '—'}`);
      up.push(`Đúng tần suất ≥ ${PROMOTE_FOLLOW}% trên ≥ ${PROMOTE_MIXED_MIN_N} tay hỗn hợp và thời gian trung vị ≤ ${fmtSecs(medianMs)}`);
    }
    if (l === 4) {
      stats.push(`hết giờ ${w.timeouts}/${w.n}`);
      down.push(`hết giờ ≥ ${DEMOTE_TIMEOUT_PCT}% sau ${DEMOTE_TIMEOUT_MIN_N} quyết định`);
    }
    if (l < MAX_LEVEL) rules.push(`Lên cấp nếu ${up.join(', ')}`);
    rules.push(`Xuống cấp nếu ${down.join(' hoặc ')}`);
  }
  const text = [stats.join(' · '), ...rules].map((x) => `${x}.`).join(' ');
  return (
    <>
      <p className="small dr-level">
        {text} (Ngưỡng tạm tính, sẽ chỉnh theo dữ liệu.)
        {!state.auto && ' (Tự động đang tắt: cấp không đổi.)'}
      </p>
      {l === MAX_LEVEL && <p className="muted small">Cấp {l} là cấp cao nhất.</p>}
    </>
  );
}
