// Tournament drills (B-6 / T-1): one short-stack push/fold decision per hand, generated from the tournament settings
// and a drill config, scored by EV loss against the solved spot.
//
// Flow: generateSpot (settings + config + PRNG → a game and candidate nodes) → the worker solves the game on the Study
// path (same cache and solver options, `drill` request) and returns the report of the first candidate node with a real
// decision (pickDrillNode) → dealHand (hero cards, weighted toward non-trivial hands) → the user answers →
// scoreDecision (EV loss, grade) → sessionStats / historySummary.
//
// Grades (EV loss in bb; ICM: bb-equivalent at the table's average chip value, as in the Study view):
//   Best        the chosen action has the higher EV (or both are equal)
//   Correct     loss < EV_TIE_BB (0.05bb: the EV-neutral band, solver noise) — or the solver plays the chosen action
//               ≥ MIXED_FREQ of the time (mixed hand) and the loss is below the Inaccuracy limit
//   Inaccuracy  loss < 0.30bb   (bubble: 0.15bb)
//   Mistake     loss < 1.00bb   (bubble: 0.50bb)
//   Blunder     loss ≥ 1.00bb   (bubble: 0.50bb)
// On the bubble every chip lost costs more prize money, so the limits are halved there (GRADE_LIMITS / BUBBLE_TIGHTEN).
//
// Session accuracy (0–100) is EV-weighted: 100 × (1 − Σ EV lost / Σ EV at stake), where the stake of a decision is
// |EV(play) − EV(fold)| (what the worst answer would lose). Trivial hands (big stake, answered right) count fully,
// coin-flip hands (tiny stake) barely count, so the score is not "% right".
import { HAND_CLASSES, classOf } from './hands';
import { gameFromSettings, MultiGame, PfMode, positionLabels } from './pushfoldMulti';
import { EV_TIE_BB, poolInBuyIns, StudyNode, StudyReport } from './study';
import {
  hasBounty, Stage, TABLE_SIZES, TableSize, TournamentSettings, withEventType, withStage, withTableSize,
} from './tournament';

const N = 169;

// ---------------------------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------------------------

/** Drill stages: each maps to the settings' stage preset (players left, average stack). */
export type DrillStage = 'early' | 'bubble' | 'itm' | 'finalTable';
export const DRILL_STAGES: DrillStage[] = ['early', 'bubble', 'itm', 'finalTable'];
export const DRILL_STAGE_LABELS: Record<DrillStage, string> = {
  early: 'Đầu giải (early)', bubble: 'Bubble', itm: 'ITM (vừa vào tiền)', finalTable: 'Bàn cuối (final table)',
};
export type DrillNodeType = 'open' | 'call';
export const NODE_LABELS: Record<DrillNodeType, string> = { open: 'Open shove (được fold tới)', call: 'Call vs shove' };
/** EV model: auto = chipEV early, ICM from the bubble on. */
export type DrillModel = 'auto' | 'chipEV' | 'icm';
/** Stacks: everyone the same random depth, or a random depth per seat. */
export type StackDist = 'equal' | 'random';

export interface DrillConfig {
  stage: DrillStage;
  tableSize: TableSize;
  /** Stack range in bb (each seat, or the common depth), MIN_BB..MAX_BB. */
  minBb: number;
  maxBb: number;
  stacks: StackDist;
  nodes: DrillNodeType[];
  /** PKO bounties (only with per-seat stacks: with equal stacks everyone covers everyone, QA B-3 P-2). */
  pko: boolean;
  model: DrillModel;
  /** Share of deals drawn from the non-trivial hands (0..1); the rest are uniformly random cards. */
  hardShare: number;
}

export const MIN_BB = 2;
export const MAX_BB = 20;
export const DEFAULT_HARD_SHARE = 0.6;

/** Drill stage of a settings stage (mid → early, near bubble / FT bubble → bubble). */
export function drillStageOf(s: Stage): DrillStage {
  if (s === 'nearBubble' || s === 'bubble' || s === 'ftBubble') return 'bubble';
  if (s === 'itm') return 'itm';
  if (s === 'finalTable') return 'finalTable';
  return 'early';
}

