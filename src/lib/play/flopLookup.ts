// "Tra cứu → Sau flop" (plan step 6): the solved flops of the bot game read as a reference. A report over all the flops of a pot (how
// often each player bets, by type of board) comes from a small summary written by scripts/flop-report.ts; a single flop is its full
// file (flopSet.ts), its turn and river solved live. Pure.
import { positionLabels, posts } from '../chips';
import { rankOf, suitOf } from '../cards';
import { isNum } from '../num';
import { ActionKind, actionFrequencies, comboIndex, mapCard, NUM_COMBOS, PostflopConfig, PostflopSolution, reachAlong, SuitMap } from '../postflop/postflop';
import type { PreflopSpot } from '../postflop/preflopSpot';
import { resultWorth } from '../postflop/utility';
import { CalledPot, inPosition } from '../preflop';
import { preflopIcmGame } from '../preflopIcm';
import { gameUtility, MultiGame } from '../pushfoldMulti';
import { TableSize, TournamentSettings, withStage, withTableSize } from '../tournament';
import { SolvedFlop, SUIT_MAPS } from './flopSet';
import { bbSeat, EXTRA_WEIGHT, flopConfig, playGame, PlaySpot } from './spots';

/** Share of the pot of a bet (the chips added), or of the pot after a call for a raise. */
export interface ReportAct { kind: ActionKind; share: number }
export interface ReportLine {
  /** The actions before it: "" (the flop's first decision), "check", "check,bet33". */
  key: string;
  /** Who decides: 0 OOP, 1 IP. */
  player: 0 | 1;
  acts: ReportAct[];
}
export interface ReportFlop {
  flop: number[];
  /** Equity of OOP's range against IP's, and the EV of both at the start of the flop (bb). */
  equity: number;
  ev: [number, number];
  /** Per line: frequency of every action, and the share of the range before that gets there. */
  freq: number[][];
}
export interface FlopReport { pot: number; stack: number; lines: ReportLine[]; flops: ReportFlop[]; /** Hands the BB never brings to this pot in the preflop model. */ bbLacks: Lack[] }
export type Lack = 'pairs' | 'ax';
/** What player `p` (the BB) does not have at the flop: he put those hands in before it. */
export function lacks(sol: PostflopSolution, p: 0 | 1): Lack[] {
  const has = { pairs: 0, ax: 0 }, hands = realHands(sol).hands[p], top = Math.max(...hands.map((h) => h.weight));
  for (const { cards: [a, b], weight } of hands) {
    if (weight < 0.05 * top) continue;
    if (rankOf(a) === rankOf(b)) has.pairs++;
    else if (rankOf(a) === 12 || rankOf(b) === 12) has.ax++;
  }
  return (['pairs', 'ax'] as const).filter((k) => has[k] === 0);
}

export const reportKey = (spot: Pick<PlaySpot, 'id'>, pot: CalledPot): string => `${spot.id}-${pot}`;

/** Names of [OOP, IP] in a spot, as at the table. */
export function seatNames(spot: Pick<PlaySpot, 'players' | 'opener'>): [string, string] {
  const n = spot.players ?? 9, bb = bbSeat(spot), names = positionLabels(n), bbIp = inPosition(n, spot.opener, bb);
  return bbIp ? [names[spot.opener], names[bb]] : [names[bb], names[spot.opener]];
}
/** The line where the last raiser before the flop decides whether to bet; in a limped pot the first to act. */
export function leadLine(spot: Pick<PlaySpot, 'players' | 'opener'>, pot: CalledPot): string {
  const bbIp = inPosition(spot.players ?? 9, spot.opener, bbSeat(spot)), bbRaised = pot === 'threeBetPot' || pot === 'isoPot';
  return pot === 'limpPot' || bbRaised !== bbIp ? '' : 'check';
}

/** A solution without the hands that only the flawed bots bring: they were solved with next to no weight and are nobody's strategy. */
export const realHands = (sol: PostflopSolution): PostflopSolution => ({
  ...sol, hands: sol.hands.map((hs) => hs.map((h) => (h.weight <= EXTRA_WEIGHT + 1e-4 ? { ...h, weight: 0 } : h))) as PostflopSolution['hands'],
});

const round = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d;
/** The decisions of the flop worth a report: the first one, after a check, and the answers to each bet that is not all-in. */
export function flopReport(f: SolvedFlop): { lines: ReportLine[]; flop: ReportFlop } {
  const sol = realHands(f.sol), lines: ReportLine[] = [], freq: number[][] = [];
  const add = (path: number[], key: string) => {
    const id = path[path.length - 1], n = sol.nodes[id];
    if (n.type !== 'decision') return;
    const now = f.pot + n.x[0] + n.x[1], call = Math.max(...n.x) - n.x[n.player], bets = n.x[0] !== n.x[1];
    const acts = n.actions.map(({ kind, to }): ReportAct => ({
      kind, share: kind === 'bet' || kind === 'raise' || kind === 'allin' ? round((to - n.x[n.player] - call) / (now + call), 2) : 0,
    }));
    lines.push({ key, player: n.player, acts });
    freq.push(actionFrequencies(sol, id, reachAlong(sol, path)[n.player]).map((x) => round(x, 3)));
    if (bets) return;
    n.actions.forEach((a, i) => {
      if (a.kind === 'check' && !key) add([...path, a.child], 'check');
      if (a.kind === 'bet') add([...path, a.child], `${key ? `${key},` : ''}bet${Math.round(100 * acts[i].share)}`);
    });
  };
  add([0], '');
  const w = sol.hands[0].reduce((s, h) => s + h.weight, 0);
  return { lines, flop: { flop: f.flop, equity: round(sol.hands[0].reduce((s, h) => s + h.weight * h.equity, 0) / w, 3), ev: sol.ev.map((x) => round(x, 2)) as [number, number], freq } };
}

