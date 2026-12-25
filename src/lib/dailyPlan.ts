// Daily plan (T-8, docs/TRAINER.md §10): 10–15 minutes made of the hands due for review and the biggest leaks
// (lib/leaks.ts). It is built from the decisions before today, so practising does not change it, and kept for the day.
// Progress is read from today's decisions. Pure module (no UI imports).
import { defaultPko, DrillConfig, drillConfigErrors, DrillStage, DRILL_STAGES, DEFAULT_HARD_SHARE } from './drill';
import { PfdConfig, PfdModel } from './drillPreflop';
import { counted, dayOf, dueCards, GROUP_KEYS, groupLabel, leakProfile, parseGroup, PFD_BANDS, ReviewCard, reviewCards, SRC_LABELS, TrainRow, TrainSrc } from './leaks';
import { isInt, isObject } from './num';
import { isPlanTag, planTag } from './planTag';
import type { PreflopNodeKind } from './preflopStudy';
import type { TournamentSettings } from './tournament';

/**
 * A step: replay these cards; drill one leak group; or, without enough history for a leak, play the drill at the player's
 * own level.
 */
export type PlanStep =
  | { type: 'review'; src: TrainSrc; cards: string[] }
  | { type: 'focus'; group: string; hands: number }
  | { type: 'free'; src: TrainSrc; hands: number };
export interface DailyPlan { day: number; steps: PlanStep[] }

/** Review hands per day (both drills together), hands of a leak drill and of a free one. */
export const REVIEW_MAX = 12;
export const FOCUS_HANDS = 12;
export const FREE_HANDS = 15;
const FOCUS_STEPS = 2;
/** Rough time of one hand with its feedback, for the plan's estimate. */
const SECONDS_PER_HAND = 25;

export const stepHands = (s: PlanStep): number => (s.type === 'review' ? s.cards.length : s.hands);
export const planMinutes = (p: DailyPlan): number => Math.max(1, Math.round((p.steps.reduce((a, s) => a + stepHands(s), 0) * SECONDS_PER_HAND) / 60));
export const stepSrc = (s: PlanStep): TrainSrc => (s.type === 'focus' ? parseGroup(s.group).src : s.src);

export function stepTitle(s: PlanStep): string {
  if (s.type === 'review') return `Ôn ${s.cards.length} tay từng sai — ${SRC_LABELS[s.src]}`;
  if (s.type === 'free') return `Chơi ${s.hands} tay — ${SRC_LABELS[s.src]}`;
  const { src, kind, band } = parseGroup(s.group);
  return `Luyện điểm yếu — ${groupLabel(src, kind, band)}`;
}

/**
 * The plan of `day`: `rows` feed the leaks (the newest decisions), `history` the cards (also older mistakes and their
 * replays). `ready`: the card can be rebuilt on the current settings.
 */
export function buildPlan(rows: readonly TrainRow[], history: readonly TrainRow[], day: number, ready: (c: ReviewCard) => boolean = () => true): DailyPlan {
  const before = (xs: readonly TrainRow[]) => xs.filter((r) => dayOf(r.at) < day);
  const steps: PlanStep[] = [];
  const due: ReviewCard[] = [];
  for (const c of dueCards(reviewCards(before(history)).cards, day)) {
    if (due.length === REVIEW_MAX) break;
    if (ready(c)) due.push(c);
  }
  for (const src of ['pushfold', 'preflop'] as const) {
    const cards = due.filter((c) => c.row.src === src).map((c) => c.key);
    if (cards.length) steps.push({ type: 'review', src, cards });
  }
  const past = before(rows);
  const leaks = leakProfile(past).slice(0, FOCUS_STEPS);
  for (const l of leaks) steps.push({ type: 'focus', group: l.key, hands: FOCUS_HANDS });
  if (leaks.length < FOCUS_STEPS) {
    // Too little history for a leak: the drill with fewer decisions first.
    const n = (src: TrainSrc) => counted(past).filter((r) => r.src === src).length;
    const free: TrainSrc[] = n('pushfold') <= n('preflop') ? ['pushfold', 'preflop'] : ['preflop', 'pushfold'];
    for (const src of free.slice(0, FOCUS_STEPS - leaks.length)) steps.push({ type: 'free', src, hands: FREE_HANDS });
  }
  return { day, steps };
}

