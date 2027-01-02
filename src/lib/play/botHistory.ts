// The player's graded decisions against the bots (T-11e): the record kept in the account (supabase/schema.sql bot_decisions) or in this
// browser, and what the training plan reads from it. Pure; loading and saving in components/botHistoryRun.ts.
import { cardToString, SUIT_SYMBOLS } from '../cards';
import { positionLabels } from '../chips';
import { DrillGrade, GRADES, groupBy, isGood, RECORD_MAX_BB, roundBb } from '../drill';
import { FEW_N, LEAK_MIN_MISTAKES, LEAK_MIN_N, LeakDir } from '../leaks';
import { HAND_BY_LABEL, HAND_CLASSES, classOf } from '../hands';
import { isNum, isObject } from '../num';
import type { CalledPot } from '../preflop';
import type { ActionKind } from '../postflop/postflop';
import { BOTS, BotId } from './bots';
import type { PlayDecision, PlayStreet, PlayView } from './playHand';
import { FLOP_SET_ID } from './flopSetId';
import { bestOf, mainGrade } from './review';
import { PLAY_SPOTS } from './spots';

export type BotPot = Exclude<CalledPot, 'fourBetPot'>;
export const BOT_POT_LABELS: Record<BotPot, string> = { srp: 'single raised pot (SRP)', threeBetPot: 'pot 3-bet', limpPot: 'pot limp', isoPot: 'pot limp, raise' };
const STREETS: readonly PlayStreet[] = ['preflop', 'flop', 'turn', 'river'];
const ACTS: readonly ActionKind[] = ['fold', 'check', 'call', 'bet', 'raise', 'allin'];

export interface BotSpotSummary {
  /** PlaySpot id ("btn40"), and the real stack (the mini-tournament plays any). */
  spot: string;
  stack: number;
  /** "BTN", "SB". */
  seat: string;
  /** The pot after the flop; absent before it. */
  pot?: BotPot;
  board: string;
  cards: string;
  act: string;
  bestAct: string;
  /** What the hand was dealt from, to play it again; absent for the unnamed opponent and the match. */
  again?: Again;
  /** How the hand ended, with what the graded decisions alone do not show; absent in older rows. */
  end?: HandEnd;
}
/** `asked`: all the decisions of the player. `net`: chips won or lost (bb). `board`: every card that came. */
export interface HandEnd { asked: number; net: number; board: string }
/** `seen`: the flops left out when this one was drawn. `set`: the flops shipped then (another set has other boards). */
export interface Again { seed: number; opens: boolean; pot: BotPot; seen: number[]; set: string }
export const setTag = FLOP_SET_ID.slice(0, 8);
const readAgain = (x: unknown): boolean => isObject(x) && isNum(x.seed) && typeof x.opens === 'boolean' && Object.keys(BOT_POT_LABELS).includes(x.pot as string) && okText(x.set)
  && Array.isArray(x.seen) && x.seen.length <= 40 && x.seen.every((i) => Number.isInteger(i) && i >= 0 && i < 100);
/** One graded decision (the bot_decisions row without user). `grade` and `ev_loss_bb`: against the best exploit when the bot's weakness was known. */
export interface BotDecision {
  id?: number;
  /** One id per hand. */
  hand_id: string;
  street: PlayStreet;
  /** A bet or raise had to be answered (before the flop: a raise, not the blinds). */
  facing: boolean;
  /** The opponent; 'hidden': the unnamed one, graded against the solver. */
  bot: BotId | 'hidden';
  hand: string;
  action: ActionKind;
  best: ActionKind;
  grade: DrillGrade;
  ev_loss_bb: number;
  pot_bb: number;
  spot: BotSpotSummary;
  created_at: string;
}

const raised = (d: PlayDecision) => ['raise', 'allin'].includes(d.options[d.chosen].kind);
/** The pot the preflop actions led to. */
export function potOf(log: readonly PlayDecision[]): BotPot {
  const pre = log.filter((d) => d.street === 'preflop'), raises = pre.filter(raised).length;
  return pre[0]?.options[pre[0].chosen].kind === 'call' ? (raises ? 'isoPot' : 'limpPot') : raises > 1 ? 'threeBetPot' : 'srp';
}
const CARDS: Record<PlayStreet, number> = { preflop: 0, flop: 3, turn: 4, river: 5 };