/**
 * Default config from the tournament settings (table size, stage, bounty event). PKO starts off in the early stage:
 * there a starting bounty is worth tens of bb next to a 5–15bb stack and nearly every hand shoves / calls (see
 * EARLY_PKO_NOTE), which makes poor drills.
 */
export function defaultDrillConfig(s: TournamentSettings): DrillConfig {
  const stage = drillStageOf(s.stage);
  return {
    stage, tableSize: TABLE_SIZES.includes(s.tableSize) ? s.tableSize : 8, minBb: 5, maxBb: 15,
    stacks: 'random', nodes: ['open', 'call'], pko: hasBounty(s.eventType) && stage !== 'early', model: 'auto', hardShare: DEFAULT_HARD_SHARE,
  };
}

export const EARLY_PKO_NOTE = 'Đầu giải PKO: một bounty khởi điểm đáng hàng chục bb so với stack 5–15bb, nên gần như mọi tay đều shove / call — ít quyết định khó.';

/** Vietnamese validation messages; empty = valid. */
export function drillConfigErrors(c: DrillConfig): string[] {
  const err: string[] = [];
  if (!DRILL_STAGES.includes(c.stage)) err.push('Giai đoạn không hợp lệ');
  if (!TABLE_SIZES.includes(c.tableSize)) err.push('Số ghế không hợp lệ');
  const okBb = (x: number) => Number.isFinite(x) && x >= MIN_BB && x <= MAX_BB;
  if (!okBb(c.minBb) || !okBb(c.maxBb)) err.push(`Stack phải trong khoảng ${MIN_BB}–${MAX_BB}bb`);
  else if (c.minBb > c.maxBb) err.push('Stack nhỏ nhất phải ≤ stack lớn nhất');
  if (!c.nodes.length || !c.nodes.every((x) => x === 'open' || x === 'call')) err.push('Chọn ít nhất một loại tình huống');
  if (!(c.hardShare >= 0 && c.hardShare <= 1)) err.push('Tỉ lệ tay khó phải từ 0 đến 100%');
  return err;
}

/** EV model actually used. */
export const drillMode = (c: Pick<DrillConfig, 'model' | 'stage'>): PfMode => (c.model === 'auto' ? (c.stage === 'early' ? 'chipEV' : 'icm') : c.model);
/** PKO actually used: needs per-seat stacks. */
export const drillPko = (c: Pick<DrillConfig, 'pko' | 'stacks'>): boolean => c.pko && c.stacks === 'random';

// ---------------------------------------------------------------------------------------------
// Spot generation
// ---------------------------------------------------------------------------------------------

/** Bounty (starting-bounty units) range per stage: bounties grow as players are knocked out (approximation). */
export const BOUNTY_RANGE: Record<DrillStage, [number, number]> = { early: [1, 1.5], bubble: [1, 2.5], itm: [1, 3], finalTable: [1.5, 5] };

export interface DrillSpot {
  /** Settings the spot was built from (stage preset, table size, per-seat stacks / bounties). */
  settings: TournamentSettings;
  game: MultiGame;
  stage: DrillStage;
  nodeType: DrillNodeType;
  /** Candidate nodes in random order; the worker takes the first with a real decision (pickDrillNode). */
  candidates: StudyNode[];
  labels: string[];
  /** Prize pool in buy-ins (ICM units → buy-ins). */
  pool: number;
}

const pick = <T>(a: readonly T[], rand: () => number): T => a[Math.min(a.length - 1, Math.floor(rand() * a.length))];
const roundTo = (x: number, step: number) => Math.round(x / step) * step;
function shuffle<T>(a: T[], rand: () => number): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Stacks per seat in bb. Equal: one depth, a whole bb in [min, max] (few distinct games → worker cache hits). Random:
 * each seat uniform in [min, max], rounded to 0.5bb.
 */
export function drawStacks(c: Pick<DrillConfig, 'minBb' | 'maxBb' | 'stacks' | 'tableSize'>, rand: () => number): number[] {
  if (c.stacks === 'equal') {
    const lo = Math.ceil(c.minBb), hi = Math.floor(c.maxBb);
    const v = hi >= lo ? lo + Math.floor(rand() * (hi - lo + 1)) : c.minBb;
    return new Array<number>(c.tableSize).fill(v);
  }
  return Array.from({ length: c.tableSize }, () => Math.min(c.maxBb, Math.max(c.minBb, roundTo(c.minBb + rand() * (c.maxBb - c.minBb), 0.5))));
}

