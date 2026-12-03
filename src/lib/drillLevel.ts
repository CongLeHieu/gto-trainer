// Drill difficulty levels (T-2): a level layer in front of the B-6 drill's dealing. A level only changes WHICH HANDS are
// dealt and WHICH NODE TYPES are drilled; stage, table, stacks, EV model and PKO stay as the user configures them.
//
//   Tự chọn (null)   the config as is (node checkboxes, "Tay khó" slider), no adaptation
//   Cấp 1 Cơ bản     open shove only; only clear hands (not hard, solver frequency ≤ 2% or ≥ 98%)
//   Cấp 2 Trung bình the config's node types; 80% of deals from the hard (boundary / near-EV-tie) hands
//
// Adaptive promotion / demotion (adaptStep) over the last LEVEL_WINDOW decisions answered at the current level.
// Pure module (no UI imports).
import { DealtHand, dealHand, DrillConfig, DrillGrade, DrillRecord, drillStats, GRADES, hardClasses } from './drill';
import { isNum, isObject } from './num';
import type { StudyReport } from './study';
import { dealWeighted } from './trainer';

export type DrillLevel = 1 | 2;
/** Highest level available now (T-B adds levels 3–4: RNG and timebank). */
export const MAX_LEVEL: DrillLevel = 2;
export const LEVELS: DrillLevel[] = [1, 2];
export const LEVEL_NAMES: Record<DrillLevel, string> = { 1: 'Cơ bản', 2: 'Trung bình' };
/** What the level decides (the note under the config: "Do cấp độ quyết định: …"). */
export const LEVEL_RULES: Record<DrillLevel, string> = {
  1: 'chỉ open shove, chỉ chia tay rõ ràng (solver gần như luôn shove hoặc luôn fold)',
  2: '80% tay sát ngưỡng EV / biên range',
};

/** Cấp 2: share of deals from the hard classes. */
export const LEVEL2_HARD_SHARE = 0.8;
/** Cấp 1: a clear class has a solver frequency at most this far from 0 or 1. */
export const CLEAR_FREQ = 0.02;

// Adaptive thresholds. HEURISTICS, not derived from data: they will be tuned with player data later.
/** Decisions in the window (answered at the current level, no replays, not under Tự chọn). */
export const LEVEL_WINDOW = 30;
/** Demote after at least this many decisions if Best/Correct % < DEMOTE_GOOD or EV accuracy < DEMOTE_ACC. */
export const DEMOTE_MIN_N = 15;
export const DEMOTE_GOOD = 55;
export const DEMOTE_ACC = 60;
/** Promote after at least this many decisions if Best/Correct % ≥ PROMOTE_GOOD and EV accuracy ≥ PROMOTE_ACC. */
export const PROMOTE_MIN_N = 30;
export const PROMOTE_GOOD = 85;
export const PROMOTE_ACC = 90;

/**
 * The config the drill runs with at a level: Tự chọn = the config itself; Cấp 1 = open shove only; Cấp 2 = the hard
 * share LEVEL2_HARD_SHARE (node types from the config).
 */
export function levelConfig(c: DrillConfig, level: DrillLevel | null): DrillConfig {
  if (level === 1) return { ...c, nodes: ['open'] };
  if (level === 2) return { ...c, hardShare: LEVEL2_HARD_SHARE };
  return c;
}

type DealReport = Parameters<typeof hardClasses>[0] & Pick<StudyReport, 'freq'>;

/** Clear classes (Cấp 1): not hard (hardClasses) and the solver (almost) always plays or always folds them. */
export function clearClasses(r: DealReport): number[] {
  const hard = new Set(hardClasses(r));
  const out: number[] = [];
  for (let h = 0; h < r.freq.length; h++) {
    const f = r.freq[h];
    if (!hard.has(h) && (f <= CLEAR_FREQ || f >= 1 - CLEAR_FREQ)) out.push(h);
  }
  return out;
}

/**
 * Hero cards for a level. Cấp 1: a clear class (combo-weighted; uniform random cards if there is none), never
 * flagged hard. Cấp 2: dealHand at LEVEL2_HARD_SHARE. Tự chọn: dealHand at the config's share.
 */