/** "BTN sau khi BB check" */
export function lineTitle(key: string, [oop, ip]: readonly [string, string]): string {
  if (!key) return `${oop} đi trước`;
  if (key === 'check') return `${ip} sau khi ${oop} check`;
  const steps = key.split(','), size = steps[steps.length - 1].replace('bet', '');
  return steps.length === 1 ? `${ip} khi ${oop} bet ${size}% pot` : `${oop} khi ${ip} bet ${size}% pot`;
}

// --- Types of board --------------------------------------------------------------------------------------------------

export interface BoardType { group: string; key: string; label: string; is: (flop: readonly number[]) => boolean }
const ranks = (f: readonly number[]) => f.map(rankOf).sort((a, b) => b - a);
const paired = (f: readonly number[]) => new Set(f.map(rankOf)).size < 3;
const suits = (f: readonly number[]) => new Set(f.map(suitOf)).size;
/** Two hole cards can make a straight on it: three ranks within five in a row (the ace also low). */
export function straightPossible(f: readonly number[]): boolean {
  if (paired(f)) return false;
  const r = ranks(f), low = r.map((x) => (x === 12 ? -1 : x)).sort((a, b) => b - a);
  return r[0] - r[2] <= 4 || low[0] - low[2] <= 4;
}
const top = (lo: number, hi: number) => (f: readonly number[]) => { const r = ranks(f)[0]; return r >= lo && r <= hi; };
export const BOARD_TYPES: readonly BoardType[] = [
  { group: 'Lá cao nhất', key: 'A', label: 'A', is: top(12, 12) },
  { group: 'Lá cao nhất', key: 'K', label: 'K', is: top(11, 11) },
  { group: 'Lá cao nhất', key: 'QJ', label: 'Q hoặc J', is: top(9, 10) },
  { group: 'Lá cao nhất', key: 'mid', label: 'T, 9 hoặc 8', is: top(6, 8) },
  { group: 'Lá cao nhất', key: 'low', label: '7 trở xuống', is: top(0, 5) },
  { group: 'Có đôi trên board', key: 'paired', label: 'Có đôi', is: paired },
  { group: 'Có đôi trên board', key: 'unpaired', label: 'Ba lá khác nhau', is: (f) => !paired(f) },
  { group: 'Chất', key: 'mono', label: 'Cùng một chất', is: (f) => suits(f) === 1 },
  { group: 'Chất', key: 'two', label: 'Hai lá cùng chất', is: (f) => suits(f) === 2 },
  { group: 'Chất', key: 'rainbow', label: 'Ba chất khác nhau', is: (f) => suits(f) === 3 },
  { group: 'Liên kết', key: 'straight', label: 'Đã có thể có sảnh', is: straightPossible },
  { group: 'Liên kết', key: 'dry', label: 'Chưa thể có sảnh', is: (f) => !straightPossible(f) },
];

export interface TypeRow { key: string; group: string; label: string; n: number; freq: number[]; /** Equity of the player who decides. */ equity: number }
const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
/** Average strategy at line `i` over flops. */
export function average(report: FlopReport, i: number, flops: readonly ReportFlop[]): Pick<TypeRow, 'n' | 'freq' | 'equity'> {
  const { player, acts } = report.lines[i];
  return { n: flops.length, freq: acts.map((_, a) => mean(flops.map((f) => f.freq[i][a]))), equity: mean(flops.map((f) => (player === 0 ? f.equity : 1 - f.equity))) };
}
/** The same by type of board; types without a flop are left out. */
export const byType = (report: FlopReport, i: number): TypeRow[] => BOARD_TYPES.flatMap((t) => {
  const flops = report.flops.filter((f) => t.is(f.flop));
  return flops.length ? [{ key: t.key, group: t.group, label: t.label, ...average(report, i, flops) }] : [];
});

// --- A flop of the player's --------------------------------------------------------------------------------------------

const sorted = (f: readonly number[]) => f.slice().sort((a, b) => b - a).join();
/** The shipped flop that is `cards` with other names for the suits, and the map from its suits to the real ones; null: none. */
export function sameFlop(flops: readonly ReportFlop[], cards: readonly number[]): { index: number; suits: SuitMap } | null {
  const want = sorted(cards);
  for (const [index, f] of flops.entries()) for (const m of SUIT_MAPS) if (sorted(f.flop.map((c) => mapCard(m, c))) === want) return { index, suits: m };
  return null;
}

