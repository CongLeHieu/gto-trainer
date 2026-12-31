// Difficulty levels, RNG mode and timeout of the preflop drill 15–60bb (B-45b, docs/TRAINER.md §6.1). The adaptive state
// (window, promotion / demotion) is the push/fold drill's (drillLevel.ts adaptStep); this module says what each level
// deals here and scores the practice modes with more than two actions.
//
//   Tự chọn (null)   the config as is
//   Cấp 1 Cơ bản     open (RFI) and facing an open raise at 25–40bb; clear hands only, the answer drawn first so that every
//                    side comes up. No pot opened by the SB (limp, raise and shove are close: not a basic lesson).
//   Cấp 2 Trung bình + facing an open shove / a 3-bet shove, the BB vs an open and a call or an SB limp, every stack; 60% close hands
//   Cấp 3 Nâng cao   + facing a 3-bet, a squeeze / a 4-bet shove, the limper vs a raise / shove; 80% close hands, RNG mode
//   Cấp 4 Chuyên gia every node kind; 90% close hands, RNG, a 15 s timebank (longer than push/fold's 10 s: up to four
//                    actions and a betting line to read)
//
// Tables, antes, open size and the EV model (chipEV / ICM) stay the user's at every level. Pure module (no UI imports).
import { GRADE_LIMITS, gradeOf, isGood, pick } from './drill';
import type { RngInfo } from './drillRng';
import { drawRoll, MIXED_MIN, PURE_LINE, RNG_MIXED_SHARE } from './drillRng';
import { DrillLevel, DrillModes, LevelChange, LEVEL_NAME } from './drillLevel';
import { atLeast } from './drillTimebank';
import { dealable, dealClass, dealPreflop, PfdConfig, PfdScore, PFD_KINDS, PFD_STACKS, pfLosses, scorePreflop } from './drillPreflop';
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
  /** Only the nodes that do not depend on the model's limits (drillPreflop.ts basicNode). */
  basic?: true;
  modes: DrillModes;
  /** What the level drills, in words. */
  text: string;
}

export const PFD_LEVELS: Record<DrillLevel, PfdLevelPolicy> = {
  1: {
    kinds: ['rfi', 'vsRaise'], stacks: [25, 30, 40], deal: 'clear', basic: true, modes: { rng: false, timebank: null },
    text: 'open và gặp open ở 25–40bb, tay rõ ràng',
  },
  2: {
    kinds: ['rfi', 'vsRaise', 'vsJam', 'vs3betJam', 'vsCall', 'vsLimp'], stacks: PFD_STACKS, deal: 0.6, modes: { rng: false, timebank: null },
    text: 'mọi mức stack, thêm gặp 3-bet shove và open shove (chủ yếu ở 15bb), BB gặp open và call hoặc SB limp, 60% tay khó',
  },
  3: {
    kinds: ['rfi', 'vsRaise', 'vsJam', 'vs3bet', 'vs3betJam', 'vs4betJam', 'vsCall', 'coldJam', 'vsSqueeze', 'callVsSqueeze', 'vsSqueezeJam', 'callVsSqueezeJam', 'vsLimp', 'vsIso', 'vsLimpJam'], stacks: PFD_STACKS, deal: 0.8, modes: { rng: true, timebank: null },
    text: 'thêm gặp 3-bet, squeeze, 4-bet shove và SB limp gặp raise / shove, 80% tay khó, RNG',
  },
  4: {
    kinds: PFD_KINDS.map(([k]) => k).filter((k) => k !== 'vs5bet'), stacks: PFD_STACKS, deal: 0.9, modes: { rng: true, timebank: PFD_LEVEL4_TIMEBANK_S },
    text: `mọi tình huống hay gặp (cả 4-bet), 90% tay khó, RNG, timebank ${PFD_LEVEL4_TIMEBANK_S} giây`,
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
    natural: true, ...(p.basic ? { basic: true as const } : {}),
  };
}

type Report = Pick<PreflopReport, 'actions' | 'reach' | 'freq' | 'evVsFold' | 'best'> & Partial<Pick<PreflopReport, 'node' | 'stackBb' | 'summary' | 'labels'>>;