/** The graded decisions of a finished hand. `hidden`: the opponent's type was not known, so only the solver's grade is fair. */
export function handDecisions(v: PlayView, handId: string, hidden: boolean, at = new Date(), again?: Again): BotDecision[] {
  const text = (cards: readonly number[]) => cards.map(cardToString).join(' ');
  const pot = potOf(v.log), end: HandEnd | undefined = v.result ? { asked: v.log.filter((d) => d.who === 'hero').length, net: Math.round(100 * v.result.net) / 100, board: text(v.board) } : undefined;
  return v.log.flatMap((d, i): BotDecision[] => {
    const g = d.who !== 'hero' ? null : hidden ? d : mainGrade(v.opponent, d);
    if (!g?.grade || !g.loss) return [];
    const best = g.best ?? bestOf(g.loss);
    return [{
      hand_id: handId, street: d.street, facing: d.street === 'preflop' ? v.log.slice(0, i).some(raised) : d.options.some((o) => o.kind === 'fold'), bot: hidden ? 'hidden' : v.opponent.id, hand: HAND_CLASSES[classOf(...v.hero.cards)].label,
      action: d.options[d.chosen].kind, best: d.options[best].kind, grade: g.grade, ev_loss_bb: roundBb(g.loss[d.chosen]), pot_bb: roundBb(d.pot),
      spot: {
        spot: v.spot.id, stack: roundBb(v.spot.stackBb), seat: positionLabels(v.spot.players ?? 9)[v.hero.seat], ...(d.street === 'preflop' ? {} : { pot }),
        board: text(v.board.slice(0, CARDS[d.street])), cards: text(v.hero.cards), act: d.options[d.chosen].label, bestAct: d.options[best].label,
        ...(again && !hidden ? { again } : {}), ...(end ? { end } : {}),
      },
      created_at: at.toISOString(),
    }];
  });
}

const okText = (x: unknown, max = 40): x is string => typeof x === 'string' && x.length <= max;
const readEnd = (x: unknown): boolean => isObject(x) && Number.isInteger(x.asked) && isNum(x.net) && Math.abs(x.net) <= RECORD_MAX_BB && okText(x.board);
const okBb = (x: unknown): boolean => isNum(x) && x >= 0 && x <= RECORD_MAX_BB;
/** A stored decision (untrusted) or null when malformed. */
export function readBotDecision(x: unknown): BotDecision | null {
  if (!isObject(x) || !isObject(x.spot)) return null;
  const s = x.spot, has = (xs: readonly unknown[], v: unknown) => xs.includes(v);
  const ok = okText(x.hand_id) && typeof x.created_at === 'string' && !Number.isNaN(Date.parse(x.created_at)) && has(STREETS, x.street) && typeof x.facing === 'boolean'
    && (x.bot === 'hidden' || BOTS.some((b) => b.id === x.bot)) && typeof x.hand === 'string' && HAND_BY_LABEL.has(x.hand)
    && has(ACTS, x.action) && has(ACTS, x.best) && has(GRADES, x.grade) && okBb(x.ev_loss_bb) && okBb(x.pot_bb)
    && okText(s.spot) && okBb(s.stack) && okText(s.seat) && (s.pot === undefined || has(Object.keys(BOT_POT_LABELS), s.pot))
    && [s.board, s.cards, s.act, s.bestAct].every((t) => okText(t)) && (s.again === undefined || readAgain(s.again)) && (s.end === undefined || readEnd(s.end));
  return ok ? (x as unknown as BotDecision) : null;
}

export const BOT_LOCAL_KEY = 'gto.botHistory:anon';
/** Decisions kept in the browser signed out, and read from the account signed in. */
export const BOT_HISTORY_MAX = 500;
/** Decisions kept per user in the DB; mirrored in supabase/schema.sql (bot_decisions_trim, "offset 4999"). */
export const BOT_DB_KEEP = 5000;
/** A stored local history (untrusted), newest first. */
export const readBotHistory = (x: unknown): BotDecision[] => (Array.isArray(x) ? x.map(readBotDecision).filter((r): r is BotDecision => r !== null) : []);

/** What went wrong, as in the drills (leaks.ts LeakDir); null: the best action itself. */
export function botDir({ action, best, grade }: Pick<BotDecision, 'action' | 'best' | 'grade'>): LeakDir | null {
  if (isGood(grade)) return null;
  if (action === 'fold') return 'tight';
  if (best === 'fold') return 'loose';
  const calm = (k: ActionKind) => k === 'check' || k === 'call';
  return calm(action) ? (calm(best) ? null : 'passive') : calm(best) ? 'aggressive' : 'size';
}