/** Weights below this share of the range's top hand are dropped from the next street's solve. */
const FLOOR = 0.005;
/** The combo weights that reach the next street with the cards `dead` on the board, scaled to 1; null: nobody is left. */
export function nextRange(sol: PostflopSolution, p: 0 | 1, reach: Float64Array, dead: readonly number[]): Float64Array | null {
  const out = new Float64Array(NUM_COMBOS);
  let best = 0;
  sol.hands[p].forEach(({ cards }, h) => { if (!cards.some((c) => dead.includes(c))) best = Math.max(best, reach[h]); });
  if (!(best > 0)) return null;
  sol.hands[p].forEach(({ cards }, h) => { if (reach[h] >= FLOOR * best && !cards.some((c) => dead.includes(c))) out[comboIndex(...cards)] = reach[h] / best; });
  return out;
}

/** The packed summary of scripts/flop-report.ts: lines as [key, player, [[kind, share], …]], flops as [cards, equity, ev OOP, ev IP, [freq, …]]. */
export type PackedReport = [number, number, [string, number, [string, number][]][], [number[], number, number, number, number[][]][], Lack[]];
/** The node of `other`, a solution of the same spot with its own numbering, reached by the actions of `path`; null: it lacks one of them. */
export function samePath(sol: PostflopSolution, path: readonly number[], other: PostflopSolution): number[] | null {
  const out = [0];
  for (let i = 1; i < path.length; i++) {
    const from = sol.nodes[path[i - 1]], at = other.nodes[out[i - 1]];
    if (from.type !== 'decision' || at.type !== 'decision') return null;
    const a = from.actions.find((x) => x.child === path[i])!, b = at.actions.find((x) => x.kind === a.kind && Math.abs(x.to - a.to) < 0.06 * Math.max(1, a.to));
    if (!b) return null;
    out.push(b.child);
  }
  return out;
}
export const packReport = (r: FlopReport): PackedReport => [
  r.pot, r.stack, r.lines.map((l) => [l.key, l.player, l.acts.map((a) => [a.kind, a.share])]), r.flops.map((f) => [f.flop, f.equity, ...f.ev, f.freq]), r.bbLacks,
];
export function unpackReport([pot, stack, lines, flops, bbLacks]: PackedReport): FlopReport {
  if (!isNum(pot)) throw new Error('flop report');
  return {
    pot, stack, bbLacks, lines: lines.map(([key, player, acts]) => ({ key, player: player as 0 | 1, acts: acts.map(([kind, share]) => ({ kind: kind as ActionKind, share })) })),
    flops: flops.map(([flop, equity, a, b, freq]) => ({ flop, equity, ev: [a, b], freq })),
  };
}

/**
 * The game of a flop of the player's own, solved in the browser: the same as the shipped ones, but with one opening size in limped
 * pots, whose wide ranges would not fit in the memory of a page with two.
 */
export function ownFlopConfig(s: PreflopSpot, pot: CalledPot, flop: number[]): PostflopConfig {
  const c = flopConfig(s, pot, flop), f = c.streets?.flop;
  if (!f || (pot !== 'limpPot' && pot !== 'isoPot')) return c;
  return { ...c, streets: { ...c.streets, flop: { ...f, betSizes: f.betSizes.map((x) => x.filter((b) => b !== 0.75)) as [number[], number[]] } } };
}
/** Stops of such a solve (% pot, iterations, time). */
export const OWN_FLOP_LIMITS = { targetExploitability: 0.5, maxIterations: 80, maxMs: 180_000 };

// --- On prizes instead of chips (ICM) -------------------------------------------------------------------------------------

/** Stages a flop can be solved for, besides chips. Heads-up the last two play for one prize jump, so chips and ICM are the same. */
export const ICM_STAGES = ['bubble', 'finalTable'] as const;
export type IcmStage = (typeof ICM_STAGES)[number];
/** The prizes of the spot's table, everybody with the same stack, at that stage of the player's tournament; or why there are none. */
export function stageGame(settings: TournamentSettings, spot: PlaySpot, stage: IcmStage): { game: MultiGame } | { reason: string } {
  const g = playGame(spot), r = preflopIcmGame({ ...withStage(withTableSize(settings, g.n as TableSize), stage), stacks: undefined }, spot.stackBb);
  return 'game' in r ? { game: { ...r.game, ante: g.ante } } : r;
}
/** What the results of a flop, turn or river of this pot are worth under `icm`, by the pot and the stack behind when it starts. */
export function stageWorth(icm: MultiGame, spot: PlaySpot): (pot: number, stack: number) => PostflopConfig['utility'] {
  const { util } = gameUtility(icm), pg = posts(icm), k = spot.opener, j = bbSeat(spot);
  const seats: [number, number] = inPosition(icm.stacks.length, k, j) ? [k, j] : [j, k];
  const most = Math.min(pg.live[k], pg.live[j]);
  return (pot, stack) => resultWorth({ pot, stack, seats, util, behind: pg.live.map((x, p) => (p === k || p === j ? x - (most - stack) : x - pg.blind[p])) });
}
