// Session report v1 (T-4) and "Drill lại" replay spots: pure, read from the saved decision records. Lazy chunk
// (SessionReport.tsx), not in the DrillTab chunk.
//
// sessionReport: header (start, decisions, minutes), the session's DrillStats and breakdowns by stage / node type /
// position / effective-stack depth (without "Drill lại" replays, which are a selection of past mistakes: QA T-A P-5;
// they get their own stats line), by level (replays as their own group), and the worst mistakes (Inaccuracy or worse
// losing at least EV_TIE_BB, by EV lost, deduped by spot, replays included).
// replaySpot: rebuilds a record's spot (stacks, positions, bounty counts, ante, field size, players left) on the CURRENT
// tournament settings (payouts, bounty share / progressive part), so EVs can differ from when it was played; `changed`
// flags a record whose tournament fingerprint (drill.ts tourneyPrint) differs from the current one (QA T-A P-4).
// replayGroups: replay items grouped by game, one worker solve per group (perf T-A F-3).
// RNG / timebank (T-B): a replay is drilled WITHOUT the timebank; a record played in RNG mode is replayed in RNG mode
// with a new roll (ReplayItem `rng`).
// Each record's spot is read and validated once (parse, a WeakMap per record): the report, its breakdowns, the replay
// counts and the replay rebuild all read that parsed form.
import {
  DRILL_STAGES, DRILL_STAGE_LABELS, drillSettings, FT_BUBBLE_LABEL, stageKey, drillStageSettings, DrillConfig, DrillRecord, DrillSpot, DrillStage, drillStats,
  DrillStats, groupBy, keyedStats, MAX_BB, MIN_BB, NODE_LABELS, playWord, TableInfo, toSeatOrder, tourneyPrint, worstMistakes,
} from './drill';
import { POSITION_ORDER } from './chips';
import { DrillLevel, LEVELS } from './drillLevel';
import { HAND_BY_LABEL } from './hands';
import { isInt, isNum, isObject } from './num';
import { gameFromSettings, gameKey, MAX_STACK_BB, PfMode, positionLabels } from './pushfoldMulti';
import { effectiveStack, poolInBuyIns, StudyNode } from './study';
import { MAX_FIELD_SIZE, Stage, STAGE_LABELS, STAGES, TABLE_SIZES, TableSize, TournamentSettings, withFieldSize } from './tournament';

export const UNKNOWN = 'Không rõ';

export interface ReportGroup { key: string; label: string; stats: DrillStats }

export interface SessionReport {
  n: number;
  /** First and last created_at (ISO), null with no records. */
  start: string | null;
  end: string | null;
  /** Duration first → last decision in whole minutes. */
  minutes: number;
  /** Stats of the decisions that are not "Drill lại" replays (headline and the stage / node / position / depth tables). */
  stats: DrillStats;
  /** Stats of the replays, null without any. */
  replay: DrillStats | null;
  byStage: ReportGroup[];
  byNode: ReportGroup[];
  byPosition: ReportGroup[];
  byDepth: ReportGroup[];
  byLevel: ReportGroup[];
  /** Worst mistakes (Inaccuracy or worse, losing at least EV_TIE_BB), EV lost desc then oldest first, one per spot, at most worstN. */
  worst: DrillRecord[];
}

/** Effective-stack buckets (upper-inclusive): 7 → ≤ 7bb, 7.5 → 7–10bb, 10 → 7–10bb. */
export const DEPTH_BUCKETS: { key: string; max: number }[] = [
  { key: '≤ 7bb', max: 7 }, { key: '7–10bb', max: 10 }, { key: '10–15bb', max: 15 }, { key: '15–20bb', max: Infinity },
];
export const depthBucket = (eff: number): string => (Number.isFinite(eff) ? DEPTH_BUCKETS.find((b) => eff <= b.max)!.key : UNKNOWN);

/** Level groups of the report: one per level in LEVELS, then Tự chọn, the replays and older records. */
export const LEVEL_GROUPS: { key: string; label: string }[] = [
  ...LEVELS.map((l) => ({ key: String(l), label: `Cấp ${l}` })),
  { key: 'custom', label: 'Tự chọn' }, { key: 'table', label: 'Bàn của tôi' }, { key: 'replay', label: 'Drill lại' }, { key: 'unknown', label: UNKNOWN },
];
/** Table sizes, smallest first: a replay plays at the smallest table that seats the record's players. */
const TABLE_SIZES_ASC = [...TABLE_SIZES].sort((a, b) => a - b);

