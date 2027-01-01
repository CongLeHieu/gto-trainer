// History of the preflop drill 15–60bb (B-45b): the decision record, its validation (local history and DB rows are
// untrusted), the history / session report aggregates and "Drill lại" (a mistake rebuilt as a node to drill again).
// Pure module (no UI imports). Table: supabase/schema.sql preflop_decisions (own table: the push/fold drill's
// drill_decisions holds shove / call / fold decisions with a stack per seat).
//
// Replay: the table size, ante, open size, stack and node are the recorded ones, so a chipEV replay is graded on the same
// solution. An ICM one takes the stage, payouts and field from the current settings; `changed` says when they differ.
import { DrillGrade, drillStats, DrillStats, GRADES, keyedStats, RECORD_MAX_BB, recentSessions, SessionGroup, tourneyPrint, worstMistakes } from './drill';
import { DrillLevel, LEVELS } from './drillLevel';
import { PFD_KINDS, PFD_STACKS, PfdModel, PfdScore } from './drillPreflop';
import type { PfdRng } from './drillPreflopLevel';
import { POSITION_ORDER, positionLabels } from './chips';
import { HAND_BY_LABEL, HAND_CLASSES } from './hands';
import { fmtBb } from './format';
import { isInt, isNum, isObject } from './num';
import { unevenSeats, unevenSettings } from './unevenStacks';
import { SEAT_MIN_STACK, type PfAction } from './preflop';
import { callNode, isCallKind, isCallVsJam, isLimpKind, isOpenerHero, PreflopNode, PreflopNodeKind, responderOf } from './preflopStudy';
import { Ante, ANTE_MAX, AnteType, hasBounty, TABLE_SIZES, TableSize, TournamentSettings, withTableSize } from './tournament';

/** Compact spot stored with a decision (jsonb). Seats in action order. */
export interface PfdSpotSummary {
  n: number;
  hero: number;
  opener: number;
  /** Absent: the hero (as PreflopNode). */
  responder?: number;
  /** The seat that called the open (the nodes after a cold call). */
  caller?: number;
  ante: Ante;
  openBb: number;
  /** Exercise "Stack lệch": every seat's stack and, when they counted, bounty (action order); `stack_bb` is then the nearest grid stack. */
  stacks?: number[];
  bounties?: number[];
  /** The SB could limp (settings `open.sb`); absent: raise or fold. */
  sbLimp?: true;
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
  /** ICM and bounties: fingerprint of the tournament situation it was graded in (icmPrint). */
  icm?: string;
  /** The daily plan's drill it was played in (lib/dailyPlan.ts planTag). */
  drill?: string;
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
  /** Exercise "Stack lệch": the table (action order). */
  table?: { stacks: readonly number[]; bounties: readonly number[] | null };
  score: PfdScore;
  level: DrillLevel | null;
  replay?: boolean;
  rng?: PfdRng;
  timeout?: boolean;
  tb?: number | null;
  ms?: number;
  drill?: string;
}

export function pfdDecision(x: PfdRecordInput, at = new Date()): PfdDecision {
  const { node, settings: s, score, table } = x;
  return {
    session_id: x.sessionId, node: node.kind, stack_bb: x.stackBb, model: x.model, hand: HAND_CLASSES[x.cls].label,
    action: x.actions[score.chosen], best: x.actions[score.best], grade: score.grade, ev_loss_bb: round6(score.lossBb), stake_bb: round6(score.stakeBb),
    spot: {
      n: table?.stacks.length ?? s.tableSize, hero: node.hero, opener: node.opener, ...(node.responder === undefined ? {} : { responder: node.responder }), ...(node.caller === undefined ? {} : { caller: node.caller }),
      ante: { ...s.ante }, openBb: s.open.openBb, ...(table ? { stacks: table.stacks.slice(), ...(table.bounties ? { bounties: table.bounties.slice() } : {}) } : {}), ...(s.open.sb === 'limpRaise' ? { sbLimp: true as const } : {}), title: x.title, act: x.labels[score.chosen], bestAct: x.labels[score.best], hard: x.hard,
      ...(x.replay ? { replay: true as const } : { level: x.level }),
      ...(x.rng ? { rng: x.rng } : {}), ...(x.timeout ? { timeout: true as const } : {}), ...(x.tb ? { tb: x.tb } : {}), ...(x.ms === undefined ? {} : { ms: x.ms }),
      ...(x.model === 'icm' || table?.bounties ? { icm: icmPrint(s) } : {}), ...(x.drill ? { drill: x.drill } : {}),
    },
    created_at: at.toISOString(),
  };
}