export function dealForLevel(r: DealReport, level: DrillLevel | null, hardShare: number, rand: () => number = Math.random): DealtHand {
  if (level === 1) return { ...dealWeighted(clearClasses(r), 1, rand), hard: false };
  return dealHand(r, level === 2 ? LEVEL2_HARD_SHARE : hardShare, rand);
}

/** One counted decision in the window: grade, EV lost and EV at stake (bb). */
export interface WindowEntry { g: DrillGrade; l: number; s: number }

/** Stored level state (localStorage `gto.drillLevel:<uid|anon>`). */
export interface LevelState {
  v: 1;
  level: DrillLevel | null;
  auto: boolean;
  window: WindowEntry[];
}

/** A user with no stored state starts at Cấp 1 with Tự động on. */
export const defaultLevelState = (): LevelState => ({ v: 1, level: 1, auto: true, window: [] });

export const levelKey = (uid: string | undefined | null): string => `gto.drillLevel:${uid || 'anon'}`;

/** Window aggregates (same definitions as the session panel). */
export const windowStats = (w: readonly WindowEntry[]) =>
  drillStats(w.map((e) => ({ grade: e.g, ev_loss_bb: e.l, stake_bb: e.s, ev_loss_icm: null })));

export type LevelChange = 'up' | 'down' | null;

/**
 * The level state after an answered decision. Counted: answers at the current level (record `spot.level`), not replays,
 * not under Tự chọn. Demotion is checked first, then promotion; a change clears the window (hysteresis: at least
 * DEMOTE_MIN_N / PROMOTE_MIN_N new decisions before the next change). With auto off the window still updates (progress
 * line) but the level never changes.
 */
export function adaptStep(
  state: LevelState, rec: Pick<DrillRecord, 'grade' | 'ev_loss_bb' | 'stake_bb'> & { spot: { level?: unknown; replay?: unknown } },
): { state: LevelState; change: LevelChange } {
  const level = state.level;
  if (level === null || rec.spot.replay === true || rec.spot.level !== level) return { state, change: null };
  const window = [...state.window, { g: rec.grade, l: rec.ev_loss_bb, s: rec.stake_bb }].slice(-LEVEL_WINDOW);
  if (!state.auto) return { state: { ...state, window }, change: null };
  const s = windowStats(window);
  if (s.n >= DEMOTE_MIN_N && (s.goodPct < DEMOTE_GOOD || s.accuracy < DEMOTE_ACC) && level > 1) {
    return { state: { ...state, level: (level - 1) as DrillLevel, window: [] }, change: 'down' };
  }
  if (s.n >= PROMOTE_MIN_N && s.goodPct >= PROMOTE_GOOD && s.accuracy >= PROMOTE_ACC && level < MAX_LEVEL) {
    return { state: { ...state, level: (level + 1) as DrillLevel, window: [] }, change: 'up' };
  }
  return { state: { ...state, window }, change: null };
}

const okEntry = (e: unknown): e is WindowEntry => isObject(e) && GRADES.includes(e.g as DrillGrade)
  && isNum(e.l) && e.l >= 0 && isNum(e.s) && e.s >= 0;

/**
 * The stored level state (untrusted JSON). Malformed JSON, unknown versions, levels above MAX_LEVEL, a bad window entry
 * (unknown grade, non-finite or negative numbers) → the default. The window is trimmed to its last LEVEL_WINDOW entries.
 */
export function parseLevelState(raw: string | null): LevelState {
  if (!raw) return defaultLevelState();
  let x: unknown;
  try { x = JSON.parse(raw); } catch { return defaultLevelState(); }
  if (!isObject(x) || x.v !== 1 || typeof x.auto !== 'boolean' || !Array.isArray(x.window)) return defaultLevelState();
  const level = x.level;
  if (level !== null && !LEVELS.includes(level as DrillLevel)) return defaultLevelState();
  if (!x.window.every(okEntry)) return defaultLevelState();
  return { v: 1, level: level as DrillLevel | null, auto: x.auto, window: (x.window as WindowEntry[]).slice(-LEVEL_WINDOW).map((e) => ({ g: e.g, l: e.l, s: e.s })) };
}