export interface BotLeak {
  key: string;
  label: string;
  n: number;
  mistakes: number;
  lost: number;
  /** Share of all the EV lost against the bots. */
  share: number;
  dir: LeakDir | null;
  /** The table where it costs most (PlaySpot id). */
  spot: string;
  few: boolean;
}
const LABELS: Record<PlayStreet, [string, string]> = {
  preflop: ['Preflop, chưa ai raise', 'Preflop, khi bị raise hoặc all-in'], flop: ['Flop, chọn check hay bet', 'Flop, khi bị bet hoặc raise'],
  turn: ['Turn, chọn check hay bet', 'Turn, khi bị bet hoặc raise'], river: ['River, chọn check hay bet', 'River, khi bị bet hoặc raise'],
};
/** The most one decision counts (bb): one cooler in a big pot names no leak. */
const LOSS_CAP_BB = 5;
const capped = (r: BotDecision) => Math.min(LOSS_CAP_BB, r.ev_loss_bb);
const total = (rows: readonly BotDecision[]) => rows.reduce((s, r) => s + capped(r), 0);
/** The key with the most EV lost, and its share. */
const top = (rows: readonly BotDecision[], of: (r: BotDecision) => string | null): [string | null, number] => {
  const all = total(rows);
  return [...groupBy(rows, (r) => of(r) ?? '')].reduce<[string | null, number]>((b, [k, g]) => (all && total(g) / all > b[1] ? [k || null, total(g) / all] : b), [null, 0]);
};

/** Where the player loses most against the bots: by street, acting first or answering a bet; by all the EV lost there, so that common spots come first. */
export function botLeaks(rows: readonly BotDecision[]): BotLeak[] {
  const all = total(rows);
  return [...groupBy(rows, (r) => `${r.street}|${r.facing ? 'facing' : 'first'}`)].flatMap(([key, g]): BotLeak[] => {
    const bad = g.filter((r) => !isGood(r.grade));
    if (g.length < LEAK_MIN_N || bad.length < LEAK_MIN_MISTAKES) return [];
    const [street, side] = key.split('|') as [PlayStreet, string], [dir, held] = top(bad, botDir);
    return [{
      key, label: LABELS[street][side === 'first' ? 0 : 1], n: g.length, mistakes: bad.length, lost: total(g), share: all ? total(g) / all : 0,
      dir: held >= 2 / 3 ? (dir as LeakDir | null) : null, spot: top(bad, (r) => r.spot.spot)[0]!, few: g.length < FEW_N,
    }];
  }).sort((a, b) => b.lost - a.lost || a.key.localeCompare(b.key));
}

/** The costliest mistakes, at most one per hand. */
export function botWorst(rows: readonly BotDecision[], max = 5): BotDecision[] {
  const seen = new Set<string>();
  return rows.filter((r) => !isGood(r.grade)).sort((a, b) => b.ev_loss_bb - a.ev_loss_bb).filter((r) => !seen.has(r.hand_id) && seen.add(r.hand_id)).slice(0, max);
}

/** The hands of the history, newest first: their graded decisions in the order played, all the EV lost and the worst grade. */
export function botHands(rows: readonly BotDecision[]): { id: string; rows: BotDecision[]; lost: number; worst: DrillGrade }[] {
  // a full history was cut by decisions: its oldest hand may have lost some
  const all = [...groupBy(rows, (r) => r.hand_id)], whole = rows.length >= BOT_HISTORY_MAX && all.length > 1 ? all.slice(0, -1) : all;
  return whole.map(([id, g]) => ({
    // one hand is saved at one time; the account numbers its decisions
    id, rows: [...g].sort((a, b) => STREETS.indexOf(a.street) - STREETS.indexOf(b.street) || (a.id ?? 0) - (b.id ?? 0)),
    lost: g.reduce((s, r) => s + r.ev_loss_bb, 0), worst: GRADES[Math.max(...g.map((r) => GRADES.indexOf(r.grade)))],
  })).sort((a, b) => Date.parse(b.rows[0].created_at) - Date.parse(a.rows[0].created_at));
}
/** "A♠ K♦" from "As Kd". */
export const suitText = (cards: string): string => cards.replace(/([2-9TJQKA])([cdhs])/g, (_, r: string, s: string) => r + SUIT_SYMBOLS['cdhs'.indexOf(s)]);
/** A hand of "Giải tay đôi": played at any stack, the flops are of the nearest depth. */
export const isMatch = (s: BotSpotSummary): boolean => !PLAY_SPOTS.some((x) => x.id === s.spot);
export const botSpotLabel = (s: BotSpotSummary): string => PLAY_SPOTS.find((x) => x.id === s.spot)?.label ?? `Giải tay đôi, ${Math.round(10 * s.stack) / 10}bb`;
