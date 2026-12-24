// Difficulty levels, RNG mode and timeout of the preflop drill 15–60bb (B-45b, docs/TRAINER.md §6.1). The adaptive state
// (window, promotion / demotion) is the push/fold drill's (drillLevel.ts adaptStep); this module says what each level
// deals here and scores the practice modes with more than two actions.
//
//   Tự chọn (null)   the config as is
//   Cấp 1 Cơ bản     open (RFI) and BB vs an open raise at 25–40bb; clear hands only, the answer drawn first so that every
//                    action comes up. Only the BB defends: the model lets no other seat flat an open, so "3-bet or fold" of
//                    those seats is a model artefact, not a basic lesson.
//   Cấp 2 Trung bình + facing an open shove / a 3-bet shove, every stack; 60% close hands
//   Cấp 3 Nâng cao   + facing a 3-bet / a 4-bet shove; 80% close hands, RNG mode
//   Cấp 4 Chuyên gia every node kind; 90% close hands, RNG, a 15 s timebank (longer than push/fold's 10 s: up to four
//                    actions and a betting line to read)
//
// Tables, antes, open size and the EV model (chipEV / ICM) stay the user's at every level. Pure module (no UI imports).
import { DrillGrade, GRADE_LIMITS, isGood, pick } from './drill';
import type { RngInfo } from './drillRng';
import { drawRoll, MIXED_MIN, RNG_MIXED_SHARE } from './drillRng';
import { DrillLevel, DrillModes, LevelChange, LEVEL_NAME } from './drillLevel';
import { atLeast } from './drillTimebank';
import { dealable, dealClass, dealPreflop, PfdConfig, PfdScore, PFD_KINDS, PFD_STACKS, scorePreflop } from './drillPreflop';
import { HAND_CLASSES } from './hands';
import type { PfAction } from './preflop';
import type { PreflopNodeKind, PreflopReport } from './preflopStudy';
import type { Dealt } from './trainer';

export { drawRoll };

/** Cấp 4's timebank (seconds). */
export const PFD_LEVEL4_TIMEBANK_S = 15;
/** Cấp 3 → 4: the median decision time to reach, 60% of Cấp 4's timebank (as the push/fold drill). */
export const PFD_PROMOTE_MEDIAN_MS = PFD_LEVEL4_TIMEBANK_S * 600;

interface PfdLevelPolicy {
  kinds: readonly PreflopNodeKind[];
  stacks: readonly number[];
  /** 'clear': Cấp 1 dealing (dealClearPf); else the share of close-decision deals. */
  deal: 'clear' | number;
  /** Facing an open raise: the BB only. */
  bbDefends?: true;
  modes: DrillModes;
  /** What the level drills, in words. */
  text: string;
}

export const PFD_LEVELS: Record<DrillLevel, PfdLevelPolicy> = {
  1: {
    kinds: ['rfi', 'vsRaise'], stacks: [25, 30, 40], deal: 'clear', bbDefends: true, modes: { rng: false, timebank: null },
    text: 'open và BB gặp open ở 25–40bb, tay rõ ràng',
  },
  2: {
    kinds: ['rfi', 'vsRaise', 'vsJam', 'vs3betJam'], stacks: PFD_STACKS, deal: 0.6, modes: { rng: false, timebank: null },
    text: 'thêm gặp open shove và 3-bet shove, mọi mức stack, 60% tay khó',
  },
  3: {
    kinds: ['rfi', 'vsRaise', 'vsJam', 'vs3bet', 'vs3betJam', 'vs4betJam'], stacks: PFD_STACKS, deal: 0.8, modes: { rng: true, timebank: null },
    text: 'thêm gặp 3-bet và 4-bet shove, 80% tay khó, RNG',
  },
  4: {
    kinds: PFD_KINDS.map(([k]) => k), stacks: PFD_STACKS, deal: 0.9, modes: { rng: true, timebank: PFD_LEVEL4_TIMEBANK_S },
    text: `mọi tình huống (cả 4-bet, 5-bet shove), 90% tay khó, RNG, timebank ${PFD_LEVEL4_TIMEBANK_S} giây`,
  },
};

