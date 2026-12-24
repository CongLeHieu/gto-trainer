// History of the preflop drill 15–60bb (B-45b): the decision record, its validation (local history and DB rows are
// untrusted), the history / session report aggregates and "Drill lại" (a mistake rebuilt as a node to drill again).
// Pure module (no UI imports). Table: supabase/schema.sql preflop_decisions (own table: the push/fold drill's
// drill_decisions holds shove / call / fold decisions with a stack per seat).
//
// Replay: the table size, ante, open size, stack and node are the recorded ones, so a chipEV replay is graded on the same
// solution. An ICM one takes the stage, payouts and field from the current settings; `changed` says when they differ.
import { DrillGrade, drillStats, DrillStatRow, DrillStats, GRADES, groupBy, isGood, keyedStats, RECORD_MAX_BB, tourneyPrint } from './drill';
import { DrillLevel, LEVELS } from './drillLevel';
import { PFD_KINDS, PFD_STACKS, PfdModel, PfdScore } from './drillPreflop';
import type { PfdRng } from './drillPreflopLevel';
import { positionLabels } from './chips';
import { HAND_BY_LABEL, HAND_CLASSES } from './hands';
import { isInt, isNum, isObject } from './num';
import type { PfAction } from './preflop';
import { isOpenerHero, PreflopNode, PreflopNodeKind, responderOf } from './preflopStudy';
import { EV_TIE_BB } from './study';
import { Ante, ANTE_MAX, AnteType, TABLE_SIZES, TableSize, TournamentSettings, withTableSize } from './tournament';

/** Compact spot stored with a decision (jsonb). Seats in action order. */
export interface PfdSpotSummary {
  n: number;
  hero: number;
  opener: number;
  /** Absent: the hero (as PreflopNode). */
  responder?: number;
  ante: Ante;
  openBb: number;
  /** "BB vs UTG 4-bet 17.5bb", and the labels of the chosen and of the best action ("3-bet 6bb"). */
  title: string;
  act: string;
  bestAct: string;
  hard: boolean;
  /** Level the hand was dealt at, null = Tự chọn. Absent on replays. */
  level?: DrillLevel | null;
  replay?: true;
  rng?: PfdRng;
  timeout?: true;
  /** Timebank (s) and decision time (ms). */
  tb?: number;
  ms?: number;
  /** ICM only: fingerprint of the tournament situation it was graded in (icmPrint). */
  icm?: string;
}

/** One saved decision (the preflop_decisions row without user). */
export interface PfdDecision {
  id?: number;
  session_id: string;
  node: PreflopNodeKind;
  stack_bb: number;
  model: PfdModel;
  hand: string;
  action: PfAction;
  best: PfAction;
  grade: DrillGrade;
  ev_loss_bb: number;
  stake_bb: number;
  spot: PfdSpotSummary;
  created_at: string;
}

const ACTIONS: readonly PfAction[] = ['fold', 'call', 'raise', 'allin'];
const KINDS: readonly PreflopNodeKind[] = PFD_KINDS.map(([k]) => k);
const ANTE_TYPES = Object.keys(ANTE_MAX) as AnteType[];
const MODELS: readonly PfdModel[] = ['chipEV', 'icm'];

/**
 * What an ICM grade depends on besides the node: payouts / event (tourneyPrint), stage, field, players left and, with
 * other tables in play, their average stack (gameFromSettings builds the field from it).
 */
export const icmPrint = (s: TournamentSettings): string =>
  `${tourneyPrint(s)}|${s.stage}|${s.playersLeft}/${s.fieldSize}${s.playersLeft > s.tableSize ? `|${s.avgStackBb}` : ''}`;

const round6 = (x: number) => Math.round(Math.min(RECORD_MAX_BB, x) * 1e6) / 1e6;

export interface PfdRecordInput {
  sessionId: string;
  node: PreflopNode;
  stackBb: number;
  model: PfdModel;
  settings: TournamentSettings;
  cls: number;
  hard: boolean;
  actions: readonly PfAction[];
  /** The buttons' labels, by action. */
  labels: readonly string[];
  title: string;
  score: PfdScore;
  level: DrillLevel | null;
  replay?: boolean;
  rng?: PfdRng;
  timeout?: boolean;
  tb?: number | null;
  ms?: number;
}

export function pfdDecision(x: PfdRecordInput, at = new Date()): PfdDecision {
  const { node, settings: s, score } = x;
  return {
    session_id: x.sessionId, node: node.kind, stack_bb: x.stackBb, model: x.model, hand: HAND_CLASSES[x.cls].label,
    action: x.actions[score.chosen], best: x.actions[score.best], grade: score.grade, ev_loss_bb: round6(score.lossBb), stake_bb: round6(score.stakeBb),
    spot: {
      n: s.tableSize, hero: node.hero, opener: node.opener, ...(node.responder === undefined ? {} : { responder: node.responder }),
      ante: { ...s.ante }, openBb: s.open.openBb, title: x.title, act: x.labels[score.chosen], bestAct: x.labels[score.best], hard: x.hard,
      ...(x.replay ? { replay: true as const } : { level: x.level }),
      ...(x.rng ? { rng: x.rng } : {}), ...(x.timeout ? { timeout: true as const } : {}), ...(x.tb ? { tb: x.tb } : {}), ...(x.ms === undefined ? {} : { ms: x.ms }),
      ...(x.model === 'icm' ? { icm: icmPrint(s) } : {}),
    },
    created_at: at.toISOString(),
  };
}