/** The recorded node when its seats fit the kind and the table, else null. */
function nodeOf(kind: PreflopNodeKind, s: Record<string, unknown>): PreflopNode | null {
  const { n, hero, opener, responder, caller } = s;
  if (!(TABLE_SIZES.includes(n as TableSize) || (s.stacks !== undefined && isInt(n) && n >= 3 && n <= 9)) || !isInt(hero) || !isInt(opener) || (responder !== undefined && !isInt(responder))) return null;
  const node: PreflopNode = { kind, hero, opener, ...(responder === undefined ? {} : { responder }) };
  if (isCallKind(kind)) {
    if (!isInt(caller) || !isInt(responder) || !(opener >= 0 && opener < caller && caller < responder && responder < (n as number))) return null;
    const at = callNode(kind, opener, caller, responder);
    return at.hero === hero ? at : null;
  }
  if (opener < 0 || opener > (n as number) - 2 || isOpenerHero(kind) !== (hero === opener)) return null;
  const j = responderOf(node);
  if (kind === 'rfi') return node;
  if (isLimpKind(kind) && (opener !== (n as number) - 2 || s.sbLimp !== true)) return null;
  return j > opener && j < (n as number) && (isOpenerHero(kind) || j === hero) ? node : null;
}

const okText = (x: unknown): x is string => typeof x === 'string' && x.length <= 80;
const okAnte = (a: unknown): a is Ante => isObject(a) && ANTE_TYPES.includes(a.type as AnteType) && isNum(a.amount) && a.amount >= 0
  && a.amount <= ANTE_MAX[a.type as AnteType];
const okSeats = (x: unknown, n: unknown, lo: number): boolean => x === undefined || (Array.isArray(x) && x.length === n && x.every((v) => isNum(v) && v >= lo && v <= RECORD_MAX_BB));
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
    && okSeats(s.stacks, s.n, SEAT_MIN_STACK) && okSeats(s.bounties, s.n, 0) && okText(s.title) && okText(s.act) && okText(s.bestAct);
  return ok ? (x as unknown as PfdDecision) : null;
}

/** Decisions kept in the browser signed out, and loaded from the account signed in (the newest ones). */
export const PFD_HISTORY_MAX = 500;
/** localStorage key of a player's level state ('' signed out). */
export const pfdLevelKey = (uid: string): string => `gto.pfDrillLevel:${uid || 'anon'}`;
/** localStorage key of the signed-out history. */
export const PFD_LOCAL_KEY = 'gto.pfDrillHistory:anon';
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

export interface PfdGroup { key: string; label: string; stats: DrillStats }

const KIND_GROUPS = PFD_KINDS.map(([key, label]) => ({ key, label }));
const STACK_GROUPS = PFD_STACKS.map((s) => ({ key: String(s), label: `${s}bb` }));
const POSITION_GROUPS = POSITION_ORDER.map((key) => ({ key, label: key }));
const LEVEL_GROUPS = [...LEVELS.map((l) => ({ key: String(l), label: `Cấp ${l}` })), { key: 'custom', label: 'Tự chọn' }];

const isReplay = (r: PfdDecision) => r.spot.replay === true;
const covers = ({ stacks, hero, opener, responder }: PfdSpotSummary): boolean => !!stacks && stacks[hero] >= stacks[hero === opener ? responder ?? hero : opener];
/** "23bb, stack lệch" or "25bb", and the model: the tail of a decision in the tables. */
export const pfdTail = ({ node, stack_bb, spot, model }: PfdDecision): string =>
  `${spot.stacks ? `${fmtBb(spot.stacks[spot.hero])}bb, stack lệch` : `${fmtBb(stack_bb)}bb`} · ${model === 'icm' ? 'ICM' : 'chipEV'}${spot.bounties && isCallVsJam(node) && covers(spot) ? ' + bounty' : ''}`;
export const heroLabel = (r: PfdDecision): string => positionLabels(r.spot.n)[r.spot.hero];

/** The last `max` sessions (newest first) and the accuracy by node kind over all of `rows` (any order). */
export const pfdHistory = (rows: readonly PfdDecision[], max = 5): { sessions: SessionGroup[]; byKind: PfdGroup[] } => (
  { sessions: recentSessions(rows, max), byKind: keyedStats(rows, KIND_GROUPS, (r) => r.node) });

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

