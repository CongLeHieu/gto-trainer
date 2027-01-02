// Daily plan (T-8, docs/TRAINER.md §10): 10–15 minutes made of the hands due for review and the biggest leaks
// (lib/leaks.ts). It is built from the decisions before today, so practising does not change it, and kept for the day.
// Progress is read from today's decisions. Pure module (no UI imports).
import { DrillConfig, drillConfigErrors, DrillStage, drillStageOf, DEFAULT_HARD_SHARE, DrillGrade } from './drill';
import { PfdConfig, PfdModel } from './drillPreflop';
import { counted, dayOf, dueCards, GROUP_KEYS, groupLabel, leakProfile, OVERCALL, parseGroup, PFD_BANDS, ReviewCard, reviewCards, reviewSrc, ReviewSrc, SRC_LABELS, TrainRow, TrainSrc } from './leaks';
import { isInt, isObject } from './num';
import { isPlanTag, planTag } from './planTag';
import type { PreflopNodeKind } from './preflopStudy';
import { hasBounty, TournamentSettings } from './tournament';

/**
 * A step: replay these cards; drill one leak group; or, without enough history for a leak, play the drill at the player's
 * own level.
 */
export type PlanStep =
  | { type: 'review'; src: ReviewSrc; cards: string[] }
  | { type: 'focus'; group: string; hands: number }
  | { type: 'free'; src: TrainSrc; hands: number };
export interface DailyPlan { day: number; steps: PlanStep[] }

/** Review hands per day (both drills together), hands of a leak drill and of a free one. */
export const REVIEW_MAX = 12;
const REVIEW_OLD = 4;
export const FOCUS_HANDS = 12;
export const FREE_HANDS = 15;
const FOCUS_STEPS = 2;
/** Rough time of one hand with its feedback, for the plan's estimate. */
const SECONDS_PER_HAND = 25;

export const stepHands = (s: PlanStep): number => (s.type === 'review' ? s.cards.length : s.hands);
/** Minutes of `hands` hands. */
export const planMinutes = (hands: number): number => Math.max(1, Math.round((hands * SECONDS_PER_HAND) / 60));
export const stepSrc = (s: PlanStep): TrainSrc => (s.type === 'focus' ? parseGroup(s.group).src : s.src === OVERCALL ? 'pushfold' : s.src);

export function stepTitle(s: PlanStep): string {
  if (s.type === 'review') return `Ôn ${s.cards.length} tay từng sai ở ${s.src === OVERCALL ? 'Gặp shove và call' : SRC_LABELS[s.src]}`;
  if (s.type === 'free') return `Chơi ${s.hands} tay ${SRC_LABELS[s.src]}`;
  const { src, kind, band } = parseGroup(s.group);
  return `Luyện điểm yếu: ${groupLabel(src, kind, band)}`;
}

/** Up to REVIEW_MAX cards: the costliest, with REVIEW_OLD places for the ones waiting longest, so that none waits forever. */
function pickDue(cards: readonly ReviewCard[], ready: (c: ReviewCard) => boolean): ReviewCard[] {
  const out = new Set<ReviewCard>();
  const take = (xs: readonly ReviewCard[], max: number) => { for (const c of xs) { if (out.size >= max) break; if (!out.has(c) && ready(c)) out.add(c); } };
  take(cards, REVIEW_MAX - REVIEW_OLD);
  take([...cards].sort((a, b) => a.due - b.due), REVIEW_MAX);
  return cards.filter((c) => out.has(c));
}

/**
 * The plan of `day`: `rows` feed the leaks (the newest decisions), `history` the cards (also older mistakes and their
 * replays). `ready`: the card can be rebuilt, and the leak group drilled, on the current settings. `real`: the groups lost most
 * in the player's own hands (realHands.ts), worst first: the first one he can drill leads, before the leaks of the drills.
 */