type Spot = Record<string, unknown>;
type SpotNode = { n: number; stacks: number[]; node: StudyNode };

/** Inputs of a replay (replaySpot) read from a record, validated; the settings-dependent part is built on click. */
interface ReplayInput extends SpotNode {
  cls: number;
  mode: PfMode;
  ante: DrillSpot['game']['ante'];
  bounties?: number[];
  fieldSize: number;
  playersLeft: number;
  config: DrillConfig;
  /** "Bàn của tôi" record (B-58): rebuilt on its seats, stage and average stack. */
  table?: TableInfo;
  /** The record has no event table size (older than R-2): replaySpot prefers the current settings' size. */
  noTs?: true;
}

/**
 * A record's spot read once: the raw summary, the seat count / stacks / node when well formed, and its replay inputs
 * (undefined until first asked for, null when the record cannot be rebuilt).
 */
interface Parsed { s: Spot; x: SpotNode | null; input?: ReplayInput | null }
const parsed = new WeakMap<DrillRecord, Parsed>();

/**
 * The parsed spot of a record (records are never mutated). `spot` is an object for every record read through
 * readRecord / made by drillRecord; `?? {}` only keeps a hand-built record with a null spot from throwing.
 */
function parse(r: DrillRecord): Parsed {
  let p = parsed.get(r);
  if (!p) {
    const s = (r.spot ?? {}) as unknown as Spot;
    parsed.set(r, p = { s, x: spotNode(r, s) });
  }
  return p;
}

/** The spot's seat count, stacks and node when they are well formed, else null. */
function spotNode(r: DrillRecord, s: Spot): SpotNode | null {
  const n = s.n, hero = s.hero, opener = s.opener, stacks = s.stacks;
  if (!isInt(n) || n < 2 || n > 9 || !isInt(hero) || !isInt(opener) || hero < 0 || hero >= n || opener < 0 || opener > hero) return null;
  if (r.node === 'open' ? opener !== hero || hero >= n - 1 : opener === hero) return null;
  if (!Array.isArray(stacks) || stacks.length !== n || !stacks.every((x) => isNum(x) && x > 0)) return null;
  return { n, stacks: stacks as number[], node: { action: r.node, hero, opener } };
}

/**
 * The satellite seat count of a record (B-60), when valid: an integer with 1 ≤ sat < players left (QA B-58 R-6: a
 * corrupt value would turn the bounded unit on and print "0.0% ghế"); else undefined.
 */
export function satOf(r: DrillRecord): number | undefined {
  const { sat, playersLeft } = parse(r).s;
  return isInt(sat) && isInt(playersLeft) && sat >= 1 && sat < playersLeft ? sat : undefined;
}

/** Position label of the hero ("BTN") or "Không rõ". */
export function positionOf(r: DrillRecord): string {
  const x = parse(r).x;
  return x ? positionLabels(x.n)[x.node.hero] : UNKNOWN;
}

/**
 * Stage groups of the report: the drill stages, "Gần bubble" before the bubble ("Bàn của tôi" records, R-3) and the
 * final-table bubble before the final table (U-3).
 */
const STAGE_GROUPS = DRILL_STAGES.flatMap((key) => [
  ...(key === 'bubble' ? [{ key: 'nearBubble', label: STAGE_LABELS.nearBubble }] : []),
  ...(key === 'finalTable' ? [{ key: 'ftBubble', label: FT_BUBBLE_LABEL }] : []), { key: key as string, label: DRILL_STAGE_LABELS[key] },
]);
const GROUP_LABELS = new Map(STAGE_GROUPS.map((g) => [g.key, g.label]));

/**
 * Report stage key of a record: 'ftBubble' when the spot header showed "Bubble bàn cuối" (drill.ts stageKey on the recorded
 * players left and seats; a "Bàn của tôi" record by its own stage, as its header: ftBubble, nearBubble — R-3), else
 * the drill stage.
 */
export function stageKeyOf(r: DrillRecord): string {
  const { s } = parse(r);
  if (isObject(s.table)) {
    const t = s.table.stage;
    return t === 'ftBubble' || t === 'nearBubble' ? t : r.stage;
  }
  return isInt(s.playersLeft) && isInt(s.n) ? stageKey(r.stage, s.playersLeft, s.n) : r.stage;
}

/** Report label of a record's stage (the spot header's, stageKeyOf). */
export const recordStageLabel = (r: DrillRecord): string => GROUP_LABELS.get(stageKeyOf(r)) ?? DRILL_STAGE_LABELS[r.stage];

