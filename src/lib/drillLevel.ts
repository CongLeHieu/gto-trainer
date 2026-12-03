// Drill difficulty levels (T-2): a level layer in front of the B-6 drill's dealing. A level only changes WHICH HANDS are
// dealt and WHICH NODE TYPES are drilled; stage, table, stacks, EV model and PKO stay as the user configures them.
//
//   Tự chọn (null)   the config as is (node checkboxes, "Tay khó" slider), no adaptation
//   Cấp 1 Cơ bản     open shove only; only clear hands (not hard, solver frequency ≤ 2% or ≥ 98%, ≥ 1bb from the
//                    line), shove-side and fold-side hands 50/50 (QA T-A P-2 / P-3)
//   Cấp 2 Trung bình the config's node types; 80% of deals from the hard (boundary / near-EV-tie) hands
//   Cấp 3 Nâng cao   Cấp 2 + RNG mode (drillRng.ts: 25% of deals from the mixed classes) and 90% hard deals
//   Cấp 4 Chuyên gia Cấp 3 + an 8 s timebank (drillTimebank.ts)
// Under Tự chọn, RNG and the timebank are the user's own toggles (levelModes).
//
// Adaptive promotion / demotion (adaptStep) over the last LEVEL_WINDOW decisions answered at the current level. Cấp 1
// gates on Best/Correct % and EV accuracy over every decision; Cấp 2+ on Best/Correct % over the HARD-dealt decisions
// only (QA T-A P-1: the EV-weighted accuracy is driven by the few random big-stake deals and barely measures the hard
// hands the level is about). The same gate and thresholds hold at Cấp 3 and 4: there a mixed hand answered against the
// roll is ≥ Inaccuracy (not good), and a timeout counts as a hard decision whatever was dealt (it is never good; the
// speed is what Cấp 4 tests). Pure module (no UI imports).
import {
  DealtHand, dealHand, DrillConfig, drillConfigErrors, DrillGrade, DrillNodeType, DrillRecord, drillStats, GRADES, hardClasses, heroDiffBb,
} from './drill';
import { isNum, isObject } from './num';
import type { StudyReport } from './study';
import type { TournamentSettings } from './tournament';
import { dealWeighted } from './trainer';

export type DrillLevel = 1 | 2 | 3 | 4;
/** The levels, ascending. */
export const LEVELS: readonly DrillLevel[] = [1, 2, 3, 4];
/** Highest level. */
export const MAX_LEVEL: DrillLevel = LEVELS[LEVELS.length - 1];
/** Name of a level ("Cấp 1 — Cơ bản"). */
export const LEVEL_NAME: Record<DrillLevel, string> = { 1: 'Cấp 1 — Cơ bản', 2: 'Cấp 2 — Trung bình', 3: 'Cấp 3 — Nâng cao', 4: 'Cấp 4 — Chuyên gia' };

/** Cấp 4's timebank (seconds). */
export const LEVEL4_TIMEBANK_S = 8;

/** Practice modes of a hand: RNG (T-5) and the timebank in seconds (T-3; null = none). */
export interface DrillModes { rng: boolean; timebank: number | null }
/** The user's own mode toggles (used under Tự chọn): RNG, "Chế độ tốc độ" and its timebank (s). */
export interface CustomModes { rng: boolean; speed: boolean; secs: number }

/** Modes at a level: Cấp 1–2 none, Cấp 3 RNG, Cấp 4 RNG + LEVEL4_TIMEBANK_S; Tự chọn: the user's toggles. */
export function levelModes(level: DrillLevel | null, custom: CustomModes): DrillModes {
  if (level === null) return { rng: custom.rng, timebank: custom.speed ? custom.secs : null };
  return { rng: level >= 3, timebank: level === 4 ? LEVEL4_TIMEBANK_S : null };
}

/**
 * What a level decides, for the config's node types (QA T-A P-6: Cấp 2 keeps the node checkboxes, so it only promises
 * call spots when "Call vs shove" is on).
 */
export function levelDesc(level: DrillLevel, nodes: readonly DrillNodeType[]): string {
  if (level === 1) return 'chỉ open shove, tay rõ ràng';
  const open = nodes.includes('open'), call = nodes.includes('call');
  const base = `tay sát ngưỡng, ${open && call ? 'cả call' : call ? 'chỉ call vs shove' : open ? 'chỉ open shove' : 'theo loại tình huống đã chọn'}`;
  if (level === 2) return base;
  return `${base}, RNG${level === 4 ? `, timebank ${LEVEL4_TIMEBANK_S} s` : ''}`;
}