export const pfdSpotKey = (r: PfdDecision): string => [r.node, r.stack_bb, r.model, r.hand, r.spot.n, r.spot.hero, r.spot.opener, r.spot.responder ?? '', ...(r.spot.caller === undefined ? [] : [r.spot.caller]),
  ...(r.spot.sbLimp && (r.model === 'icm' || r.spot.opener === r.spot.n - 2) ? ['limp'] : []), ...(r.spot.stacks ? [r.spot.stacks.join(','), r.spot.bounties?.join(',') ?? ''] : [])].join('|'); // the SB's own sub-game depends on his limp

/** The report of one session's decisions (any order). */
export function pfdReport(rows: readonly PfdDecision[], worstN = 10): PfdReport {
  const at = rows.map((r) => r.created_at).sort();
  const ms = at.length ? Date.parse(at[at.length - 1]) - Date.parse(at[0]) : 0;
  const played = rows.filter((r) => !isReplay(r)), replays = rows.filter(isReplay);
  return {
    n: rows.length, start: at[0] ?? null, minutes: ms > 0 ? Math.round(ms / 60000) : 0,
    stats: drillStats(played), replay: replays.length ? drillStats(replays) : null,
    byKind: keyedStats(played, KIND_GROUPS, (r) => r.node), byPosition: keyedStats(played, POSITION_GROUPS, heroLabel),
    byStack: keyedStats(played, STACK_GROUPS, (r) => String(r.stack_bb)), byLevel: keyedStats(played, LEVEL_GROUPS, (r) => String(r.spot.level ?? 'custom')),
    worst: worstMistakes(rows, pfdSpotKey, worstN),
  };
}

// ---------------------------------------------------------------------------------------------
// Replay ("Drill lại")
// ---------------------------------------------------------------------------------------------

/** A mistake to drill again. `changed`: an ICM hand whose payouts / stage / field are no longer the settings'. `card`: replayed for the daily plan. */
export interface PfdReplay { settings: TournamentSettings; node: PreflopNode; stackBb: number; model: PfdModel; cls: number; hard: boolean; rng: boolean; changed: boolean; card?: string; /** Stack lệch: `settings` holds the table. */ uneven?: { bounty: boolean } }

/** The replay of a decision on the current settings `base` (records are validated on load: always rebuilds). */
export function pfdReplay(base: TournamentSettings, r: PfdDecision): PfdReplay {
  const s = r.spot;
  const sized = (s.stacks ? unevenSeats(base) === s.n || !TABLE_SIZES.includes(s.n as TableSize) : base.tableSize === s.n) ? base : withTableSize(base, s.n as TableSize);
  const t = s.stacks ? unevenSettings(sized, s.stacks, s.bounties) : sized, prints = r.model === 'icm' || !!s.bounties;
  return {
    ...(s.stacks ? { uneven: { bounty: !!s.bounties } } : {}),
    settings: { ...t, ante: { ...s.ante }, open: { openBb: s.openBb, sb: s.sbLimp === true ? 'limpRaise' : 'raiseOnly' } }, node: nodeOf(r.node, s as unknown as Record<string, unknown>)!,
    stackBb: r.stack_bb, model: r.model, cls: HAND_BY_LABEL.get(r.hand)!.index, hard: s.hard === true, rng: s.rng !== undefined,
    changed: prints && (s.icm !== icmPrint(t) || (!!s.bounties && !hasBounty(t.eventType))),
  };
}

/**
 * Study, on settings `now`, shows the solution a hand of `then` was graded on (same table, ante, open; ICM: situation). The
 * SB's limp only counts for the pots he opens, and with ICM (it moves the fold values of the openers before him; QA B-46 R-2).
 */
export const sameSolution = (then: TournamentSettings, now: TournamentSettings, model: PfdModel, node: Pick<PreflopNode, 'opener'>): boolean => then === now || (
  then.tableSize === now.tableSize && then.ante.type === now.ante.type && then.ante.amount === now.ante.amount && then.open.openBb === now.open.openBb
  && (then.open.sb === now.open.sb || (model === 'chipEV' && node.opener !== then.tableSize - 2))
  && (model === 'chipEV' || icmPrint(then) === icmPrint(now)));