export function buildPlan(rows: readonly TrainRow[], history: readonly TrainRow[], day: number, ready: { card?: (c: ReviewCard) => boolean; group?: (key: string) => boolean } = {}, real: readonly string[] = []): DailyPlan {
  const before = (xs: readonly TrainRow[]) => xs.filter((r) => dayOf(r.at) < day);
  const steps: PlanStep[] = [];
  const due = pickDue(dueCards(reviewCards(before(history)).cards, day), ready.card ?? (() => true));
  for (const src of ['pushfold', OVERCALL, 'preflop'] as const) {
    const cards = due.filter((c) => reviewSrc(c) === src).map((c) => c.key);
    if (cards.length) steps.push({ type: 'review', src, cards });
  }
  const past = before(rows);
  const can = (key: string) => ready.group?.(key) ?? true, own = real.find(can);
  const leaks = [...(own ? [own] : []), ...leakProfile(past).map((l) => l.key).filter((key) => key !== own && can(key))].slice(0, FOCUS_STEPS);
  for (const group of leaks) steps.push({ type: 'focus', group, hands: FOCUS_HANDS });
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
    (s.type === 'review' && (okSrc(s.src) || s.src === OVERCALL) && Array.isArray(s.cards) && s.cards.length >= 1 && s.cards.length <= REVIEW_MAX && s.cards.every((c) => typeof c === 'string'))
    || (s.type === 'focus' && typeof s.group === 'string' && GROUP_KEYS.has(s.group) && okHands(s.hands))
    || (s.type === 'free' && okSrc(s.src) && okHands(s.hands))));
  return ok ? (x as unknown as DailyPlan) : null;
}

/**
 * The hands done of a step since `day`, the plan's (a step begun before midnight goes on after it), in the order played: their
 * grades. A card replayed twice counts by its last answer. `skipped`: cards with nothing left to decide on the current
 * settings (null, after the others).
 */
export function stepMarks(s: PlanStep, rows: readonly TrainRow[], day: number, skipped: ReadonlySet<string> = new Set()): (DrillGrade | null)[] {
  const today = rows.filter((r) => dayOf(r.at) >= day).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  if (s.type === 'review') {
    const last = new Map<string, DrillGrade>();
    for (const r of today) if (r.replay && s.cards.includes(r.card)) { last.delete(r.card); last.set(r.card, r.rec.grade); }
    return [...last.values(), ...s.cards.filter((c) => !last.has(c) && skipped.has(c)).map(() => null)];
  }
  const mine = today.filter((r) => !r.replay && r.src === stepSrc(s) && (s.type === 'focus' ? r.drill === planTag(s.group) : !isPlanTag(r.drill) && r.kind !== OVERCALL));
  return mine.slice(0, s.hands).map((r) => r.rec.grade);
}
export const stepDone = (...a: Parameters<typeof stepMarks>): number => stepMarks(...a).length;

// ---------------------------------------------------------------------------------------------
// The drill of a leak group
// ---------------------------------------------------------------------------------------------

/** Hero stacks of a push/fold depth band and the effective stacks that belong to it (depthBucket), in bb. */
const BAND_BB: Record<string, { hero: [number, number]; eff: [number, number] }> = {
  '≤ 7bb': { hero: [3, 7], eff: [0, 7] }, '7–10bb': { hero: [7.5, 10], eff: [7, 10] }, '10–15bb': { hero: [10.5, 15], eff: [10, 15] }, '15–20bb': { hero: [15.5, 20], eff: [15, 20] },
};

/**
 * The push/fold drill of a leak group: its node type and stacks, at the stage where it costs most (`stage`), else the
 * settings' stage, else the first one the settings allow; null when they allow none. `basic` (a player at Cấp 1): opens from
 * the BTN and the SB only, fewer close hands.
 */
export function focusConfig(settings: TournamentSettings, group: string, stage: string | null, basic = false): DrillConfig | null {
  const { kind, band } = parseGroup(group);
  const { hero: [minBb, maxBb], eff } = BAND_BB[band];
  for (const s of new Set<DrillStage>([...(stage ? [stage as DrillStage] : []), drillStageOf(settings.stage), 'bubble', 'mid', 'itm', 'finalTable', 'early'])) {
    const c: DrillConfig = {
      stage: s, tableSize: settings.tableSize, minBb, maxBb, stacks: 'field', nodes: [kind as DrillConfig['nodes'][number]], effBb: eff,
      pko: s !== 'early' && hasBounty(settings.eventType), model: 'auto', hardShare: basic ? 0.3 : DEFAULT_HARD_SHARE, source: 'random', rotate: false,
      ...(basic && kind === 'open' ? { heroSeats: 'btnSb' as const } : {}),
    };
    if (!drillConfigErrors(c, settings).length) return c;
  }
  return null;
}

/**
 * The preflop drill of a leak group (`model`: the player's). Hands come as often as at the levels; `basic` (a player at
 * Cấp 1, or a leak of the BB): without the nodes whose answers come from the model's limits, as that level.
 */
export function focusPfdConfig(group: string, model: PfdModel, basic: boolean): PfdConfig {
  const { kind, band } = parseGroup(group);
  return { kinds: [kind as PreflopNodeKind], stacks: PFD_BANDS.find((b) => b.key === band)!.stacks.slice(), model, hardShare: DEFAULT_HARD_SHARE, natural: true, ...(basic ? { basic: true as const } : {}) };
}
