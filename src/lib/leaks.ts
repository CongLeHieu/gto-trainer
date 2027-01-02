// Leak profile and spaced repetition over the history of both drills (T-8, docs/TRAINER.md §10): push/fold decisions
// (drill.ts DrillRecord) and preflop 15–60bb decisions (drillPreflopHistory.ts PfdDecision) read as one list of rows.
//
// Profile: "Drill lại" replays (a selection of past mistakes) and timeouts (no decision was made) are left out. A group is
// one node type at one stack band; groups are ranked by the EV lost per hand, shrunk toward the drill's own mean, with one
// hand's loss capped, so a single cooler in a few hands does not name a leak.
// Cards: a hand answered with a Mistake or Blunder comes back after 1, 3, 7 and 21 days; the schedule is replayed from the
// history itself, so it is the same on every device and needs no table of its own. Pure module (no UI imports).
import { POSITION_ORDER } from './chips';
import { DRILL_STAGE_LABELS, DRILL_STAGES, DrillGrade, DrillRecord, drillStats, DrillStats, groupBy, isGood, keyedStats, NODE_LABELS } from './drill';
import { DEPTH_BUCKETS, depthBucket, effectiveOf, isOvercall, isTimeout, positionOf, spotKey, UNKNOWN } from './drillReport';
import { PFD_KINDS, PFD_STACKS } from './drillPreflop';
import { heroLabel, PfdDecision, pfdSpotKey } from './drillPreflopHistory';
import { isPlanTag } from './planTag';
import type { PfAction } from './preflop';
import type { PreflopNodeKind } from './preflopStudy';
import { EV_TIE_BB } from './study';

export type TrainSrc = 'pushfold' | 'preflop';
/** Where a card is reviewed: the drill of its decision, or the exercise it came from. */
export type ReviewSrc = TrainSrc | typeof OVERCALL;
export const SRC_LABELS: Record<TrainSrc, string> = { pushfold: 'Push/fold', preflop: 'Preflop 15–60bb' };

/** How a mistake went wrong: folded too much, played too much, called instead of raising, raised instead of calling, wrong size. */
export type LeakDir = 'tight' | 'loose' | 'passive' | 'aggressive' | 'size';
export const DIR_LABELS: Record<LeakDir, string> = {
  tight: 'fold quá nhiều', loose: 'chơi quá rộng (nên fold)', passive: 'call / check khi nên raise / all-in', aggressive: 'raise / all-in khi nên call / check', size: 'chọn sai giữa raise và all-in',
};

/** One decision of either drill. `band`: stack band key; `stage`: push/fold only; `card`: the hand's identity across its replays. */
export type TrainRow = {
  at: string;
  kind: string;
  band: string;
  position: string;
  stage: string | null;
  replay: boolean;
  timeout: boolean;
  dir: LeakDir | null;
  card: string;
  /** Tag of the drill it was played in (the plan's own drills: planTag). */
  drill?: string;
} & ({ src: 'pushfold'; rec: DrillRecord } | { src: 'preflop'; rec: PfdDecision });

/** Kind of the decisions behind a shove and a call (exercise "Gặp shove và call"); one group for every stack: the exercise deals them as they come. */
export const OVERCALL = 'overcall';
export const OVERCALL_BAND = '≤ 20bb';

/** Stack bands of the preflop drill's stacks (bb, whole table). */
export const PFD_BANDS: { key: string; stacks: number[] }[] = [
  { key: '15–20bb', stacks: PFD_STACKS.filter((s) => s <= 20) },
  { key: '25–30bb', stacks: PFD_STACKS.filter((s) => s > 20 && s <= 30) },
  { key: '40–60bb', stacks: PFD_STACKS.filter((s) => s > 30) },
];

/** Not graded good, though the player did not just follow the RNG roll of a mixed hand (what RNG mode asks for). */
const missed = (r: { grade: DrillGrade; spot: { rng?: { mixed: boolean; followed: boolean } } }): boolean =>
  !isGood(r.grade) && !(r.spot.rng?.mixed === true && r.spot.rng.followed === true);
const isMistake = (r: Parameters<typeof missed>[0] & { ev_loss_bb: number }): boolean => missed(r) && r.ev_loss_bb >= EV_TIE_BB;
/** Graded Mistake or Blunder (≥ 0.3bb). */
const isBad = (g: DrillGrade): boolean => g === 'mistake' || g === 'blunder';