/** Effective stack of the decision (bb) or NaN. */
export function effectiveOf(r: DrillRecord): number {
  const x = parse(r).x;
  return x ? effectiveStack(x.stacks, x.node) : NaN;
}

/** A decision of the exercise "Gặp shove và call": somebody had called the shove before the hero. */
export const isOvercall = (r: DrillRecord): boolean => r.node === 'call' && Array.isArray(parse(r).s.others);

const isReplay = (r: DrillRecord): boolean => parse(r).s.replay === true;

/** The record timed out (T-3): its action is the worse-EV one, recorded for the timeout. */
export const isTimeout = (r: DrillRecord): boolean => parse(r).s.timeout === true;

/**
 * Level group key of a record: a level of LEVELS ('1'..'4') / 'custom' (Tự chọn) / 'table' ("Bàn của tôi", B-58) /
 * 'replay' / 'unknown' (older records).
 */
export function levelGroupOf(r: DrillRecord): string {
  const { s } = parse(r);
  if (s.replay === true) return 'replay';
  if (isObject(s.table)) return 'table';
  if (LEVELS.includes(s.level as DrillLevel)) return String(s.level);
  if (s.level === null) return 'custom';
  return 'unknown';
}

/** Dedupe key of a mistake: hand, node, hero, opener, stacks, bounties. */
export const spotKey = (r: DrillRecord): string => {
  const { s } = parse(r);
  return JSON.stringify([r.hand, r.node, s.hero, s.opener, s.stacks, s.bounties ?? null, ...(isOvercall(r) ? [s.others] : [])]);
};

const asKeys = (xs: readonly string[]) => xs.map((key) => ({ key, label: key }));

/** The report of a session's records (any order). */
export function sessionReport(records: readonly DrillRecord[], worstN = 10): SessionReport {
  let start: string | null = null, end: string | null = null;
  const played: DrillRecord[] = [], replays: DrillRecord[] = [];
  for (const r of records) {
    if (start === null || r.created_at < start) start = r.created_at;
    if (end === null || r.created_at > end) end = r.created_at;
    (isReplay(r) ? replays : played).push(r);
  }
  const ms = start && end ? Date.parse(end) - Date.parse(start) : 0;
  return {
    n: records.length, start, end, minutes: Number.isFinite(ms) && ms > 0 ? Math.round(ms / 60000) : 0,
    stats: drillStats(played),
    replay: replays.length ? drillStats(replays) : null,
    byStage: keyedStats(played, STAGE_GROUPS, stageKeyOf),
    byNode: keyedStats(played, (['open', 'call'] as const).map((key) => ({ key, label: NODE_LABELS[key] })), (r) => r.node),
    byPosition: keyedStats(played, asKeys([...POSITION_ORDER, UNKNOWN]), positionOf),
    byDepth: keyedStats(played, asKeys([...DEPTH_BUCKETS.map((b) => b.key), UNKNOWN]), (r) => depthBucket(effectiveOf(r))),
    byLevel: keyedStats(records, LEVEL_GROUPS, levelGroupOf),
    worst: worstMistakes(records, spotKey, worstN),
  };
}

/** "Open shove" / "Call vs CO shove" of a record (positions when the spot is well formed, else "Gặp shove"). */
export function situationText(r: DrillRecord): string {
  if (r.node === 'open') return 'Open shove';
  const x = parse(r).x;
  const more = isOvercall(r) ? ' và call' : '';
  return x ? `Call vs ${positionLabels(x.n)[x.node.opener]} shove${more}` : `Gặp shove${more}`;
}

/** The better action of a mistake: the other one ("fold" when the user played, else shove / call). */
export const betterAction = (r: Pick<DrillRecord, 'action' | 'node'>): string => (r.action === 'fold' ? playWord(r.node) : 'fold');

// ---------------------------------------------------------------------------------------------
// Replay ("Drill lại")
// ---------------------------------------------------------------------------------------------

/**
 * A rebuilt spot to drill again: the spot with its one candidate node, the recorded hand class and hard flag; `changed`:
 * the tournament structure (payouts, paid places, event type, bounty structure) differs from when it was played
 * (absent: unknown, record older than the fingerprint); `rng`: the record was played
 * in RNG mode, so the replay is too (with a new roll). Replays never run the timebank. `card`: replayed for the daily plan
 * (lib/leaks.ts ReviewCard key).
 */
export interface ReplayItem { spot: DrillSpot; cls: number; hard?: boolean; changed?: boolean; rng?: true; card?: string }

