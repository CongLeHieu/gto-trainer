// The player's own tournament hands in the training plan (T-8b): the scored decisions of "Soi hand" kept in the account
// (supabase/schema.sql hand_decisions) or in this browser, and where they lose most. Only what is listed here is kept: no
// opponent, no file. Pure; loading and saving in components/realHandsRun.ts.
import { cardToString } from './cards';
import { DrillGrade, GRADES, groupBy, isGood, RECORD_MAX_BB } from './drill';
import { depthBucket } from './drillReport';
import { HAND_BY_LABEL, HAND_CLASSES } from './hands';
import { type HhResult, type HhScore, type HhSituation, SITUATION_LABELS } from './hhAnalysis';
import { FEW_N, GROUP_KEYS, groupKey, groupLabel, type LeakDir, LEAK_MIN_MISTAKES, PFD_BANDS, pfdDir } from './leaks';
import { isInt, isNum, isObject } from './num';
import type { PfAction } from './preflop';

const ACTS: readonly PfAction[] = ['fold', 'call', 'raise', 'allin'];
/** Preflop solutions under the drill's shortest stacks: a group of their own, which no drill deals yet. */
export const SHORT_BAND = '10–13bb';

export interface RealDecision {
  /** Number of the hand at its site, and which preflop decision of it (0 first): one row per decision, however often it is imported. */
  hand_no: string;
  seq: number;
  /** When it was played, the header's clock read as UTC (it only orders the hands); null: the file does not say. */
  played_at: string | null;
  src: 'pushfold' | 'preflop';
  kind: HhSituation;
  band: string;
  hand: string;
  action: PfAction;
  best: PfAction;
  grade: DrillGrade;
  ev_loss_bb: number;
  /** What it was scored with. */
  model: 'chip' | 'bounty' | 'icm';
  spot: { position: string; players: number; stack: number; cards: string; act: string; bestAct: string; tournament: string };
  /** When it was (last) imported. */
  created_at: string;
}

const round = (x: number) => Math.round(Math.min(RECORD_MAX_BB, Math.max(0, x)) * 1000) / 1000;
const nearestBand = (bb: number) => PFD_BANDS.reduce((a, b) => (Math.min(...b.stacks.map((s) => Math.abs(s - bb))) < Math.min(...a.stacks.map((s) => Math.abs(s - bb))) ? b : a)).key;