/** What a wrong preflop action was. */
export function pfdDir(chosen: PfAction, best: PfAction): LeakDir | null {
  if (chosen === best) return null;
  if (chosen === 'fold') return 'tight';
  if (best === 'fold') return 'loose';
  if (chosen === 'call') return 'passive';
  return best === 'call' ? 'aggressive' : 'size';
}

const tag = (drill: unknown): { drill?: string } => (typeof drill === 'string' ? { drill } : {});

/** A push/fold decision as a row; null when its spot is malformed (it cannot be placed or replayed). */
export function pushfoldRow(rec: DrillRecord): TrainRow | null {
  const position = positionOf(rec), band = depthBucket(effectiveOf(rec));
  if (position === UNKNOWN || band === UNKNOWN) return null;
  return {
    src: 'pushfold', rec, at: rec.created_at, kind: isOvercall(rec) ? OVERCALL : rec.node, band, position, stage: rec.stage, replay: rec.spot.replay === true, timeout: isTimeout(rec),
    dir: isMistake(rec) ? (rec.action === 'fold' ? 'tight' : 'loose') : null,
    card: `pushfold|${rec.stage}|${rec.spot.mode}|${spotKey(rec)}`, ...tag(rec.spot.drill),
  };
}

/** A preflop decision (validated on read) as a row. */
export function preflopRow(rec: PfdDecision): TrainRow {
  const s = rec.spot;
  return {
    src: 'preflop', rec, at: rec.created_at, kind: rec.node, band: PFD_BANDS.find((b) => b.stacks.includes(rec.stack_bb))!.key, position: heroLabel(rec), stage: null,
    replay: s.replay === true, timeout: s.timeout === true, dir: isMistake(rec) ? pfdDir(rec.action, rec.best) : null,
    card: `preflop|${pfdSpotKey(rec)}|${s.ante.type}${s.ante.amount}|${s.openBb}|${s.icm ?? ''}`, ...tag(s.drill),
  };
}

/**
 * Identity of a decision, for the same answer seen twice: just answered in this page, and loaded back from the account
 * (another id, timestamp and rounding there). The decision time in ms tells repeats of one hand in a session apart; the
 * exercise "Gặp shove và call" had none in its first answers, its stacks are new every hand.
 */
export const rowKey = ({ rec, src, kind }: TrainRow): string => [rec.session_id, rec.node, rec.hand, rec.spot.hero, rec.spot.opener, rec.action, rec.spot.ms ?? '', ...(src === 'pushfold' && kind === OVERCALL ? rec.spot.stacks : [])].join('|');

/** `rows` and the `more` ones it lacks. */
export function joinRows(rows: readonly TrainRow[], more: readonly TrainRow[]): TrainRow[] {
  const have = new Set(rows.map(rowKey));
  return [...rows, ...more.filter((r) => !have.has(rowKey(r)))];
}

// ---------------------------------------------------------------------------------------------
// Leak profile
// ---------------------------------------------------------------------------------------------

/** Newest decisions of a group that count: a leak that was fixed fades out. */
export const GROUP_N = 100;
/** A group is ranked from this many decisions and mistakes on; below FEW_N it is marked as little data. */
export const LEAK_MIN_N = 8;
export const LEAK_MIN_MISTAKES = 2;
export const FEW_N = 25;
/** Ranking: the most one hand counts (bb), and the weight (hands) of the drill's own mean. */
const LOSS_CAP_BB = 3;
const PRIOR_N = 10;
/** Deepest effective stack (bb) of the push/fold model: deeper decisions (own tables, satellites) are not a group of the profile. */
const PUSHFOLD_MAX_EFF = 20;
/**
 * Rough times each preflop node comes up per 100 hands dealt (shipped grid, 8-max, qa/reports/T-8/poker-critic.md P-3; facing
 * an open shove and the limp nodes: estimates). The order multiplies by the square root of it, so a leak in a common spot goes
 * first while a large one in a rare spot can still show.
 */
