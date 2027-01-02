// Exercise "Gặp shove và call" (BACKLOG R-4): hands of a tournament with 10bb on average in which somebody has gone all-in and somebody has
// called before the hero. Table, stacks and grades are those of the tournament run (tourneyRun.ts, overcall.ts); this module only picks the
// hands. Pure.
import { DrillRecord, heroDiffBb, OvercallRedo, realShove, tourneyPrint } from './drill';
import { HAND_CLASSES } from './hands';
import { icmFloor } from './drillUnits';
import { isInt, isObject } from './num';
import type { StudyReport } from './study';
import {
  balancedSeats, dealPlan, defaultRunConfig, HandPlan, HeroStop, onPost, realRanges, resolveHand, RunConfig, runConfigErrors, RunStart, RunState, RunStrategy, startRun, startSettings,
} from './tourneyRun';
import type { TournamentSettings } from './tournament';

const STARTS: readonly RunStart[] = ['mid', 'nearBubble', 'bubble', 'ftBubble', 'finalTable'];
/** The stages of the exercise. Near the bubble of a satellite nobody calls a shove, let alone behind a call. */
export const overcallStarts = (s: Pick<TournamentSettings, 'eventType'>): readonly RunStart[] => (s.eventType === 'satellite' ? ['mid'] : STARTS);
/** Deals tried at one table. About one in a hundred has a shove and a call before a given seat. */
const DEALS = 3000;
/** Hands below the one-caller line that are dealt: further down the fold needs no thought. */
const BELOW = 30;
/** A hand worth asking: somebody has called, both ranges are real, and the shove is a normal play against everyone who could still answer it. */
function askable(stacks: readonly number[], strat: RunStrategy, turn: HeroStop, posted: readonly boolean[]): boolean {
  const { opener } = turn.stop;
  if (turn.stop.action !== 'call' || !turn.others.some((p) => !posted[p])) return false;
  if (!stacks.every((_, p) => p <= opener || realShove(stacks, { action: 'call', hero: p, opener }))) return false;
  return realRanges(strat, turn, posted);
}

/** Why the exercise cannot be dealt with these settings (Vietnamese; empty: it can): a shove, a call and the hero need three seats. */
export function overcallErrors(s: TournamentSettings, c: RunConfig): string[] {
  const err = runConfigErrors(c, s);
  if (err.length) return err;
  const { playersLeft, tableSize } = startSettings(s, c);
  return balancedSeats(playersLeft, tableSize) < 3 ? ['Bài này cần ít nhất 3 người ở bàn: hãy đổi số ghế hoặc số người chơi trong thiết lập giải'] : [];
}

/** A table of the chosen stage: the state it is dealt from and the plan, whose solution the deals need. */
export function overcallTable(s: TournamentSettings, c: RunConfig, rand: () => number): { from: RunState; plan: HandPlan; seed: number } {
  const seed = Math.floor(rand() * 2 ** 32), from = startRun(s, c, seed);
  return { from, plan: dealPlan(from), seed };
}

/** Puts the hero in position `p`: he changes places with the player there, stacks included. */
function seatHero(from: RunState, plan: HandPlan, p: number): { from: RunState; plan: HandPlan } {
  const at = plan.seat[p], was = plan.seat[plan.heroPos], id = from.seats[at]!.id;
  return {
    from: { ...from, seats: from.seats.map((x, i) => (!x ? x : i === at ? { ...x, id: 0 } : i === was ? { ...x, id } : x)) },
    plan: { ...plan, heroPos: p, settings: { ...plan.settings, heroSeat: p + 1 } },
  };
}

