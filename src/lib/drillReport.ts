// Session report v1 (T-4) and "Drill lại" replay spots: pure, read from the saved decision records. Lazy chunk
// (SessionReport.tsx), not in the DrillTab chunk.
//
// sessionReport: header (start, decisions, minutes), the session's DrillStats and breakdowns by stage / node type /
// position / effective-stack depth (without "Drill lại" replays, which are a selection of past mistakes: QA T-A P-5;
// they get their own stats line), by level (replays as their own group), and the worst mistakes (Inaccuracy or worse,
// by EV lost, deduped by spot, replays included).
// replaySpot: rebuilds a record's spot (stacks, positions, bounty counts, ante, field size, players left) on the CURRENT
// tournament settings (payouts, bounty share / progressive part), so EVs can differ from when it was played; `changed`
// flags a record whose tournament fingerprint (drill.ts tourneyPrint) differs from the current one (QA T-A P-4).
// replayGroups: replay items grouped by game, one worker solve per group (perf T-A F-3).
import {
  DRILL_STAGES, DRILL_STAGE_LABELS, drillSettings, DrillConfig, DrillGrade, DrillNodeType, DrillRecord, DrillSpot, DrillStage,
  drillStats, DrillStats, MAX_BB, MIN_BB, NODE_LABELS, playWord, tourneyPrint,
} from './drill';
import { HAND_BY_LABEL } from './hands';
import { isInt, isNum, isObject } from './num';
import { gameFromSettings, gameKey, PfMode, positionLabels, seatOrder } from './pushfoldMulti';
import { effectiveStack, poolInBuyIns, StudyNode } from './study';
import { MAX_FIELD_SIZE, TABLE_SIZES, TableSize, TournamentSettings, withFieldSize } from './tournament';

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
  /** Worst mistakes (Inaccuracy or worse), EV lost desc then oldest first, one per spot, at most worstN. */
  worst: DrillRecord[];
}

/** Effective-stack buckets (upper-inclusive): 7 → ≤ 7bb, 7.5 → 7–10bb, 10 → 7–10bb. */
export const DEPTH_BUCKETS: { key: string; max: number }[] = [
  { key: '≤ 7bb', max: 7 }, { key: '7–10bb', max: 10 }, { key: '10–15bb', max: 15 }, { key: '15–20bb', max: Infinity },
];
export const depthBucket = (eff: number): string => (Number.isFinite(eff) ? DEPTH_BUCKETS.find((b) => eff <= b.max)!.key : UNKNOWN);