/** A stored plan (untrusted) of `day`, or null: none, another day's, or malformed. */
export function readPlan(raw: string | null, day: number): DailyPlan | null {
  let x: unknown;
  try { x = JSON.parse(raw ?? 'null'); } catch { return null; }
  if (!isObject(x) || x.day !== day || !Array.isArray(x.steps) || !x.steps.length || x.steps.length > 8) return null;
  const okSrc = (s: unknown) => s === 'pushfold' || s === 'preflop';
  const okHands = (n: unknown) => isInt(n) && n >= 1 && n <= 100;
  const ok = x.steps.every((s: unknown) => isObject(s) && (
    (s.type === 'review' && okSrc(s.src) && Array.isArray(s.cards) && s.cards.length >= 1 && s.cards.length <= REVIEW_MAX && s.cards.every((c) => typeof c === 'string'))
    || (s.type === 'focus' && typeof s.group === 'string' && GROUP_KEYS.has(s.group) && okHands(s.hands))
    || (s.type === 'free' && okSrc(s.src) && okHands(s.hands))));
  return ok ? (x as unknown as DailyPlan) : null;
}

/** Hands done of a step on `day`. `skipped`: cards with nothing left to decide on the current settings. */
export function stepDone(s: PlanStep, rows: readonly TrainRow[], day: number, skipped: ReadonlySet<string> = new Set()): number {
  const today = rows.filter((r) => dayOf(r.at) === day);
  if (s.type === 'review') {
    const seen = new Set(today.filter((r) => r.replay).map((r) => r.card));
    return s.cards.filter((c) => seen.has(c) || skipped.has(c)).length;
  }
  const mine = today.filter((r) => !r.replay && r.src === stepSrc(s) && (s.type === 'focus' ? r.drill === planTag(s.group) : !isPlanTag(r.drill)));
  return Math.min(s.hands, mine.length);
}

// ---------------------------------------------------------------------------------------------
// The drill of a leak group
// ---------------------------------------------------------------------------------------------

/** Hero stacks of a push/fold depth band (bb). */
const BAND_BB: Record<string, [number, number]> = { '≤ 7bb': [3, 7], '7–10bb': [7, 10], '10–15bb': [10, 15], '15–20bb': [15, 20] };

/**
 * The push/fold drill of a leak group: its node type and stacks, at the stage where it costs most (`stage`), else the
 * first stage the settings allow; null when they allow none.
 */
export function focusConfig(settings: TournamentSettings, group: string, stage: string | null): DrillConfig | null {
  const { kind, band } = parseGroup(group);
  const [minBb, maxBb] = BAND_BB[band];
  for (const s of new Set([...(stage ? [stage as DrillStage] : []), ...DRILL_STAGES.slice(1), 'early' as const])) {
    const c: DrillConfig = {
      stage: s, tableSize: settings.tableSize, minBb, maxBb, stacks: 'field', nodes: [kind as DrillConfig['nodes'][number]],
      pko: defaultPko({ ...settings, stage: s }, 'random'), model: 'auto', hardShare: DEFAULT_HARD_SHARE, source: 'random', rotate: false,
    };
    if (!drillConfigErrors(c, settings).length) return c;
  }
  return null;
}

/**
 * The preflop drill of a leak group (`model`: the player's). Hands come as often as at the levels; `basic` (a player at
 * Cấp 1): without the nodes whose answers come from the model's limits, as his level.
 */
export function focusPfdConfig(group: string, model: PfdModel, basic: boolean): PfdConfig {
  const { kind, band } = parseGroup(group);
  return { kinds: [kind as PreflopNodeKind], stacks: PFD_BANDS.find((b) => b.key === band)!.stacks.slice(), model, hardShare: DEFAULT_HARD_SHARE, natural: true, ...(basic ? { basic: true as const } : {}) };
}