/** Deals the table again and again until a seat faces a shove and a call; the hero sits there. null: it does not happen here. */
export function dealOvercall(t: { from: RunState; plan: HandPlan }, strat: RunStrategy, rand: () => number): { from: RunState; plan: HandPlan; turn: HeroStop } | null {
  const n = t.plan.stacks.length, posted = onPost(t.plan);
  const seats = Array.from({ length: Math.max(0, n - 2) }, (_, i) => i + 2).filter((p) => !posted[p]);
  if (!seats.length) return null;
  const deck = Array.from({ length: 52 }, (_, i) => i), need = 2 * n + 5;
  for (let d = 0; d < DEALS; d++) {
    for (let i = 0; i < need; i++) { const j = i + Math.floor(rand() * (52 - i)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
    const cards = t.plan.seat.map((_, p): [number, number] => [deck[2 * p], deck[2 * p + 1]]);
    const moved = seatHero(t.from, t.plan, seats[Math.floor(rand() * seats.length)]);
    const plan: HandPlan = { ...moved.plan, cards, board: deck.slice(2 * n, need), cls: cards.map(([a, b]) => CLASS[a * 52 + b]), u: cards.map(() => Math.floor(rand() * 1e4) / 1e4) };
    const turn = resolveHand(plan, strat);
    if (turn.stop && !turn.acts?.includes('over') && askable(plan.stacks, strat, turn, posted)) return { from: moved.from, plan, turn };
  }
  return null;
}

/** What the record of a hand keeps to deal it again. */
export const redoOf = (seed: number, start: RunStart, { heroPos, cards, board, u }: HandPlan): OvercallRedo => ({ seed, start, hero: heroPos, cards: [...cards.flat(), ...board], u: [...u] });

/**
 * The hand of a record dealt again on the settings `s`: same table, cards and draws. null: the record has no such data (older ones), or
 * these settings give another table, prizes or bounties.
 */
export function redoPlan(s: TournamentSettings, { spot }: Pick<DrillRecord, 'spot'>): { from: RunState; plan: HandPlan; seed: number; start: RunStart } | null {
  const x: unknown = spot.redo;
  if (!isObject(x) || !isInt(x.seed) || !isInt(x.hero) || !Array.isArray(x.cards) || !Array.isArray(x.u)) return null;
  const start = overcallStarts(s).find((y) => y === x.start), cards = x.cards as number[], u = x.u as number[], n = u.length;
  if (!start || cards.length !== 2 * n + 5 || x.hero < 2 || x.hero >= n || new Set(cards).size !== cards.length || !cards.every((c) => isInt(c) && c >= 0 && c < 52) || !u.every((v) => typeof v === 'number' && v >= 0 && v < 1)) return null;
  const c = { ...defaultRunConfig(s), start };
  if (overcallErrors(s, c).length) return null;
  const from = startRun(s, c, x.seed), table = dealPlan(from);
  if (table.stacks.length !== n || tourneyPrint(table.settings) !== spot.tourney) return null;
  const moved = seatHero(from, table, x.hero), { ante, stacks, bounty } = moved.plan.game, same = (a: readonly number[] = [], b: readonly number[] = []) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < 1e-3);
  if (!same(stacks, spot.stacks) || !same(bounty?.units, spot.bounties) || ante.type !== spot.ante.type || ante.amount !== spot.ante.amount) return null;
  const two = u.map((_, p): [number, number] => [cards[2 * p], cards[2 * p + 1]]);
  return { from: moved.from, seed: x.seed, start, plan: { ...moved.plan, cards: two, board: cards.slice(2 * n), cls: two.map(([a, b]) => CLASS[a * 52 + b]), u: [...u] } };
}
const CLASS = new Int16Array(52 * 52);
HAND_CLASSES.forEach((h, i) => h.combos.forEach(([a, b]) => { CLASS[a * 52 + b] = CLASS[b * 52 + a] = i; }));

/**
 * Another hand for the hero. `strong`: one he would call the shove alone with, any of them as likely as the next; else one of those or of the
 * next ones below. The question is what the caller changes; with hands dealt at random the answer would be a fold nearly every time.
 * null: none of them is left in the deck.
 */
export function overcallHand(plan: HandPlan, report: StudyReport, strong: boolean, rand: () => number): HandPlan | null {
  const hero = plan.heroPos, r = { ...report, floor: icmFloor(plan.game) };
  const diffs = HAND_CLASSES.map((_, h) => ({ h, d: heroDiffBb(r, h) })).filter((x) => Number.isFinite(x.d));
  const call = diffs.filter((x) => x.d > 0), side = strong && call.length ? call : [...call, ...diffs.filter((x) => x.d <= 0).sort((a, b) => b.d - a.d).slice(0, BELOW)];
  const used = new Set([...plan.cards.flatMap((c, p) => (p === hero ? [] : c)), ...plan.board]);
  const left = side.map(({ h }) => ({ h, cs: HAND_CLASSES[h].combos.filter(([a, b]) => !used.has(a) && !used.has(b)) })).filter((x) => x.cs.length);
  if (!left.length) return null;
  const { h, cs } = left[Math.floor(rand() * left.length)], c = cs[Math.floor(rand() * cs.length)];
  return { ...plan, cards: plan.cards.map((x, p) => (p === hero ? [c[0], c[1]] : x)), cls: plan.cls.map((x, p) => (p === hero ? h : x)) };
}
