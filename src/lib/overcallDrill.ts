// Exercise "Gặp shove và call" (BACKLOG R-4): hands of a tournament with 10bb on average in which somebody has gone all-in and somebody has
// called before the hero. Table, stacks and grades are those of the tournament run (tourneyRun.ts, overcall.ts); this module only picks the
// hands. Pure.
import { heroDiffBb } from './drill';
import { HAND_CLASSES } from './hands';
import { icmFloor } from './drillUnits';
import type { StudyReport } from './study';
import { dealPlan, HandPlan, HeroStop, onPost, resolveHand, RunConfig, RunStart, RunState, RunStrategy, startRun } from './tourneyRun';
import type { TournamentSettings } from './tournament';

export const OVERCALL_STARTS: readonly RunStart[] = ['mid', 'nearBubble', 'bubble', 'ftBubble', 'finalTable'];
/** Deals tried at one table. About one in a hundred has a shove and a call before a given seat. */
const DEALS = 3000;
/** Hands below the one-caller line that are dealt: further down the fold needs no thought. */
const BELOW = 30;

/** A table of the chosen stage: the state it is dealt from and the plan, whose solution the deals need. */
export function overcallTable(s: TournamentSettings, c: RunConfig, rand: () => number): { from: RunState; plan: HandPlan } {
  const from = startRun(s, c, Math.floor(rand() * 2 ** 32));
  return { from, plan: dealPlan(from) };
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
    const plan: HandPlan = { ...moved.plan, cards, board: deck.slice(2 * n, need), cls: cards.map(([a, b]) => CLASS[a * 52 + b]), u: cards.map(() => rand()) };
    const turn = resolveHand(plan, strat);
    if (turn.stop && turn.stop.action === 'call' && turn.others.some((p) => !posted[p])) return { from: moved.from, plan, turn };
  }
  return null;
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

/** How many hands (%) the shover goes all-in with, and the first caller calls with. */
export function overcallRanges(strat: RunStrategy, { stop, others }: HeroStop, posted: readonly boolean[]): { shove: number; call: number | null; caller: number | null } {
  const pct = (f: readonly number[] | undefined) => (100 * HAND_CLASSES.reduce((a, h, i) => a + (f?.[i] ?? 0) * h.combos.length, 0)) / 1326;
  const caller = [...others].sort((a, b) => a - b).find((p) => !posted[p]) ?? null;
  return { shove: pct(strat.push[stop.opener]), call: caller === null || strat.forced[stop.opener]?.some(Boolean) ? null : pct(strat.call[stop.opener]?.[caller]), caller };
}