/** The recorded node when its seats fit the kind and the table, else null. */
function nodeOf(kind: PreflopNodeKind, s: Record<string, unknown>): PreflopNode | null {
  const { n, hero, opener, responder } = s;
  if (!TABLE_SIZES.includes(n as TableSize) || !isInt(hero) || !isInt(opener) || (responder !== undefined && !isInt(responder))) return null;
  const node: PreflopNode = { kind, hero, opener, ...(responder === undefined ? {} : { responder }) };
  if (opener < 0 || opener > (n as number) - 2 || isOpenerHero(kind) !== (hero === opener)) return null;
  const j = responderOf(node);
  if (kind === 'rfi') return node;
  return j > opener && j < (n as number) && (isOpenerHero(kind) || j === hero) ? node : null;
}

const okText = (x: unknown): x is string => typeof x === 'string' && x.length <= 80;
const okAnte = (a: unknown): a is Ante => isObject(a) && ANTE_TYPES.includes(a.type as AnteType) && isNum(a.amount) && a.amount >= 0
  && a.amount <= ANTE_MAX[a.type as AnteType];
const okBb = (x: unknown): boolean => isNum(x) && x >= 0 && x <= RECORD_MAX_BB;

/** A stored decision (untrusted) or null when malformed or out of range. */
export function readPfdDecision(x: unknown): PfdDecision | null {
  if (!isObject(x) || !isObject(x.spot)) return null;
  const s = x.spot;
  const ok = typeof x.session_id === 'string' && typeof x.created_at === 'string' && KINDS.includes(x.node as PreflopNodeKind)
    && PFD_STACKS.includes(x.stack_bb as number) && MODELS.includes(x.model as PfdModel) && typeof x.hand === 'string' && HAND_BY_LABEL.has(x.hand)
    && ACTIONS.includes(x.action as PfAction) && ACTIONS.includes(x.best as PfAction) && GRADES.includes(x.grade as DrillGrade)
    && okBb(x.ev_loss_bb) && okBb(x.stake_bb)
    && nodeOf(x.node as PreflopNodeKind, s) !== null && okAnte(s.ante) && isNum(s.openBb) && s.openBb >= 2 && s.openBb <= 5
    && okText(s.title) && okText(s.act) && okText(s.bestAct);
  return ok ? (x as unknown as PfdDecision) : null;
}

/** Decisions kept in the browser signed out, and loaded from the account signed in (the newest ones). */
export const PFD_HISTORY_MAX = 500;
/** Decisions kept per user in the DB; mirrored in supabase/schema.sql (preflop_decisions_trim, "offset 4999"). */
export const PFD_DB_KEEP = 5000;

/** The stored local history, oldest first (malformed entries dropped). */
export function parsePfdHistory(raw: string | null): PfdDecision[] {
  try {
    const a: unknown = JSON.parse(raw ?? '[]');
    return Array.isArray(a) ? a.map(readPfdDecision).filter((r): r is PfdDecision => r !== null) : [];
  } catch {
    return [];
  }
}

/** `rows` plus the `own` ones it lacks, oldest first, the newest PFD_HISTORY_MAX (two tabs sharing the local history). */
export function joinPfdHistory(rows: readonly PfdDecision[], own: readonly PfdDecision[]): PfdDecision[] {
  const key = (r: PfdDecision) => `${r.session_id}|${r.created_at}`;
  const have = new Set(rows.map(key));
  return [...rows, ...own.filter((r) => !have.has(key(r)))].sort((a, b) => a.created_at.localeCompare(b.created_at)).slice(-PFD_HISTORY_MAX);
}

// ---------------------------------------------------------------------------------------------
// History and session report
// ---------------------------------------------------------------------------------------------

const statRow = (r: PfdDecision): DrillStatRow & { r: PfdDecision } => ({ grade: r.grade, ev_loss_bb: r.ev_loss_bb, stake_bb: r.stake_bb, ev_loss_icm: null, spot: r.spot, r });
export const pfdStats = (rows: readonly PfdDecision[]): DrillStats => drillStats(rows.map(statRow));

export interface PfdGroup { key: string; label: string; stats: DrillStats }
const grouped = (rows: readonly PfdDecision[], groups: readonly { key: string; label: string }[], key: (r: PfdDecision) => string): PfdGroup[] =>
  keyedStats(rows.map(statRow), groups, (x) => key(x.r));