/** "Lên Cấp 2 — Trung bình: thêm gặp open shove…" */
export const pfdLevelBanner = (c: NonNullable<LevelChange>): string => `${c.dir === 'up' ? 'Lên' : 'Xuống'} ${LEVEL_NAME[c.to]}: ${PFD_LEVELS[c.to].text}.`;

/** The config a hand is drawn with: the level's kinds, stacks and hard share, the user's EV model; Tự chọn: the config. */
export function pfdLevelConfig(c: PfdConfig, level: DrillLevel | null): PfdConfig {
  if (level === null) return c;
  const p = PFD_LEVELS[level];
  return {
    kinds: p.kinds.slice(), stacks: p.stacks.slice(), model: c.model, hardShare: p.deal === 'clear' ? 0 : p.deal,
    ...(p.bbDefends ? { bbDefends: true as const } : {}),
  };
}

type Report = Pick<PreflopReport, 'reach' | 'freq' | 'evVsFold' | 'best'>;

// ---------------------------------------------------------------------------------------------
// Cấp 1: clear hands
// ---------------------------------------------------------------------------------------------

/** A clear hand: the solver (almost) always plays its best action, and any other loses at least CLEAR_GAP_BB. */
export const PFD_CLEAR_FREQ = 0.98;
export const PFD_CLEAR_GAP_BB: number = GRADE_LIMITS.inaccuracy;
/** Clear classes an action needs to be dealt at Cấp 1 (variety: not the same hand again and again). */
export const PFD_CLEAR_MIN = 4;

/** The clear classes of each action (report order), empty for an action with fewer than PFD_CLEAR_MIN. */
export function clearByAction(r: Report): number[][] {
  const out: number[][] = r.freq.map(() => []);
  for (let h = 0; h < HAND_CLASSES.length; h++) {
    const b = r.best[h];
    if (!dealable(r, h) || r.freq[b][h] < PFD_CLEAR_FREQ) continue;
    if (r.evVsFold.every((e, i) => i === b || r.evVsFold[b][h] - e[h] >= PFD_CLEAR_GAP_BB)) out[b].push(h);
  }
  return out.map((x) => (x.length >= PFD_CLEAR_MIN ? x : []));
}

/** The node can be drilled at Cấp 1: clear hands of at least two actions. */
export const clearDealable = (r: Report): boolean => clearByAction(r).filter((x) => x.length).length >= 2;

/** Cấp 1 dealing: the answer uniform among the actions with clear hands, then one of its classes by natural weight. */
export function dealClearPf(r: Report, rand: () => number = Math.random): Dealt {
  const sides = clearByAction(r).filter((x) => x.length);
  if (!sides.length) return dealPreflop(r, 0, rand);
  return dealClass(r, pick(sides, rand), false, rand);
}

// ---------------------------------------------------------------------------------------------
// RNG mode
// ---------------------------------------------------------------------------------------------

/** The order the roll goes through: the most aggressive action first (low rolls). */
const RNG_ORDER: readonly PfAction[] = ['allin', 'raise', 'call', 'fold'];

/** The rolls lo..hi (0–99, inclusive) of one action (its index in the report's actions). */
export interface RngBand { action: number; lo: number; hi: number }

/**
 * The roll ranges of class h: the actions the solver plays at least MIXED_MIN of the time, most aggressive first, their
 * frequencies scaled to 100 (rarer actions are solver noise and get no roll).
 */
export function rngBands(r: Pick<PreflopReport, 'actions' | 'freq'>, h: number): RngBand[] {
  const played = RNG_ORDER.map((a) => r.actions.indexOf(a)).filter((i) => i >= 0 && r.freq[i][h] >= MIXED_MIN);
  const total = played.reduce((s, i) => s + r.freq[i][h], 0);
  const out: RngBand[] = [];
  let cum = 0, lo = 0;
  for (const i of played) {
    cum += r.freq[i][h];
    const hi = Math.round((100 * cum) / total) - 1;
    out.push({ action: i, lo, hi });
    lo = hi + 1;
  }
  return out;
}

/**
 * Class h is mixed: at least two actions played ≥ MIXED_MIN, all of them within the Inaccuracy limit of the best (a
 * frequency with a real EV gap is a solver frequency that has not converged, not a mix).
 */