/** Option label of the "Độ khó" select: the name, and in brackets what the level decides. */
export const levelLabel = (level: DrillLevel, nodes: readonly DrillNodeType[]): string => `${LEVEL_NAME[level]} (${levelDesc(level, nodes)})`;

/** Level change after an answer: direction and the new level (QA T-A R-7: the copy comes from the target level). */
export type LevelChange = { dir: 'up' | 'down'; to: DrillLevel } | null;

/** Banner of a level change (`nodes`: the running config's node types, for Cấp 2's call promise). */
export function levelBanner(change: NonNullable<LevelChange>, nodes: readonly DrillNodeType[]): string {
  const name = LEVEL_NAME[change.to];
  if (change.dir === 'down') {
    return `Xuống ${name}${change.to === 1 ? ': luyện lại các tay rõ ràng trước đã' : change.to === 2 ? ': tắt RNG' : change.to === 3 ? ': tắt timebank' : ''}.`;
  }
  if (change.to === 2) return `Lên ${name}: tay sát ngưỡng hơn${nodes.includes('call') ? ' và có cả call vs shove' : ''}.`;
  if (change.to === 3) return `Lên ${name}: chế độ RNG — tay hỗn hợp chơi theo tần suất.`;
  if (change.to === 4) return `Lên ${name}: thêm timebank ${LEVEL4_TIMEBANK_S} giây mỗi tay.`;
  return `Lên ${name}.`;
}

/** Cấp 2: share of deals from the hard classes. */
export const LEVEL2_HARD_SHARE = 0.8;
/** Cấp 3–4: share of deals from the hard classes (before RNG mode's mixed deals). */
export const LEVEL3_HARD_SHARE = 0.9;
/** Hard share of a level ≥ 2. */
const levelHardShare = (level: DrillLevel): number => (level >= 3 ? LEVEL3_HARD_SHARE : LEVEL2_HARD_SHARE);
/** Cấp 1: a clear class has a solver frequency at most this far from 0 or 1. */
export const CLEAR_FREQ = 0.02;

/** Cấp 1: a clear class is at least this far from the EV-neutral line (bb of the hero's stack; QA T-A P-3). */
export const CLEAR_BB = 1;

// Adaptive thresholds. HEURISTICS, not derived from data: they will be tuned with player data later.
/** Decisions in the window (answered at the current level, no replays, not under Tự chọn). */
export const LEVEL_WINDOW = 30;
/** Cấp 1 → 2: at least this many decisions with Best/Correct % ≥ PROMOTE_GOOD and EV accuracy ≥ PROMOTE_ACC. */
export const PROMOTE_MIN_N = 30;
export const PROMOTE_GOOD = 85;
export const PROMOTE_ACC = 90;
/**
 * Cấp 2+: gated on the hard-dealt decisions of the window only (QA T-A P-1). Demote after at least DEMOTE_MIN_N hard
 * decisions (20, not 15: QA T-A P-8, a solid 70% player was demoted at n = 15 with probability 13%) with Best/Correct
 * < DEMOTE_GOOD %; promote (2 → 3, 3 → 4) after at least PROMOTE_HARD_MIN_N with Best/Correct ≥ PROMOTE_HARD_GOOD %.
 * Timeouts count as hard decisions (WindowEntry `t`).
 */
export const DEMOTE_MIN_N = 20;
export const DEMOTE_GOOD = 50;
export const PROMOTE_HARD_MIN_N = 20;
export const PROMOTE_HARD_GOOD = 75;

/**
 * The config the drill runs with at a level: Tự chọn = the config itself; Cấp 1 = open shove only; Cấp 2+ = the hard
 * share of the level (node types from the config).
 */
export function levelConfig(c: DrillConfig, level: DrillLevel | null): DrillConfig {
  if (level === 1) return { ...c, nodes: ['open'] };
  if (level !== null) return { ...c, hardShare: levelHardShare(level) };
  return c;
}

type DealReport = Parameters<typeof hardClasses>[0] & Pick<StudyReport, 'freq'>;