const KIND_FREQ: Record<PreflopNodeKind, number> = {
  rfi: 46, vsRaise: 40, vsJam: 3, vs3bet: 4, vs3betJam: 3, vs4bet: 0.5, vs4betJam: 1, vs5bet: 0.1, vsLimp: 2, vsIso: 0.7, vsLimpJam: 0.3, vsLimpRaise: 0.1,
  vsCall: 6, cold3bet: 3, coldJam: 1.5, vsSqueeze: 0.5, vsSqueezeJam: 0.5, callVsSqueeze: 0.3, callVsSqueezeJam: 0.3, squeezeVsJam: 0.2, squeezeVsCallJam: 0.1,
};
/** A shove and a call before the hero: about one in fifteen of the spots with a shove before him. */
const OVERCALL_WEIGHT = 0.3;
const kindWeight = (src: TrainSrc, kind: string): number => (src === 'pushfold' ? (kind === OVERCALL ? OVERCALL_WEIGHT : 1) : Math.sqrt(KIND_FREQ[kind as PreflopNodeKind] / KIND_FREQ.rfi));

export interface LeakGroup {
  /** "pushfold|call|7–10bb" */
  key: string;
  src: TrainSrc;
  kind: string;
  band: string;
  label: string;
  stats: DrillStats;
  mistakes: number;
  /** EV lost per hand (bb; capped and shrunk) × how often the spot comes up: used for the order. */
  score: number;
  /** The mistakes' main direction, when it holds most of their EV. */
  dir: LeakDir | null;
  /** The stage and position with the most EV lost (null: none stands out). */
  stage: string | null;
  position: string | null;
  few: boolean;
}

const KIND_LABELS: Record<TrainSrc, ReadonlyMap<string, string>> = { pushfold: new Map([...Object.entries(NODE_LABELS), [OVERCALL, 'Gặp shove và call']]), preflop: new Map(PFD_KINDS) };
/** "Gặp shove (call / fold) · 7–10bb" */
export const groupLabel = (src: TrainSrc, kind: string, band: string): string => `${KIND_LABELS[src].get(kind) ?? kind} · ${band}`;
export const groupKey = (r: Pick<TrainRow, 'src' | 'kind' | 'band'>): string => `${r.src}|${r.kind}|${r.kind === OVERCALL ? OVERCALL_BAND : r.band}`;

/** Every group key there is (a stored plan is checked against them). */
export const GROUP_KEYS: ReadonlySet<string> = new Set([
  ...(['open', 'call'] as const).flatMap((kind) => DEPTH_BUCKETS.map((b) => groupKey({ src: 'pushfold', kind, band: b.key }))),
  groupKey({ src: 'pushfold', kind: OVERCALL, band: OVERCALL_BAND }),
  ...PFD_KINDS.flatMap(([kind]) => PFD_BANDS.map((b) => groupKey({ src: 'preflop', kind, band: b.key }))),
]);
/** The parts of a group key (one of GROUP_KEYS). */
export function parseGroup(key: string): { src: TrainSrc; kind: string; band: string } {
  const [src, kind, band] = key.split('|');
  return { src: src as TrainSrc, kind, band };
}

/** Decisions the profile counts: no replays, no timeouts. */
export const counted = (rows: readonly TrainRow[]): TrainRow[] => rows.filter((r) => !r.replay && !r.timeout);

const loss = (r: TrainRow) => r.rec.ev_loss_bb;
const sum = (xs: readonly TrainRow[]) => xs.reduce((a, r) => a + loss(r), 0);
/** The value of `of` with the most EV lost among `rows` (at least `share` of it), else null. */
function top<K extends string>(rows: readonly TrainRow[], of: (r: TrainRow) => K | null, share: number): K | null {
  const total = sum(rows);
  let best: K | null = null, most = 0;
  for (const [k, g] of groupBy(rows.filter((r) => of(r) !== null), (r) => of(r)!)) {
    const x = sum(g);
    if (x > most) { most = x; best = k as K; }
  }
  return total > 0 && most >= share * total ? best : null;
}