export function isMixedPf(r: Pick<PreflopReport, 'actions' | 'freq' | 'evVsFold' | 'best'>, h: number): boolean {
  const bands = rngBands(r, h);
  const top = r.evVsFold[r.best[h]][h];
  return bands.length > 1 && bands.every((b) => top - r.evVsFold[b.action][h] < GRADE_LIMITS.inaccuracy);
}

/** The dealable mixed classes of the node. */
export const mixedClassesPf = (r: Report & Pick<PreflopReport, 'actions'>): number[] =>
  HAND_CLASSES.map((_, h) => h).filter((h) => dealable(r, h) && isMixedPf(r, h));

/** The action (index) the roll indicates for class h. */
export const rngActionPf = (r: Pick<PreflopReport, 'actions' | 'freq'>, h: number, roll: number): number => {
  const bands = rngBands(r, h);
  return (bands.find((b) => roll <= b.hi) ?? bands[bands.length - 1]).action;
};

/** RNG tag of an answer: `roll` and whether the hand is mixed / the answer followed the roll (pure: the best action). */
export type PfdRng = Pick<RngInfo, 'roll' | 'mixed' | 'followed'>;

/** Stated before the answer on every hand, so it must not tell whether this one is mixed. */
export const PFD_RNG_RULE = 'nếu tay hỗn hợp: số thấp chọn hành động mạnh nhất trước (all-in, raise, call, rồi fold) theo tần suất solver; tay thuần: bỏ qua RNG';
export const PFD_RNG_NOTE = 'RNG luyện kỷ luật tần suất: ở tay hỗn hợp các hành động gần bằng EV nhau (chênh < 0.3bb) và tần suất solver chỉ xấp xỉ, '
  + 'nên mọi tay vẫn chấm theo EV; Đúng / Sai tần suất chỉ để tham khảo.';

/** "Đúng tần suất: RNG 37 → 3-bet 6bb" / "Sai tần suất: RNG 37 → nên call" / the pure line. */
export function pfdRngLine(r: Pick<PreflopReport, 'actions' | 'freq'>, h: number, x: PfdRng, labels: readonly string[], timeout = false): string {
  if (!x.mixed) return 'Tay thuần (RNG không áp dụng)';
  const act = labels[rngActionPf(r, h, x.roll)];
  if (timeout) return `RNG ${x.roll} → lẽ ra ${act}`;
  return x.followed ? `Đúng tần suất: RNG ${x.roll} → ${act}` : `Sai tần suất: RNG ${x.roll} → nên ${act}`;
}

// ---------------------------------------------------------------------------------------------
// Dealing and scoring in the modes
// ---------------------------------------------------------------------------------------------

/** Hero cards at a level and its modes: RNG mode deals RNG_MIXED_SHARE of the hands from the node's mixed classes. */
export function dealPfd(r: Report & Pick<PreflopReport, 'actions'>, level: DrillLevel | null, hardShare: number, rng: boolean, hard: readonly number[], rand: () => number = Math.random): Dealt {
  if (level === 1) return dealClearPf(r, rand);
  if (rng) {
    const mixed = mixedClassesPf(r);
    if (mixed.length && rand() < RNG_MIXED_SHARE) return dealClass(r, mixed, true, rand);
  }
  return dealPreflop(r, hardShare, rand, hard);
}

/**
 * Score of an answer (`chosen`: the action's index) with the RNG tag when the hand has a roll. 'timeout': the hand is
 * folded, as at a real table; its EV loss counts and the grade is at least Inaccuracy (never Best / Correct).
 */
export function scorePfd(
  r: Pick<PreflopReport, 'actions' | 'evVsFold' | 'freq' | 'best'>, cls: number, chosen: number | 'timeout', roll?: number,
): { score: PfdScore; rng?: PfdRng } {
  const timeout = chosen === 'timeout';
  const s = scorePreflop(r, cls, timeout ? r.actions.indexOf('fold') : chosen);
  const score: PfdScore = timeout ? { ...s, grade: atLeast(s.grade as DrillGrade, 'inaccuracy') } : s;
  if (roll === undefined) return { score };
  const mixed = isMixedPf(r, cls);
  return { score, rng: { roll, mixed, followed: !timeout && score.chosen === (mixed ? rngActionPf(r, cls, roll) : score.best) } };
}

/** The answer counts as good for a replay's result line. */
export const goodPfd = (s: PfdScore): boolean => isGood(s.grade);