const POSITION_ORDER = ['UTG', 'UTG+1', 'UTG+2', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'];
export const LEVEL_GROUPS: { key: string; label: string }[] = [
  { key: '1', label: 'Cấp 1' }, { key: '2', label: 'Cấp 2' }, { key: 'custom', label: 'Tự chọn' }, { key: 'replay', label: 'Drill lại' },
  { key: 'unknown', label: UNKNOWN },
];

type Spot = Record<string, unknown>;
const spotOf = (r: DrillRecord): Spot => (isObject(r.spot) ? r.spot as unknown as Spot : {});

/** The spot's seat count, stacks and node when they are well formed, else null. */
function spotNode(r: DrillRecord): { n: number; stacks: number[]; node: StudyNode } | null {
  const s = spotOf(r);
  const n = s.n, hero = s.hero, opener = s.opener, stacks = s.stacks;
  if (!isInt(n) || n < 2 || n > 9 || !isInt(hero) || !isInt(opener) || hero < 0 || hero >= n || opener < 0 || opener > hero) return null;
  if (r.node === 'open' ? opener !== hero || hero >= n - 1 : opener === hero) return null;
  if (!Array.isArray(stacks) || stacks.length !== n || !stacks.every((x) => isNum(x) && x > 0)) return null;
  return { n, stacks: stacks as number[], node: { action: r.node, hero, opener } };
}

/** Position label of the hero ("BTN") or "Không rõ". */
export function positionOf(r: DrillRecord): string {
  const x = spotNode(r);
  return x ? positionLabels(x.n)[x.node.hero] : UNKNOWN;
}

/** Effective stack of the decision (bb) or NaN. */
export function effectiveOf(r: DrillRecord): number {
  const x = spotNode(r);
  return x ? effectiveStack(x.stacks, x.node) : NaN;
}

/** Level group key of a record: '1' / '2' / 'custom' (Tự chọn) / 'replay' / 'unknown' (older records). */
export function levelGroupOf(r: DrillRecord): string {
  const s = spotOf(r);
  if (s.replay === true) return 'replay';
  if (s.level === 1 || s.level === 2) return String(s.level);
  if (s.level === null) return 'custom';
  return 'unknown';
}

const MISTAKES: DrillGrade[] = ['inaccuracy', 'mistake', 'blunder'];

/** Dedupe key of a mistake: hand, node, hero, opener, stacks, bounties. */
const spotKey = (r: DrillRecord): string => {
  const s = spotOf(r);
  return JSON.stringify([r.hand, r.node, s.hero, s.opener, s.stacks, s.bounties ?? null]);
};

function groups(rows: readonly DrillRecord[], keys: readonly { key: string; label: string }[], f: (r: DrillRecord) => string): ReportGroup[] {
  const by = new Map<string, DrillRecord[]>();
  for (const r of rows) {
    const k = f(r);
    const g = by.get(k);
    if (g) g.push(r); else by.set(k, [r]);
  }
  return keys.filter((k) => by.has(k.key)).map((k) => ({ ...k, stats: drillStats(by.get(k.key)!) }));
}

const asKeys = (xs: readonly string[]) => xs.map((key) => ({ key, label: key }));

/** The report of a session's records (any order). */
export function sessionReport(records: readonly DrillRecord[], worstN = 10): SessionReport {
  let start: string | null = null, end: string | null = null;
  for (const r of records) {
    if (start === null || r.created_at < start) start = r.created_at;
    if (end === null || r.created_at > end) end = r.created_at;
  }
  const ms = start && end ? Date.parse(end) - Date.parse(start) : 0;
  const worst: DrillRecord[] = [];
  const seen = new Set<string>();
  const sorted = records.filter((r) => MISTAKES.includes(r.grade))
    .sort((a, b) => b.ev_loss_bb - a.ev_loss_bb || (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0));
  for (const r of sorted) {
    if (worst.length >= worstN) break;
    const k = spotKey(r);
    if (!seen.has(k)) { seen.add(k); worst.push(r); }
  }
  const played = records.filter((r) => spotOf(r).replay !== true);
  const replays = records.length - played.length;
  return {
    n: records.length, start, end, minutes: Number.isFinite(ms) && ms > 0 ? Math.round(ms / 60000) : 0,
    stats: drillStats(played),
    replay: replays ? drillStats(records.filter((r) => spotOf(r).replay === true)) : null,
    byStage: groups(played, DRILL_STAGES.map((key) => ({ key, label: DRILL_STAGE_LABELS[key] })), (r) => r.stage),
    byNode: groups(played, (['open', 'call'] as DrillNodeType[]).map((key) => ({ key, label: NODE_LABELS[key] })), (r) => r.node),
    byPosition: groups(played, asKeys([...POSITION_ORDER, UNKNOWN]), positionOf),
    byDepth: groups(played, asKeys([...DEPTH_BUCKETS.map((b) => b.key), UNKNOWN]), (r) => depthBucket(effectiveOf(r))),
    byLevel: groups(records, LEVEL_GROUPS, levelGroupOf),
    worst,
  };
}

/** "Open shove" / "Call vs CO shove" of a record (positions when the spot is well formed). */
export function situationText(r: DrillRecord): string {
  const x = spotNode(r);
  if (r.node === 'open') return 'Open shove';
  return x ? `Call vs ${positionLabels(x.n)[x.node.opener]} shove` : 'Call vs shove';
}

/** The better action of a mistake: the other one ("fold" when the user played, else shove / call). */
export const betterAction = (r: Pick<DrillRecord, 'action' | 'node'>): string => (r.action === 'fold' ? playWord(r.node) : 'fold');

// ---------------------------------------------------------------------------------------------
// Replay ("Drill lại")
// ---------------------------------------------------------------------------------------------

/**
 * A rebuilt spot to drill again: the spot with its one candidate node, the recorded hand class and hard flag; `changed`:
 * the tournament structure (payouts, paid places, event type, bounty structure) differs from when it was played
 * (absent: unknown, record older than the fingerprint).
 */
export interface ReplayItem { spot: DrillSpot; cls: number; hard?: boolean; changed?: boolean }

const okAnte = (a: unknown): a is DrillSpot['game']['ante'] => isObject(a) && (a.type === 'bb' || a.type === 'classic' || a.type === 'none')
  && isNum(a.amount) && a.amount >= 0;

/**
 * Rebuilds a record's spot on the current settings `base`, or null when the summary is invalid (seats outside 2..9,
 * stacks outside MIN_BB..MAX_BB or not one per seat, hero / opener out of range, bounties not one per seat, unknown
 * hand, mode not chipEV / icm, bad ante or a game the settings reject). Field size and players left are the recorded
 * ones; payouts and the bounty structure come from `base`. The game's ante is the recorded one.
 */
export function replaySpot(base: TournamentSettings, r: DrillRecord): ReplayItem | null {
  const x = spotNode(r);
  const s = spotOf(r);
  const cls = HAND_BY_LABEL.get(r.hand)?.index;
  if (!x || cls === undefined || !DRILL_STAGES.includes(r.stage as DrillStage)) return null;
  const { n, stacks, node } = x;
  if (!stacks.every((v) => v >= MIN_BB && v <= MAX_BB)) return null;
  const mode = s.mode as PfMode;
  if (mode !== 'chipEV' && mode !== 'icm') return null;
  if (!okAnte(s.ante)) return null;
  const bounties = s.bounties;
  if (bounties !== undefined && (!Array.isArray(bounties) || bounties.length !== n || !bounties.every((b) => isNum(b) && b >= 1))) return null;
  if (!isInt(s.fieldSize) || s.fieldSize > MAX_FIELD_SIZE || !isInt(s.playersLeft) || s.playersLeft < n || s.playersLeft > s.fieldSize) return null;
  const tableSize = [...TABLE_SIZES].sort((a, b) => a - b).find((t) => t >= n) as TableSize | undefined;
  if (!tableSize) return null;
  const pko = bounties !== undefined;
  const config: DrillConfig = {
    stage: r.stage, tableSize, minBb: MIN_BB, maxBb: MAX_BB, stacks: 'random', nodes: [node.action], pko, model: mode, hardShare: 0,
  };
  // drillSettings takes stacks by seat (button = seat 1) and the game lists them in action order: invert seatOrder.
  const bySeat = new Array<number>(n);
  const bountiesBySeat = pko ? new Array<number>(n) : undefined;
  seatOrder(n, 0).forEach((seat, p) => {
    bySeat[seat] = stacks[p];
    if (bountiesBySeat) bountiesBySeat[seat] = (bounties as number[])[p];
  });
  const settings = drillSettings(withFieldSize(base, s.fieldSize), config, bySeat, bountiesBySeat, s.playersLeft);
  const sg = gameFromSettings(settings, { mode, stackSource: 'settings', uniformBb: bySeat[0], pko });
  if (sg.errors.length) return null;
  const game = { ...sg.game, ante: { ...s.ante } };
  if (pko && !game.bounty) return null; // the current settings cannot carry bounties
  const spot: DrillSpot = {
    settings, game, stage: r.stage, nodeType: node.action, candidates: [node], labels: positionLabels(n), pool: poolInBuyIns(settings),
  };
  return {
    spot, cls, ...(typeof s.hard === 'boolean' ? { hard: s.hard } : {}),
    ...(typeof s.tourney === 'string' ? { changed: s.tourney !== tourneyPrint(settings) } : {}),
  };
}

/**
 * Replay items grouped by game (gameKey), groups in order of their first item, items in order within a group: the
 * worker solves each group once and reports all of its nodes (perf T-A F-3: mistakes from one ICM solve are separate
 * worst-list entries and were each solved again).
 */
export function replayGroups(items: readonly ReplayItem[]): ReplayItem[][] {
  const by = new Map<string, ReplayItem[]>();
  for (const it of items) {
    const k = gameKey(it.spot.game);
    const g = by.get(k);
    if (g) g.push(it); else by.set(k, [it]);
  }
  return [...by.values()];
}