// ---------------------------------------------------------------------------------------------
// Cấp 1: clear hands
// ---------------------------------------------------------------------------------------------

/** A clear hand: the solver (almost) always plays one side, and any other side loses at least PFD_CLEAR_GAP_BB. */
export const PFD_CLEAR_FREQ = 0.98;
export const PFD_CLEAR_GAP_BB: number = GRADE_LIMITS.inaccuracy;
/** Clear classes a side needs to be dealt at Cấp 1 (variety: not the same hand again and again). */
export const PFD_CLEAR_MIN = 4;

/** The answer sides of Cấp 1: raise and all-in are one ("aggressive"). */
export interface ClearSides { fold: number[]; call: number[]; aggressive: number[] }

const isAggressive = (a: PfAction): boolean => a === 'raise' || a === 'allin';

/**
 * The clear classes by side, empty for a side with fewer than PFD_CLEAR_MIN. A raise and an all-in that are close to each
 * other still make a clear hand when either answer is graded Best / Correct: AA in the BB at 30bb is 3-bet 67% / all-in 33%
 * with the same EV (QA B-45b P-1: such hands were left out, so the BB never had a 3-bet). An answer of another side that
 * costs nothing (pfLosses `ok`: a call with AKs facing a 3-bet) makes the hand unclear: it would have two right answers.
 */
export function clearSides(r: Report): ClearSides {
  const out: ClearSides = { fold: [], call: [], aggressive: [] };
  for (let h = 0; h < HAND_CLASSES.length; h++) {
    if (!dealable(r, h)) continue;
    const b = r.best[h], { ok } = pfLosses(r, h);
    let freq = 0;
    const clear = r.actions.every((a, i) => {
      const loss = r.evVsFold[b][h] - r.evVsFold[i][h];
      if (i === b || (isAggressive(a) && isAggressive(r.actions[b]) && (ok.includes(i) || isGood(gradeOf(loss, r.freq[i][h]))))) { freq += r.freq[i][h]; return true; }
      return loss >= PFD_CLEAR_GAP_BB && !ok.includes(i);
    });
    if (clear && freq >= PFD_CLEAR_FREQ) out[isAggressive(r.actions[b]) ? 'aggressive' : r.actions[b] as 'fold' | 'call'].push(h);
  }
  for (const k of ['fold', 'call', 'aggressive'] as const) if (out[k].length < PFD_CLEAR_MIN) out[k] = [];
  return out;
}

const filled = (s: ClearSides): number[][] => Object.values(s).filter((x: number[]) => x.length > 0);

/** The node can be drilled at Cấp 1: clear hands on at least two sides. */
export const clearDealable = (r: Report): boolean => filled(clearSides(r)).length >= 2;