const okAnte = (a: unknown): a is DrillSpot['game']['ante'] => isObject(a) && (a.type === 'bb' || a.type === 'classic' || a.type === 'none')
  && isNum(a.amount) && a.amount >= 0;

/**
 * The replay inputs of a record (parsed once), or null when the summary is invalid (seats outside 2..9, stacks outside
 * (0, MAX_STACK_BB] or not one per seat — satellite and table records hold seats above 20bb, B-58 —, hero / opener out
 * of range, bounties not one per seat or not > 0, unknown hand, mode not chipEV / icm, bad ante, bad field size /
 * players left, a malformed `table`).
 */
function inputOf(r: DrillRecord): ReplayInput | null {
  const p = parse(r);
  if (p.input === undefined) p.input = readInput(r, p);
  return p.input;
}

function readInput(r: DrillRecord, { s, x }: Parsed): ReplayInput | null {
  const cls = HAND_BY_LABEL.get(r.hand)?.index;
  // The drill's spots have one caller: a decision behind a shove and a call is not one of them.
  if (!x || cls === undefined || isOvercall(r) || !DRILL_STAGES.includes(r.stage as DrillStage)) return null;
  const { n, stacks, node } = x;
  if (!stacks.every((v) => v > 0 && v <= MAX_STACK_BB)) return null;
  const mode = s.mode as PfMode;
  if (mode !== 'chipEV' && mode !== 'icm') return null;
  if (!okAnte(s.ante)) return null;
  const bounties = s.bounties;
  if (bounties !== undefined && (!Array.isArray(bounties) || bounties.length !== n || !bounties.every((b) => isNum(b) && b > 0))) return null;
  const table = s.table === undefined ? undefined : readTable(s.table, n);
  if (table === null) return null;
  if (!isInt(s.fieldSize) || s.fieldSize > MAX_FIELD_SIZE || !isInt(s.playersLeft) || s.playersLeft < n || s.playersLeft > s.fieldSize) return null;
  // The event's table size (R-2: an FT-bubble hand at 5 seats is from an 8-max event, not a 6-max one); older records
  // without it: the smallest size that seats the hand (replaySpot then prefers the current settings' size).
  const ts = s.ts as TableSize;
  const tableSize = TABLE_SIZES.includes(ts) && ts >= n ? ts : TABLE_SIZES_ASC.find((t) => t >= n) as TableSize | undefined;
  if (!tableSize) return null;
  const config: DrillConfig = {
    stage: r.stage, tableSize, minBb: MIN_BB, maxBb: MAX_BB, stacks: 'random', nodes: [node.action], pko: bounties !== undefined, model: mode, hardShare: 0,
    source: table ? 'table' : 'random', rotate: false,
  };
  return {
    ...x, cls, mode, ante: s.ante, bounties: bounties as number[] | undefined, fieldSize: s.fieldSize, playersLeft: s.playersLeft, config,
    ...(table ? { table } : {}),
    ...(s.ts === undefined ? { noTs: true as const } : {}),
  };
}

/** A record's `table` (B-58): stage in STAGES, avg in 1..1000, seats a permutation of 1..n; else null. */
function readTable(t: unknown, n: number): TableInfo | null {
  if (!isObject(t) || !STAGES.includes(t.stage as Stage) || !isNum(t.avg) || t.avg < 1 || t.avg > 1000) return null;
  const seats = t.seats;
  if (!Array.isArray(seats) || seats.length !== n || !seats.every((x) => isInt(x) && x >= 1 && x <= n) || new Set(seats).size !== n) return null;
  return { stage: t.stage as Stage, avg: t.avg, seats: seats as number[] };
}

/**
 * The settings a table record is replayed on (B-58 AC 10): the current base settings (payouts, bounty structure) with
 * the recorded field size, players left, stage and average stack, and the stacks / bounties put back on their seats;
 * the button is the BTN's seat (HU: the SB's) and the hero seat the hero's.
 */
function tableSettings(fs: TournamentSettings, input: ReplayInput, table: TableInfo, stacks: number[], bounties?: number[]): TournamentSettings {
  const { n, node } = input;
  const s: TournamentSettings = {
    ...fs, stage: table.stage, avgStackBb: table.avg, playersLeft: input.playersLeft, stacks, buttonSeat: table.seats[n === 2 ? 0 : n - 3], heroSeat: table.seats[node.hero],
  };
  if (bounties) s.bounties = bounties;
  else delete s.bounties;
  return s;
}