/** Every node of a type for n seats: open = UTG..SB; call = every (opener, hero) with the opener first. */
export function nodesOf(n: number, type: DrillNodeType): StudyNode[] {
  if (type === 'open') return Array.from({ length: n - 1 }, (_, h) => ({ action: 'open', hero: h, opener: h }));
  const out: StudyNode[] = [];
  for (let hero = 1; hero < n; hero++) for (let k = 0; k < hero; k++) out.push({ action: 'call', hero, opener: k });
  return out;
}

/** Settings of a drill spot: table size, bounty event, stage preset, then the drawn stacks / bounties (button = seat 1). */
export function drillSettings(base: TournamentSettings, c: DrillConfig, stacks: number[], bounties?: number[]): TournamentSettings {
  let s = withTableSize(base, c.tableSize);
  if (drillPko(c) && !hasBounty(s.eventType)) s = withEventType(s, 'pko');
  s = withStage(s, c.stage);
  const out: TournamentSettings = { ...s, stacks, buttonSeat: 1, heroSeat: 1 };
  if (bounties && hasBounty(out.eventType)) out.bounties = bounties;
  else delete out.bounties;
  return out;
}

/**
 * A drill spot from the settings and the config (throws the Vietnamese errors of an invalid config / game). The node
 * type is drawn among the enabled ones; candidates are every node of that type in random order.
 */
export function generateSpot(base: TournamentSettings, c: DrillConfig, rand: () => number = Math.random): DrillSpot {
  const errs = drillConfigErrors(c);
  if (errs.length) throw new Error(errs[0]);
  const stacks = drawStacks(c, rand);
  const pko = drillPko(c);
  const [blo, bhi] = BOUNTY_RANGE[c.stage];
  const bounties = pko ? stacks.map(() => roundTo(blo + rand() * (bhi - blo), 0.25)) : undefined;
  const settings = drillSettings(base, c, stacks, bounties);
  const mode = drillMode(c);
  const sg = gameFromSettings(settings, { mode, stackSource: 'settings', uniformBb: stacks[0], pko });
  if (sg.errors.length) throw new Error(sg.errors[0]);
  const n = sg.game.stacks.length;
  const nodeType = pick(c.nodes, rand);
  return {
    settings, game: sg.game, stage: c.stage, nodeType, candidates: shuffle(nodesOf(n, nodeType), rand),
    labels: positionLabels(n), pool: poolInBuyIns(settings),
  };
}

/** A node worth drilling: reached at equilibrium (not rare) and a real decision (not a forced call). */
export const drillableNode = (r: Pick<StudyReport, 'rare' | 'forced'>): boolean => !r.rare && !r.forced;