/** The groups of `rows` that lose EV, worst first. */
export function leakProfile(rows: readonly TrainRow[]): LeakGroup[] {
  const out: LeakGroup[] = [];
  const shallow = counted(rows).filter((r) => r.src === 'preflop' || effectiveOf(r.rec) <= PUSHFOLD_MAX_EFF);
  for (const mine of groupBy(shallow, (r) => r.src).values()) {
    const capped = (xs: readonly TrainRow[]) => xs.reduce((a, r) => a + Math.min(LOSS_CAP_BB, loss(r)), 0);
    const mean = capped(mine) / mine.length;
    for (const [key, all] of groupBy(mine, groupKey)) {
      const g = [...all].sort((a, b) => b.at.localeCompare(a.at)).slice(0, GROUP_N);
      const bad = g.filter((r) => r.dir !== null);
      const stats = drillStats(g.map((r) => r.rec));
      // Under the tie band per hand, the group is played well: nothing to fix there.
      if (g.length < LEAK_MIN_N || bad.length < LEAK_MIN_MISTAKES || capped(g) / g.length < EV_TIE_BB) continue;
      // Little data: small slips on close hands name no leak, unless they repeat.
      const few = g.length < FEW_N;
      if (few && bad.length < 3 && !bad.some((r) => isBad(r.rec.grade))) continue;
      const { src, kind, band } = parseGroup(key);
      out.push({
        key, src, kind, band, label: groupLabel(src, kind, band), stats, mistakes: bad.length, score: kindWeight(src, kind) * (capped(g) + PRIOR_N * mean) / (g.length + PRIOR_N),
        dir: top(bad, (r) => r.dir, 2 / 3), stage: top(bad, (r) => r.stage, 0.5), position: top(bad, (r) => r.position, 0.5), few,
      });
    }
  }
  return out.sort((a, b) => b.score - a.score || a.key.localeCompare(b.key));
}

export interface TrainGroup { key: string; label: string; stats: DrillStats }

const HAND_GROUPS = ['Đôi', 'Ax cùng chất', 'Ax khác chất', 'Hai lá hình / T', 'Cùng chất khác', 'Khác chất khác'].map((key) => ({ key, label: key }));
/** Coarse group of a hand class label ("A5s"). */
export function handGroup(hand: string): string {
  const suited = hand[2] === 's';
  if (hand[0] === hand[1]) return HAND_GROUPS[0].key;
  if (hand[0] === 'A') return HAND_GROUPS[suited ? 1 : 2].key;
  if ('KQJT'.includes(hand[0]) && 'KQJT'.includes(hand[1])) return HAND_GROUPS[3].key;
  return HAND_GROUPS[suited ? 4 : 5].key;
}

/** Breakdowns of one drill's counted decisions. */
export function breakdown(rows: readonly TrainRow[], src: TrainSrc): { title: string; rows: TrainGroup[] }[] {
  const xs = counted(rows).filter((r) => r.src === src).map((r) => ({ ...r.rec, row: r }));
  const by = (groups: readonly { key: string; label: string }[], of: (r: TrainRow) => string) => keyedStats(xs, groups, (x) => of(x.row));
  const same = (keys: readonly string[]) => keys.map((key) => ({ key, label: key }));
  return [
    { title: 'Theo loại tình huống', rows: by([...KIND_LABELS[src]].map(([key, label]) => ({ key, label })), (r) => r.kind) },
    { title: src === 'pushfold' ? 'Theo stack hiệu dụng' : 'Theo stack', rows: by(same(src === 'pushfold' ? DEPTH_BUCKETS.map((b) => b.key) : PFD_BANDS.map((b) => b.key)), (r) => r.band) },
    ...(src === 'pushfold' ? [{ title: 'Theo giai đoạn', rows: by(DRILL_STAGES.map((key) => ({ key, label: DRILL_STAGE_LABELS[key] })), (r) => r.stage!) }] : []),
    { title: 'Theo vị trí', rows: by(same(POSITION_ORDER), (r) => r.position) },
    { title: 'Theo nhóm tay', rows: by(HAND_GROUPS, (r) => handGroup(r.rec.hand)) },
  ];
}

// ---------------------------------------------------------------------------------------------
// Days and weeks (the player's local calendar)
// ---------------------------------------------------------------------------------------------

/** Local calendar day as a number (consecutive days differ by 1); NaN for an invalid date. */
export function dayOf(at: string | Date): number {
  const d = new Date(at);
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000);
}
/** "24/12" of a day number. */
export const dayText = (day: number): string => {
  const d = new Date(day * 86400000);
  return `${d.getUTCDate()}/${d.getUTCMonth() + 1}`;
};