const KIND_GROUPS = PFD_KINDS.map(([key, label]) => ({ key, label }));
const STACK_GROUPS = PFD_STACKS.map((s) => ({ key: String(s), label: `${s}bb` }));
const POSITION_GROUPS = ['UTG', 'UTG+1', 'UTG+2', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'].map((key) => ({ key, label: key }));
const LEVEL_GROUPS = [...LEVELS.map((l) => ({ key: String(l), label: `Cấp ${l}` })), { key: 'custom', label: 'Tự chọn' }];

const isReplay = (r: PfdDecision) => r.spot.replay === true;
export const heroLabel = (r: PfdDecision): string => positionLabels(r.spot.n)[r.spot.hero];

export interface PfdSession { id: string; start: string; stats: DrillStats }

/** The last `max` sessions (newest first) and the accuracy by node kind over all of `rows` (any order). */
export function pfdHistory(rows: readonly PfdDecision[], max = 5): { sessions: PfdSession[]; byKind: PfdGroup[] } {
  const sessions = [...groupBy(rows, (r) => r.session_id)].map(([id, g]) => {
    const at = g.map((r) => r.created_at).sort();
    return { id, start: at[0], last: at[at.length - 1], rows: g };
  }).sort((a, b) => b.last.localeCompare(a.last)).slice(0, max);
  return {
    sessions: sessions.map((g) => ({ id: g.id, start: g.start, stats: pfdStats(g.rows) })),
    byKind: grouped(rows, KIND_GROUPS, (r) => r.node),
  };
}

export interface PfdReport {
  n: number;
  start: string | null;
  minutes: number;
  /** Decisions that are not replays (a replay is a selection of past mistakes: own line, as the push/fold report). */
  stats: DrillStats;
  replay: DrillStats | null;
  byKind: PfdGroup[];
  byPosition: PfdGroup[];
  byStack: PfdGroup[];
  byLevel: PfdGroup[];
  /** Worst mistakes, EV lost first, one per spot and hand. */
  worst: PfdDecision[];
}

const spotKey = (r: PfdDecision): string => [r.node, r.stack_bb, r.model, r.hand, r.spot.n, r.spot.hero, r.spot.opener, r.spot.responder ?? ''].join('|');

/** The report of one session's decisions (any order). */
export function pfdReport(rows: readonly PfdDecision[], worstN = 10): PfdReport {
  const at = rows.map((r) => r.created_at).sort();
  const ms = at.length ? Date.parse(at[at.length - 1]) - Date.parse(at[0]) : 0;
  const played = rows.filter((r) => !isReplay(r)), replays = rows.filter(isReplay);
  const worst = new Map<string, PfdDecision>();
  for (const r of rows.filter((x) => !isGood(x.grade) && x.ev_loss_bb >= EV_TIE_BB).sort((a, b) => b.ev_loss_bb - a.ev_loss_bb || a.created_at.localeCompare(b.created_at))) {
    if (worst.size >= worstN) break;
    if (!worst.has(spotKey(r))) worst.set(spotKey(r), r);
  }
  return {
    n: rows.length, start: at[0] ?? null, minutes: ms > 0 ? Math.round(ms / 60000) : 0,
    stats: pfdStats(played), replay: replays.length ? pfdStats(replays) : null,
    byKind: grouped(played, KIND_GROUPS, (r) => r.node), byPosition: grouped(played, POSITION_GROUPS, heroLabel),
    byStack: grouped(played, STACK_GROUPS, (r) => String(r.stack_bb)), byLevel: grouped(played, LEVEL_GROUPS, (r) => String(r.spot.level ?? 'custom')),
    worst: [...worst.values()],
  };
}

// ---------------------------------------------------------------------------------------------
// Replay ("Drill lại")
// ---------------------------------------------------------------------------------------------

/** A mistake to drill again. `changed`: an ICM hand whose payouts / stage / field are no longer the settings'. */
export interface PfdReplay { settings: TournamentSettings; node: PreflopNode; stackBb: number; model: PfdModel; cls: number; hard: boolean; rng: boolean; changed: boolean }

/** The replay of a decision on the current settings `base` (records are validated on load: always rebuilds). */
export function pfdReplay(base: TournamentSettings, r: PfdDecision): PfdReplay {
  const s = r.spot;
  const t = base.tableSize === s.n ? base : withTableSize(base, s.n as TableSize);
  return {
    settings: { ...t, ante: { ...s.ante }, open: { ...t.open, openBb: s.openBb } }, node: nodeOf(r.node, s as unknown as Record<string, unknown>)!,
    stackBb: r.stack_bb, model: r.model, cls: HAND_BY_LABEL.get(r.hand)!.index, hard: s.hard === true, rng: s.rng !== undefined,
    changed: r.model === 'icm' && s.icm !== icmPrint(t),
  };
}

/** Study, on settings `now`, shows the solution a hand of `then` was graded on (same table, ante, open; ICM: situation). */
export const sameSolution = (then: TournamentSettings, now: TournamentSettings, model: PfdModel): boolean => then === now || (
  then.tableSize === now.tableSize && then.ante.type === now.ante.type && then.ante.amount === now.ante.amount && then.open.openBb === now.open.openBb
  && (model === 'chipEV' || icmPrint(then) === icmPrint(now)));