/** The first drillable report of the candidates (lazily computed), or null when none is. */
export function pickDrillNode<R extends Pick<StudyReport, 'rare' | 'forced'>>(candidates: StudyNode[], report: (n: StudyNode) => R): R | null {
  for (const node of candidates) {
    const r = report(node);
    if (drillableNode(r)) return r;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Dealing
// ---------------------------------------------------------------------------------------------

/** |EV(play) − EV(fold)| up to this (bb; ICM bb-equivalent) = a non-trivial hand. */
export const HARD_BB = 0.5;

/** Shown action of a class: true = play (shove / call); ties count as their solver majority. */
const playsShown = (r: Pick<StudyReport, 'band' | 'freq'>, h: number) => (r.band[h] === 'tie' ? r.freq[h] >= 0.5 : r.band[h] === 'play');

/**
 * Non-trivial classes: near the EV-neutral line (|diff| ≤ HARD_BB) or on the boundary of the shown strategy (a grid
 * neighbour takes the other action).
 */
export function hardClasses(r: Pick<StudyReport, 'diffBb' | 'band' | 'freq'>): number[] {
  const out: number[] = [];
  for (let h = 0; h < N; h++) {
    if (Number.isFinite(r.diffBb[h]) && Math.abs(r.diffBb[h]) <= HARD_BB) { out.push(h); continue; }
    const row = Math.floor(h / 13), col = h % 13, me = playsShown(r, h);
    let edge = false;
    for (let dr = -1; dr <= 1 && !edge; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        const rr = row + dr, cc = col + dc;
        if ((dr || dc) && rr >= 0 && rr < 13 && cc >= 0 && cc < 13 && playsShown(r, rr * 13 + cc) !== me) { edge = true; break; }
      }
    }
    if (edge) out.push(h);
  }
  return out;
}

export interface DealtHand {
  cards: [number, number];
  cls: number;
  /** Drawn from the non-trivial classes. */
  hard: boolean;
}

/**
 * Hero cards: with probability `share` a class from hardClasses (weighted by combos) and one of its combos, else two
 * uniformly random cards.
 */
export function dealHand(r: Pick<StudyReport, 'diffBb' | 'band' | 'freq'>, share: number, rand: () => number = Math.random): DealtHand {
  const hard = hardClasses(r);
  if (hard.length && rand() < share) {
    const total = hard.reduce((a, h) => a + HAND_CLASSES[h].combos.length, 0);
    let x = rand() * total;
    let cls = hard[hard.length - 1];
    for (const h of hard) {
      x -= HAND_CLASSES[h].combos.length;
      if (x < 0) { cls = h; break; }
    }
    const combos = HAND_CLASSES[cls].combos;
    const [a, b] = pick(combos, rand);
    return { cards: rand() < 0.5 ? [a, b] : [b, a], cls, hard: true };
  }
  const a = Math.floor(rand() * 52);
  let b: number;
  do b = Math.floor(rand() * 52); while (b === a);
  return { cards: [a, b], cls: classOf(a, b), hard: false };
}

// ---------------------------------------------------------------------------------------------
// Scoring
// ---------------------------------------------------------------------------------------------

export type DrillAction = 'play' | 'fold';
export type DrillGrade = 'best' | 'correct' | 'inaccuracy' | 'mistake' | 'blunder';
export const GRADES: DrillGrade[] = ['best', 'correct', 'inaccuracy', 'mistake', 'blunder'];
export const GRADE_LABELS: Record<DrillGrade, string> = {
  best: 'Best', correct: 'Correct', inaccuracy: 'Inaccuracy', mistake: 'Mistake', blunder: 'Blunder',
};
/** Upper EV-loss limits (bb) of Inaccuracy and Mistake; Blunder above. */
export const GRADE_LIMITS = { inaccuracy: 0.3, mistake: 1 } as const;
/** Bubble: limits × this (every chip lost costs more prize money). */
export const BUBBLE_TIGHTEN = 0.5;
/** A mixed hand: the solver plays the chosen action at least this often. */
export const MIXED_FREQ = 0.25;

export const gradeLimits = (stage: DrillStage) => {
  const f = stage === 'bubble' ? BUBBLE_TIGHTEN : 1;
  return { correct: EV_TIE_BB, inaccuracy: GRADE_LIMITS.inaccuracy * f, mistake: GRADE_LIMITS.mistake * f };
};

export interface DrillScore {
  action: DrillAction;
  best: DrillAction;
  /** EV of each action (payoff units: chipEV final stack in bb; ICM share of the prize pool). */
  evPlay: number;
  evFold: number;
  /** Frequency of the chosen action in the solver's strategy. */
  freqChosen: number;
  /** EV loss in bb (ICM: bb-equivalent at the table's average chip value) and the EV at stake |EV(play) − EV(fold)|. */
  lossBb: number;
  stakeBb: number;
  /** ICM: EV loss as share of the prize pool (0..1), % of the pool and buy-ins; null in chipEV. */
  lossShare: number | null;
  lossPct: number | null;
  lossBuyIns: number | null;
  grade: DrillGrade;
}

/** Grade of an EV loss (bb) at a stage, `freqChosen` = how often the solver takes the chosen action. */
export function gradeOf(lossBb: number, freqChosen: number, stage: DrillStage): DrillGrade {
  const lim = gradeLimits(stage);
  if (!(lossBb > 1e-9)) return 'best';
  if (lossBb < lim.correct || (freqChosen >= MIXED_FREQ && lossBb < lim.inaccuracy)) return 'correct';
  if (lossBb < lim.inaccuracy) return 'inaccuracy';
  if (lossBb < lim.mistake) return 'mistake';
  return 'blunder';
}

/** Scores an answer for class `cls` at the report's node. `pool`: prize pool in buy-ins (ICM units → buy-ins). */
export function scoreDecision(
  r: Pick<StudyReport, 'evAction' | 'evFold' | 'freq' | 'chipValue' | 'mode'>, cls: number, action: DrillAction, stage: DrillStage, pool: number,
): DrillScore {
  const evPlay = r.evAction[cls], evFold = r.evFold[cls];
  if (!Number.isFinite(evPlay) || !Number.isFinite(evFold)) throw new Error('Tình huống không có EV cho tay này');
  const best: DrillAction = evPlay >= evFold ? 'play' : 'fold';
  const loss = Math.max(0, best === action ? 0 : Math.abs(evPlay - evFold));
  const lossBb = loss / r.chipValue;
  const stakeBb = Math.abs(evPlay - evFold) / r.chipValue;
  const freqChosen = action === 'play' ? r.freq[cls] : 1 - r.freq[cls];
  const icm = r.mode === 'icm';
  return {
    action, best, evPlay, evFold, freqChosen, lossBb, stakeBb,
    lossShare: icm ? loss : null, lossPct: icm ? loss * 100 : null, lossBuyIns: icm ? loss * pool : null,
    grade: gradeOf(lossBb, freqChosen, stage),
  };
}

// ---------------------------------------------------------------------------------------------
// Records, session and history aggregates
// ---------------------------------------------------------------------------------------------

/** Compact spot summary stored with each decision (jsonb). Positions in action order. */
export interface DrillSpotSummary {
  n: number;
  stacks: number[];
  hero: number;
  opener: number;
  mode: PfMode;
  ante: MultiGame['ante'];
  bounties?: number[];
  playersLeft: number;
  fieldSize: number;
}

/** One saved decision (the drill_decisions row without id / user). ev_loss_icm: share of the prize pool (0..1). */
export interface DrillRecord {
  session_id: string;
  stage: DrillStage;
  node: DrillNodeType;
  hand: string;
  action: 'shove' | 'call' | 'fold';
  grade: DrillGrade;
  ev_loss_bb: number;
  stake_bb: number;
  ev_loss_icm: number | null;
  spot: DrillSpotSummary;
  created_at: string;
}

/** Action word of a node: shove (open) / call. */
export const playWord = (node: DrillNodeType): 'shove' | 'call' => (node === 'open' ? 'shove' : 'call');

const round6 = (x: number) => Math.round(x * 1e6) / 1e6;

/** The record of a scored decision. */
export function drillRecord(
  spot: Pick<DrillSpot, 'settings' | 'game' | 'stage'>, node: StudyNode, cls: number, s: DrillScore, sessionId: string, at = new Date(),
): DrillRecord {
  const g = spot.game;
  return {
    session_id: sessionId, stage: spot.stage, node: node.action, hand: HAND_CLASSES[cls].label,
    action: s.action === 'fold' ? 'fold' : playWord(node.action), grade: s.grade,
    ev_loss_bb: round6(s.lossBb), stake_bb: round6(s.stakeBb), ev_loss_icm: s.lossShare === null ? null : s.lossShare,
    spot: {
      n: g.stacks.length, stacks: g.stacks.slice(), hero: node.hero, opener: node.opener, mode: g.mode, ante: { ...g.ante },
      ...(g.bounty ? { bounties: g.bounty.units.slice() } : {}), playersLeft: spot.settings.playersLeft, fieldSize: spot.settings.fieldSize,
    },
    created_at: at.toISOString(),
  };
}

/** The fields the aggregates read. */
export type DrillStatRow = Pick<DrillRecord, 'grade' | 'ev_loss_bb' | 'stake_bb' | 'ev_loss_icm'>;

export interface DrillStats {
  n: number;
  counts: Record<DrillGrade, number>;
  /** Σ EV lost and Σ EV at stake (bb; ICM decisions bb-equivalent). */
  lossBb: number;
  stakeBb: number;
  /** EV-weighted accuracy 0–100 (100 with nothing at stake). */
  accuracy: number;
  /** bb lost per 100 decisions. */
  bbPer100: number;
  /** ICM decisions: their count and Σ EV lost as share of the prize pool. */
  icmN: number;
  lossShare: number;
}

/** Aggregates of a list of decisions (session or history group). */
export function drillStats(rows: readonly DrillStatRow[]): DrillStats {
  const counts = Object.fromEntries(GRADES.map((g) => [g, 0])) as Record<DrillGrade, number>;
  let lossBb = 0, stakeBb = 0, icmN = 0, lossShare = 0;
  for (const r of rows) {
    if (r.grade in counts) counts[r.grade]++;
    lossBb += r.ev_loss_bb;
    stakeBb += r.stake_bb;
    if (r.ev_loss_icm !== null && Number.isFinite(r.ev_loss_icm)) { icmN++; lossShare += r.ev_loss_icm; }
  }
  const n = rows.length;
  const accuracy = stakeBb > 0 ? Math.max(0, Math.min(100, 100 * (1 - lossBb / stakeBb))) : 100;
  return { n, counts, lossBb, stakeBb, accuracy, bbPer100: n ? (lossBb / n) * 100 : 0, icmN, lossShare };
}

export interface HistoryGroup<K extends string = string> { key: K; stats: DrillStats }
export interface SessionGroup { id: string; start: string; stats: DrillStats }
export interface DrillHistory {
  sessions: SessionGroup[];
  byStage: HistoryGroup<DrillStage>[];
  byNode: HistoryGroup<DrillNodeType>[];
  total: DrillStats;
}

/** History summary: the last `maxSessions` sessions (newest first), accuracy by stage and by node type. */
export function historySummary(rows: readonly (DrillStatRow & Pick<DrillRecord, 'session_id' | 'stage' | 'node' | 'created_at'>)[], maxSessions = 5): DrillHistory {
  const bySession = new Map<string, typeof rows[number][]>();
  for (const r of rows) {
    const list = bySession.get(r.session_id);
    if (list) list.push(r);
    else bySession.set(r.session_id, [r]);
  }
  const sessions = [...bySession.entries()]
    .map(([id, list]) => ({ id, start: list.reduce((a, r) => (r.created_at < a ? r.created_at : a), list[0].created_at), last: list.reduce((a, r) => (r.created_at > a ? r.created_at : a), ''), stats: drillStats(list) }))
    .sort((a, b) => (a.last < b.last ? 1 : a.last > b.last ? -1 : 0))
    .slice(0, maxSessions)
    .map(({ id, start, stats }) => ({ id, start, stats }));
  const group = <K extends string>(keys: readonly K[], f: (r: typeof rows[number]) => string): HistoryGroup<K>[] =>
    keys.map((key) => ({ key, stats: drillStats(rows.filter((r) => f(r) === key)) })).filter((g) => g.stats.n > 0);
  return {
    sessions, byStage: group(DRILL_STAGES, (r) => r.stage), byNode: group(['open', 'call'] as const, (r) => r.node), total: drillStats(rows),
  };
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const isFiniteNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

/** A stored record (local history, untrusted JSON) or null when malformed. */
export function readRecord(x: unknown): DrillRecord | null {
  if (!isObj(x)) return null;
  const ok = typeof x.session_id === 'string' && DRILL_STAGES.includes(x.stage as DrillStage) && (x.node === 'open' || x.node === 'call')
    && typeof x.hand === 'string' && ['shove', 'call', 'fold'].includes(x.action as string) && GRADES.includes(x.grade as DrillGrade)
    && isFiniteNum(x.ev_loss_bb) && x.ev_loss_bb >= 0 && isFiniteNum(x.stake_bb) && x.stake_bb >= 0
    && (x.ev_loss_icm === null || (isFiniteNum(x.ev_loss_icm) && x.ev_loss_icm >= 0)) && typeof x.created_at === 'string' && isObj(x.spot);
  return ok ? (x as unknown as DrillRecord) : null;
}

/** Local history (signed out): at most this many decisions are kept (newest). */
export const LOCAL_HISTORY_MAX = 500;

/** Parses the local history JSON (malformed entries dropped). */
export function parseLocalHistory(raw: string | null): DrillRecord[] {
  if (!raw) return [];
  try {
    const a: unknown = JSON.parse(raw);
    return Array.isArray(a) ? a.map(readRecord).filter((r): r is DrillRecord => r !== null) : [];
  } catch {
    return [];
  }
}

/** Local history with one more decision, capped to the newest LOCAL_HISTORY_MAX. */
export const appendLocalHistory = (list: DrillRecord[], r: DrillRecord): DrillRecord[] => [...list, r].slice(-LOCAL_HISTORY_MAX);

// ---------------------------------------------------------------------------------------------
// Explanation ("why")
// ---------------------------------------------------------------------------------------------

const pctText = (x: number, d = 1) => `${(x * 100).toFixed(d)}%`;
const bbText = (x: number) => String(Number(x.toFixed(2)));

/**
 * Short reasons for the feedback card (Vietnamese): equity vs break-even (call), fold equity and equity when called
 * (shove), ICM pressure (bubble factor / risk premium of the hero's confrontations), bounty coverage. `bountyBb`: value
 * of a 1× bounty in bb (bountyBb(settings)), null without bounties.
 */
export function explainDecision(
  r: Pick<StudyReport, 'node' | 'labels' | 'stacks' | 'equity' | 'pCalled' | 'breakEven' | 'mode' | 'bf' | 'diffBb'>,
  cls: number, bounties: number[] | null, bountyBb: number | null,
): string[] {
  const out: string[] = [];
  const { node, labels, stacks } = r;
  const hero = labels[node.hero];
  const eq = r.equity[cls];
  if (node.action === 'call') {
    if (Number.isFinite(r.breakEven) && Number.isFinite(eq)) {
      out.push(`Equity của tay này vs range shove của ${labels[node.opener]}: ${pctText(eq)}; cần ≈ ${pctText(r.breakEven)} để call có lời${r.mode === 'icm' ? ' (theo ICM)' : ' (pot odds)'} → ${eq >= r.breakEven ? 'đủ' : 'không đủ'}.`);
    }
  } else if (r.pCalled) {
    const pc = r.pCalled[cls];
    out.push(`Shove: các người sau fold ${pctText(1 - pc)} (ăn blind + ante ngay); bị call ${pctText(pc)}${Number.isFinite(eq) ? `, khi đó equity ≈ ${pctText(eq)}` : ''}.`);
  }
  if (r.mode === 'icm' && r.bf.length) {
    const worst = r.bf.reduce((a, b) => (b.bf > a.bf ? b : a));
    if (Number.isFinite(worst.bf)) {
      out.push(`ICM: bubble factor của ${hero} vs ${labels[worst.vs]} ≈ ${worst.bf >= 1e4 ? '∞' : worst.bf.toFixed(2)} (cần thêm ≈ ${pctText(worst.rp)} equity so với chipEV khi không có tiền chết) — thua all-in mất nhiều $ hơn thắng được, nên ${node.action === 'call' ? 'call' : 'shove'} chặt hơn chipEV.`);
    }
  }
  if (bounties && bountyBb !== null) {
    const vs = node.action === 'call' ? [node.opener] : Array.from({ length: stacks.length - 1 - node.hero }, (_, i) => node.hero + 1 + i);
    const covered = vs.filter((j) => stacks[node.hero] >= stacks[j]);
    if (covered.length) {
      const best = covered.reduce((a, j) => (bounties[j] > bounties[a] ? j : a), covered[0]);
      out.push(`Bounty: ${hero} cover ${covered.map((j) => labels[j]).join(', ')} — thắng all-in và loại họ được thêm bounty (vd. ${labels[best]} ${bounties[best]}× ≈ ${bbText(bounties[best] * bountyBb)}bb), nên chơi rộng hơn.`);
    } else {
      out.push(`Bounty: ${hero} bị cover nên không lấy được bounty; đối thủ call rộng hơn vì bounty trên đầu ${hero}.`);
    }
  }
  const d = r.diffBb[cls];
  if (Number.isFinite(d) && Math.abs(d) < EV_TIE_BB) out.push(`Tay này gần như hoà EV (|chênh lệch| < ${EV_TIE_BB}bb): cả hai hành động đều chấp nhận được.`);
  return out;
}