export interface TrainWeek { start: number; pushfold: DrillStats | null; preflop: DrillStats | null }

/**
 * Counted decisions by week (Monday first), newest first, at most `max`. The plan's leak drills are left out: they are the
 * player's worst spots, so practising them would read as playing worse.
 * A drill's weeks before `from[src]` are left out.
 */
export function weekly(rows: readonly TrainRow[], max = 6, from: Partial<Record<TrainSrc, number>> = {}): TrainWeek[] {
  const monday = (r: TrainRow) => { const d = dayOf(r.at); return d - ((d + 3) % 7); }; // day 0 (1/1/1970) is a Thursday
  const xs = counted(rows).filter((r) => !isPlanTag(r.drill) && !Number.isNaN(dayOf(r.at)) && monday(r) >= (from[r.src] ?? -Infinity));
  return [...groupBy(xs, (r) => String(monday(r)))].map(([k, g]) => {
    const of = (src: TrainSrc) => { const y = g.filter((r) => r.src === src).map((r) => r.rec); return y.length ? drillStats(y) : null; };
    return { start: +k, pushfold: of('pushfold'), preflop: of('preflop') };
  }).sort((a, b) => b.start - a.start).slice(0, max);
}

/** First whole week of a history cut at `limit` rows (its oldest week is incomplete); undefined: nothing was cut. */
export function wholeWeeksFrom(rows: readonly TrainRow[], limit: number): number | undefined {
  if (rows.length < limit) return undefined;
  const days = rows.map((r) => dayOf(r.at)).filter((d) => !Number.isNaN(d));
  const oldest = Math.min(...days);
  return oldest - ((oldest + 3) % 7) + 7;
}

// ---------------------------------------------------------------------------------------------
// Spaced repetition
// ---------------------------------------------------------------------------------------------

/** Days until a missed hand comes back: after the miss, then after each correct answer on or after its day. */
export const REVIEW_DAYS: readonly number[] = [1, 3, 7, 21];

/** A missed hand under review. `row`: its costliest wrong answer (rebuilt for the replay). `step`: index in REVIEW_DAYS. */
export interface ReviewCard { key: string; row: TrainRow; step: number; due: number }

export const reviewSrc = ({ row }: ReviewCard): ReviewSrc => (row.kind === OVERCALL ? OVERCALL : row.src);

/** The cards still under review and how many were learnt (every step passed), from the whole history (any order). */
export function reviewCards(rows: readonly TrainRow[]): { cards: ReviewCard[]; learnt: number } {
  const cards = new Map<string, ReviewCard>();
  const learnt = new Set<string>();
  // A hand of the exercise "Gặp shove và call" without the data to deal it again (before 2027-01-02) makes no card.
  for (const row of rows.filter((r) => !r.timeout && (r.kind !== OVERCALL || (r.src === 'pushfold' && !!r.rec.spot.redo)) && !Number.isNaN(dayOf(r.at))).sort((a, b) => Date.parse(a.at) - Date.parse(b.at))) {
    const key = row.card, day = dayOf(row.at), card = cards.get(key);
    const { grade } = row.rec;
    const worst = card && loss(card.row) >= loss(row) ? card.row : row;
    if (isBad(grade) && missed(row.rec)) {
      cards.set(key, { key, row: worst, step: 0, due: day + REVIEW_DAYS[0] });
      learnt.delete(key);
    } else if (missed(row.rec)) {
      // A small slip (< 0.3bb) starts no card; on a card it comes back tomorrow at the same step.
      if (card) cards.set(key, { ...card, row: worst, due: day + REVIEW_DAYS[0] });
    } else if (card && day >= card.due) { // answered right before its day ("Drill lại" of the same session): not a test of memory
      const step = card.step + 1;
      if (step < REVIEW_DAYS.length) cards.set(key, { ...card, step, due: day + REVIEW_DAYS[step] });
      else { cards.delete(key); learnt.add(key); }
    }
  }
  return { cards: [...cards.values()], learnt: learnt.size };
}

/** The cards to review on `day`: the costliest mistakes first. */
export const dueCards = (cards: readonly ReviewCard[], day: number): ReviewCard[] =>
  cards.filter((c) => c.due <= day).sort((a, b) => loss(b.row) - loss(a.row) || a.due - b.due || a.key.localeCompare(b.key));