/** "2024/03/11 22:00:01 ET" → ISO (read as UTC), or null. */
export function playedAt(date: string | null): string | null {
  const m = /^(\d{4})[/-](\d\d?)[/-](\d\d?)\s+(\d\d?):(\d\d):(\d\d)/.exec(date ?? '');
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** The scored decisions of an import, as kept. */
export function realDecisions(results: readonly HhResult[], at = new Date()): RealDecision[] {
  const seq = new Map<string, number>();
  return results.flatMap(({ hand, spot, plan, result }): RealDecision[] => {
    const i = seq.get(hand.handId) ?? 0;
    seq.set(hand.handId, i + 1);
    if (plan.model === null || 'model' in result) return [];
    const r: HhScore = result, short = plan.model === 'preflop' && plan.ownOnly;
    return [{
      hand_no: hand.handId, seq: i, played_at: playedAt(hand.date), src: plan.model, kind: plan.situation,
      band: plan.model === 'pushfold' ? depthBucket(spot.effStackBb) : short ? SHORT_BAND : nearestBand(spot.effStackBb),
      hand: HAND_CLASSES[plan.cls].label, action: plan.model === 'preflop' ? plan.action : plan.action === 'fold' ? 'fold' : plan.node.action === 'open' ? 'allin' : 'call',
      best: r.bestAction, grade: r.grade, ev_loss_bb: round(r.lossBb), model: r.icm ? 'icm' : r.bounty ? 'bounty' : 'chip',
      spot: { position: spot.position, players: spot.players, stack: round(spot.stackBb), cards: spot.heroCards.map(cardToString).join(' '), act: r.chosen, bestAct: r.best, tournament: hand.tournamentId },
      created_at: at.toISOString(),
    }];
  });
}

const okText = (x: unknown, max = 60): x is string => typeof x === 'string' && x.length <= max;
const okDate = (x: unknown) => typeof x === 'string' && !Number.isNaN(Date.parse(x));
const BANDS: ReadonlySet<string> = new Set([...GROUP_KEYS].map((k) => k.split('|')[2]).concat(SHORT_BAND));
/** A stored decision (untrusted) or null when malformed. */
export function readRealDecision(x: unknown): RealDecision | null {
  if (!isObject(x) || !isObject(x.spot)) return null;
  const s = x.spot, has = (xs: readonly unknown[], v: unknown) => xs.includes(v);
  const ok = okText(x.hand_no) && isInt(x.seq) && x.seq >= 0 && (x.played_at === null || okDate(x.played_at)) && okDate(x.created_at)
    && has(['pushfold', 'preflop'], x.src) && typeof x.kind === 'string' && has(Object.keys(SITUATION_LABELS), x.kind) && typeof x.band === 'string' && BANDS.has(x.band)
    && typeof x.hand === 'string' && HAND_BY_LABEL.has(x.hand) && has(ACTS, x.action) && has(ACTS, x.best) && has(GRADES, x.grade)
    && isNum(x.ev_loss_bb) && x.ev_loss_bb >= 0 && x.ev_loss_bb <= RECORD_MAX_BB && has(['chip', 'bounty', 'icm'], x.model)
    && isNum(s.stack) && isInt(s.players) && [s.position, s.cards, s.act, s.bestAct, s.tournament].every((t) => okText(t));
  return ok ? (x as unknown as RealDecision) : null;
}
/** A stored list (untrusted). */
export const readRealHands = (x: unknown): RealDecision[] => (Array.isArray(x) ? x.map(readRealDecision).filter((r): r is RealDecision => r !== null) : []);

export const REAL_LOCAL_KEY = 'gto.realHands:anon';
/** Decisions read for the plan, and kept in the browser signed out: the latest played. */
export const REAL_MAX = 1000;
/** Decisions kept per user in the DB; mirrored in supabase/schema.sql (hand_decisions_trim, "offset 5000"). */
export const REAL_DB_KEEP = 5000;

const when = (r: RealDecision) => r.played_at ?? r.created_at;
const idOf = (r: RealDecision) => `${r.hand_no}|${r.seq}`;
/** `rows` with `more`, latest played first; a decision imported again counts once, as scored last. */
export function joinReal(rows: readonly RealDecision[], more: readonly RealDecision[], max = REAL_MAX): RealDecision[] {
  const by = new Map(rows.map((r) => [idOf(r), r]));
  for (const r of more) by.set(idOf(r), r);
  return [...by.values()].sort((a, b) => Date.parse(when(b)) - Date.parse(when(a))).slice(0, max);
}

export interface RealLeak {
  key: string;
  label: string;
  n: number;
  mistakes: number;
  /** EV lost (bb, each decision capped) and its share of all the EV lost in real hands. */
  lost: number;
  share: number;
  dir: LeakDir | null;
  /** The drill group to practise it with (leaks.ts GROUP_KEYS); null: none. */
  group: string | null;
  few: boolean;
}
/** The most one decision counts (bb), as in the drills. */
const LOSS_CAP_BB = 3;
/** Real hands come slowly: a leak may be named from fewer decisions than in the drills, and says it has little data. */
const REAL_MIN_N = 5;
const capped = (r: RealDecision) => Math.min(LOSS_CAP_BB, r.ev_loss_bb);
const total = (rows: readonly RealDecision[]) => rows.reduce((s, r) => s + capped(r), 0);
/** What went wrong; null: a good decision. */
export const realDir = (r: Pick<RealDecision, 'action' | 'best' | 'grade'>): LeakDir | null => (isGood(r.grade) ? null : pfdDir(r.action, r.best));

/** Push/fold groups are the drill's node types; the hand review names them as the preflop ones. */
const groupOf = (r: RealDecision): string => groupKey({ src: r.src, kind: r.src === 'pushfold' ? (r.kind === 'rfi' ? 'open' : 'call') : r.kind, band: r.band });

/** Where the player loses most in real hands, by all the EV lost there: how often a spot comes up is in the hands themselves. */
export function realLeaks(rows: readonly RealDecision[]): RealLeak[] {
  const all = total(rows);
  return [...groupBy(rows, groupOf)].flatMap(([key, g]): RealLeak[] => {
    const bad = g.filter((r) => !isGood(r.grade));
    if (g.length < REAL_MIN_N || bad.length < LEAK_MIN_MISTAKES) return [];
    const lost = total(bad), { src, band } = g[0], kind = key.split('|')[1];
    const dirs = [...groupBy(bad, (r) => realDir(r) ?? '')].map(([d, x]) => [d, total(x)] as const).sort((a, b) => b[1] - a[1]);
    return [{
      key, label: groupLabel(src, kind, band), n: g.length, mistakes: bad.length, lost, share: all ? total(g) / all : 0,
      dir: dirs[0][0] && dirs[0][1] >= (2 / 3) * lost ? (dirs[0][0] as LeakDir) : null, group: GROUP_KEYS.has(key) ? key : null, few: g.length < FEW_N,
    }];
  }).sort((a, b) => b.lost - a.lost || a.key.localeCompare(b.key));
}

/** The costliest mistakes. */
export const realWorst = (rows: readonly RealDecision[], max = 5): RealDecision[] => rows.filter((r) => !isGood(r.grade)).sort((a, b) => b.ev_loss_bb - a.ev_loss_bb).slice(0, max);