/**
 * Clear classes (Cấp 1): not hard (hardClasses), the solver (almost) always plays or always folds them, and at least
 * CLEAR_BB from the EV-neutral line (QA T-A P-3: 0.5bb still dealt chart-knowledge hands like J5o / T7o).
 */
export function clearClasses(r: DealReport): number[] {
  const hard = new Set(hardClasses(r));
  const out: number[] = [];
  for (let h = 0; h < r.freq.length; h++) {
    const f = r.freq[h];
    if (!hard.has(h) && (f <= CLEAR_FREQ || f >= 1 - CLEAR_FREQ) && Math.abs(heroDiffBb(r, h)) >= CLEAR_BB) out.push(h);
  }
  return out;
}

/** `classes` split by answer: [play side, fold side] (`play(h)`: the right answer of h is to play). */
function sides(classes: readonly number[], play: (h: number) => boolean): [number[], number[]] {
  const yes: number[] = [], no: number[] = [];
  for (const h of classes) (play(h) ? yes : no).push(h);
  return [yes, no];
}

/**
 * Cấp 1 dealing: the answer first (play / fold 50/50; the other side when one has no class), then a class of that side
 * (combo-weighted), so every node tests both sides of the line (QA T-A P-2: at SB 7bb 98.5% of the clear combos were
 * shoves). Classes: the clear ones; none → every non-hard class (split by the sign of the EV difference); every class
 * hard (practically never: prepare() also skips such spots at Cấp 1) → uniform random cards, flagged hard as they are.
 */
function dealClear(r: DealReport, rand: () => number): DealtHand {
  const clear = clearClasses(r);
  let split: [number[], number[]];
  if (clear.length) split = sides(clear, (h) => r.freq[h] >= 0.5);
  else {
    const hard = new Set(hardClasses(r));
    const easy = Array.from({ length: r.freq.length }, (_, h) => h).filter((h) => !hard.has(h));
    if (!easy.length) {
      const d = dealWeighted([], 0, rand);
      return { ...d, hard: hard.has(d.cls) };
    }
    split = sides(easy, (h) => heroDiffBb(r, h) > 0);
  }
  const [yes, no] = split;
  const side = !no.length || (yes.length && rand() < 0.5) ? yes : no;
  return { ...dealWeighted(side, 1, rand), hard: false };
}

/** The spot has a hand Cấp 1 can deal (a non-hard class): checked when a spot is solved at Cấp 1. */
export const level1Dealable = (r: DealReport): boolean => hardClasses(r).length < r.freq.length;

/**
 * Hero cards for a level. Cấp 1: dealClear (clear hands, both answers 50/50, never hard). Cấp 2+: dealHand at the
 * level's hard share. Tự chọn: dealHand at the config's share. RNG mode (Cấp 3–4 or the Tự chọn toggle) wraps this in
 * drillRng.ts dealRng (RNG_MIXED_SHARE of the deals from the mixed classes), so this module does not load drillRng.
 */
export function dealForLevel(r: DealReport, level: DrillLevel | null, hardShare: number, rand: () => number = Math.random): DealtHand {
  if (level === 1) return dealClear(r, rand);
  return dealHand(r, level === null ? hardShare : levelHardShare(level), rand);
}

/**
 * Config errors at a level (QA T-A R-1): the errors of the config the level runs with, plus the raw draft's node types
 * (Cấp 1 overrides them with open shove, but a later promotion or level change uses them again).
 */
export function levelConfigErrors(draft: DrillConfig, level: DrillLevel | null, settings?: TournamentSettings): string[] {
  const err = drillConfigErrors(levelConfig(draft, level), settings);
  for (const e of drillConfigErrors(draft)) if (!err.includes(e)) err.push(e);
  return err;
}

/**
 * One counted decision in the window: grade, EV lost and EV at stake (bb); `h`: dealt from the hard classes (QA T-A
 * P-1; absent in states stored before it = not hard); `t`: a timeout (T-3; counted as a hard decision by the gate).
 */
export interface WindowEntry { g: DrillGrade; l: number; s: number; h?: boolean; t?: boolean }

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

/**
 * Window aggregates (same definitions as the session panel); `hardN` / `hardGood` count the entries with `h` or `t` (a
 * timeout is a hard decision for the gate), `timeouts` the ones with `t`.
 */