/** Fingerprints of the replay settings per base settings object, by field size / stage / table / PKO. */
const replayPrints = new WeakMap<TournamentSettings, Map<string, string>>();

/**
 * Cheap pass for the report (no game is built): how many of `records` have valid replay inputs, and how many of those
 * were played with another tournament structure than `base` (the fingerprint of the replay's settings: one settings
 * derivation per settings and field size / stage / table / PKO, not per record or answer). A record counted here can
 * still fail in replaySpot (the current settings reject its game): "Drill lại" counts it as skipped.
 */
export function replayCounts(base: TournamentSettings, records: readonly DrillRecord[]): { n: number; changed: number } {
  let prints = replayPrints.get(base);
  if (!prints) replayPrints.set(base, prints = new Map());
  let n = 0, changed = 0;
  for (const r of records) {
    const input = inputOf(r);
    if (!input) continue;
    n++;
    const played = parse(r).s.tourney;
    if (typeof played !== 'string') continue;
    const c = input.config;
    const k = `${input.fieldSize}|${c.stage}|${c.tableSize}|${c.pko}|${input.table ? 't' : ''}`;
    let now = prints.get(k);
    // drillSettings only adds seats / stacks / bounties to drillStageSettings: the same fingerprint as replaySpot's. A
    // table record keeps the base settings' structure (tableSettings changes no fingerprinted field).
    if (now === undefined) {
      const fs = withFieldSize(base, input.fieldSize);
      prints.set(k, now = tourneyPrint(input.table ? fs : drillStageSettings(fs, c)));
    }
    if (played !== now) changed++;
  }
  return { n, changed };
}

/**
 * Rebuilds a record's spot on the current settings `base`, or null when its inputs are invalid (inputOf) or the
 * settings reject the game. Field size and players left are the recorded ones; payouts and the bounty structure come
 * from `base`. The game's ante is the recorded one.
 */
export function replaySpot(base: TournamentSettings, r: DrillRecord): ReplayItem | null {
  const input = inputOf(r);
  if (!input) return null;
  const { n, stacks, node, bounties, mode, table } = input;
  // A record without the event's table size (older than R-2): the current settings' size when it seats the hand.
  const config = input.noTs && base.tableSize >= n ? { ...input.config, tableSize: base.tableSize } : input.config;
  const pko = config.pko;
  // The settings take stacks by seat and the game lists them in action order: a table record by its seats, a random
  // one by the drill's seat order (toSeatOrder's default: button = seat 1, as drillSettings).
  const order = table?.seats.map((x) => x - 1);
  const bySeat = toSeatOrder(stacks, order);
  const bountiesBySeat = bounties && toSeatOrder(bounties, order);
  const fs = withFieldSize(base, input.fieldSize);
  const settings = table ? tableSettings(fs, input, table, bySeat, bountiesBySeat) : drillSettings(fs, config, bySeat, bountiesBySeat, input.playersLeft);
  const sg = gameFromSettings(settings, { mode, stackSource: 'settings', uniformBb: settings.stacks![0], pko });
  if (sg.errors.length) return null;
  const game = { ...sg.game, ante: { ...input.ante } };
  if (pko && !game.bounty) return null; // the current settings cannot carry bounties
  const { s } = parse(r);
  // The satellite unit / "% một ghế" only make sense when the rebuilt game is still a satellite (code-review B-58).
  const sat = settings.eventType === 'satellite' ? satOf(r) : undefined;
  const spot: DrillSpot = {
    settings, game, stage: r.stage, nodeType: node.action, candidates: [node], labels: positionLabels(n), pool: poolInBuyIns(settings),
    ...(table ? { table: { ...table, seats: table.seats.slice() } } : {}),
    ...(sat === undefined ? {} : { sat }),
  };
  return {
    spot, cls: input.cls, ...(typeof s.hard === 'boolean' ? { hard: s.hard } : {}),
    ...(typeof s.tourney === 'string' ? { changed: s.tourney !== tourneyPrint(settings) } : {}),
    ...(isObject(s.rng) ? { rng: true as const } : {}),
  };
}

/**
 * Replay items grouped by game (gameKey), groups in order of their first item, items in order within a group: the
 * worker solves each group once and reports all of its nodes (perf T-A F-3: mistakes from one ICM solve are separate
 * worst-list entries and were each solved again).
 */
export const replayGroups = (items: readonly ReplayItem[]): ReplayItem[][] => [...groupBy(items, (it) => gameKey(it.spot.game)).values()];