/** Cấp 1 dealing: the side uniform among the ones with clear hands, then one of its classes by natural weight. */
export function dealClearPf(r: Report, rand: () => number = Math.random): Dealt {
  const sides = filled(clearSides(r));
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
export const mixedClassesPf = (r: Report): number[] =>
  HAND_CLASSES.map((_, h) => h).filter((h) => dealable(r, h) && isMixedPf(r, h));

/** The action (index) the roll indicates for class h. */
export const rngActionPf = (r: Pick<PreflopReport, 'actions' | 'freq'>, h: number, roll: number): number => {
  const bands = rngBands(r, h);
  return (bands.find((b) => roll <= b.hi) ?? bands[bands.length - 1]).action;
};

/** RNG tag of an answer: `roll` and whether the hand is mixed / the answer followed the roll (pure: the best action). */
export type PfdRng = Pick<RngInfo, 'roll' | 'mixed' | 'followed'>;

/** Stated before the answer on every hand, so it must not tell whether this one is mixed. */
export const PFD_RNG_RULE = 'nếu tay hỗn hợp: số thấp = hành động mạnh hơn';
export const PFD_RNG_NOTE = 'Tay hỗn hợp: số thấp chọn hành động mạnh trước (all-in, raise, call, rồi fold) theo tần suất solver; tay thuần: bỏ qua RNG. RNG luyện kỷ luật tần suất: ở tay hỗn hợp các hành động gần bằng EV nhau (chênh < 0.3bb) và tần suất solver chỉ xấp xỉ, '
  + 'nên mọi tay vẫn chấm theo EV; Đúng / Sai tần suất chỉ để tham khảo.';

/** A pure-looking hand whose table still prints another action at 1–9% (CLR-1 player U-3): below MIXED_MIN it gets no roll. */
export const NEAR_PURE_LINE = `Gần như thuần (RNG không áp dụng: hành động khác dưới ${Math.round(MIXED_MIN * 100)}% là nhiễu của solver)`;

/**
 * "Đúng tần suất: RNG 37 → 3-bet 6bb" / "Sai tần suất: RNG 37 → nên call" / the pure line. `chosen`: the answer; an
 * action the roll never picks at this hand (under MIXED_MIN) is a choice of action, not of frequency (CLR-1 R-8 / U-1).
 */
export function pfdRngLine(r: Pick<PreflopReport, 'actions' | 'freq'>, h: number, x: PfdRng, labels: readonly string[], timeout = false, chosen?: number): string {
  const bands = rngBands(r, h);
  // Split by the solver but with a real EV gap (QA B-45b P-5): not a mix, and not pure either.
  if (!x.mixed) {
    if (bands.length > 1) return 'RNG không áp dụng: các hành động chênh EV từ 0.3bb, tần suất solver chưa hội tụ';
    return r.freq.some((f, i) => (bands.length === 0 || i !== bands[0].action) && f[h] >= 0.005) ? NEAR_PURE_LINE : PURE_LINE;
  }
  const act = labels[rngActionPf(r, h, x.roll)];
  if (timeout) return `RNG ${x.roll} → ${act}`;
  if (x.followed) return `Đúng tần suất: RNG ${x.roll} → ${act}`;
  if (chosen !== undefined && !bands.some((b) => b.action === chosen)) {
    return `RNG ${x.roll} → ${act}. Solver không trộn ${labels[chosen]} ở tay này, nên đây là chọn sai hành động, không phải sai tần suất`;
  }
  return `Sai tần suất: RNG ${x.roll} → nên ${act}`;
}

// ---------------------------------------------------------------------------------------------
// Dealing and scoring in the modes
// ---------------------------------------------------------------------------------------------

/** Hero cards at a level and its modes: RNG mode deals RNG_MIXED_SHARE of the hands from the node's mixed classes. */
export function dealPfd(r: Report, level: DrillLevel | null, hardShare: number, rng: boolean, hard: readonly number[], rand: () => number = Math.random): Dealt {
  if (level === 1) return dealClearPf(r, rand);
  if (rng) {
    const mixed = mixedClassesPf(r);
    if (mixed.length && rand() < RNG_MIXED_SHARE) return dealClass(r, mixed, true, rand);
  }
  return dealPreflop(r, hardShare, rand, hard);
}

/** What the table does when the time is up: fold, or check when nothing has to be called (index in the actions). */
const timeoutAction = (r: Pick<PreflopReport, 'actions'>): number => r.actions.indexOf(r.actions.includes('fold') ? 'fold' : 'call');

/**
 * Score of an answer (`chosen`: the action's index) with the RNG tag when the hand has a roll. 'timeout': the hand is
 * folded (checked behind a limp), as at a real table; its EV loss counts and the grade is at least Inaccuracy (never Best / Correct).
 */
export function scorePfd(
  r: Pick<PreflopReport, 'actions' | 'evVsFold' | 'freq' | 'best'>, cls: number, chosen: number | 'timeout', roll?: number,
): { score: PfdScore; rng?: PfdRng } {
  const timeout = chosen === 'timeout';
  const s = scorePreflop(r, cls, timeout ? timeoutAction(r) : chosen);
  const score: PfdScore = timeout ? { ...s, grade: atLeast(s.grade, 'inaccuracy') } : s;
  if (roll === undefined) return { score };
  const mixed = isMixedPf(r, cls);
  return { score, rng: { roll, mixed, followed: !timeout && score.chosen === (mixed ? rngActionPf(r, cls, roll) : score.best) } };
}