export const windowStats = (w: readonly WindowEntry[]) =>
  drillStats(w.map((e) => ({ grade: e.g, ev_loss_bb: e.l, stake_bb: e.s, ev_loss_icm: null, spot: { hard: e.h === true || e.t === true, timeout: e.t === true } })));

/**
 * The level the window calls for, before the MAX_LEVEL / Cấp 1 bounds: 'down', 'up' or null. Cấp 1: promote on every
 * decision (n, Best/Correct %, EV accuracy; it never demotes). Cấp 2+: hard-dealt decisions and timeouts only,
 * Best/Correct % (same thresholds at Cấp 2, 3 and 4; heuristics, see above).
 */
export function levelGate(level: DrillLevel, window: readonly WindowEntry[]): 'up' | 'down' | null {
  const s = windowStats(window);
  if (level === 1) return s.n >= PROMOTE_MIN_N && s.goodPct >= PROMOTE_GOOD && s.accuracy >= PROMOTE_ACC ? 'up' : null;
  if (s.hardN >= DEMOTE_MIN_N && s.hardGoodPct < DEMOTE_GOOD) return 'down';
  if (s.hardN >= PROMOTE_HARD_MIN_N && s.hardGoodPct >= PROMOTE_HARD_GOOD) return 'up';
  return null;
}

/**
 * The level state after an answered decision. Counted: answers at the current level (record `spot.level`), not replays,
 * not under Tự chọn. levelGate decides (demotion first); a change clears the window (hysteresis: a fresh window before
 * the next change). With auto off the window still updates (progress line) but the level never changes.
 */
export function adaptStep(
  state: LevelState,
  rec: Pick<DrillRecord, 'grade' | 'ev_loss_bb' | 'stake_bb'> & { spot: { level?: unknown; replay?: unknown; hard?: unknown; timeout?: unknown } },
): { state: LevelState; change: LevelChange } {
  const level = state.level;
  if (level === null || rec.spot.replay === true || rec.spot.level !== level) return { state, change: null };
  const entry: WindowEntry = { g: rec.grade, l: rec.ev_loss_bb, s: rec.stake_bb, h: rec.spot.hard === true, ...(rec.spot.timeout === true ? { t: true } : {}) };
  const window = [...state.window, entry].slice(-LEVEL_WINDOW);
  if (!state.auto) return { state: { ...state, window }, change: null };
  const gate = levelGate(level, window);
  const to = gate === 'down' ? level - 1 : gate === 'up' ? level + 1 : level;
  if (to !== level && to >= 1 && to <= MAX_LEVEL) {
    return { state: { ...state, level: to as DrillLevel, window: [] }, change: { dir: gate!, to: to as DrillLevel } };
  }
  return { state: { ...state, window }, change: null };
}

const okEntry = (e: unknown): e is WindowEntry => isObject(e) && GRADES.includes(e.g as DrillGrade)
  && isNum(e.l) && e.l >= 0 && isNum(e.s) && e.s >= 0 && (e.h === undefined || typeof e.h === 'boolean') && (e.t === undefined || typeof e.t === 'boolean');

/**
 * The stored level state (untrusted JSON). Malformed JSON, unknown versions, levels above MAX_LEVEL, a bad window entry
 * (unknown grade, non-finite or negative numbers, a non-boolean `h` / `t`) → the default. Entries without `h` (stored
 * before QA T-A P-1) are kept as not hard. The window is trimmed to its last LEVEL_WINDOW entries.
 */
export function parseLevelState(raw: string | null): LevelState {
  if (!raw) return defaultLevelState();
  let x: unknown;
  try { x = JSON.parse(raw); } catch { return defaultLevelState(); }
  if (!isObject(x) || x.v !== 1 || typeof x.auto !== 'boolean' || !Array.isArray(x.window)) return defaultLevelState();
  const level = x.level;
  if (level !== null && !LEVELS.includes(level as DrillLevel)) return defaultLevelState();
  if (!x.window.every(okEntry)) return defaultLevelState();
  return { v: 1, level: level as DrillLevel | null, auto: x.auto, window: (x.window as WindowEntry[]).slice(-LEVEL_WINDOW).map((e) => ({ g: e.g, l: e.l, s: e.s, ...(e.h === undefined ? {} : { h: e.h }), ...(e.t === undefined ? {} : { t: e.t }) })) };
}
