// One hand of the tournament run with small raises and streets (R-3, docs/TRAINER.md §7.1): any number of players, every seat with its own
// stack. Before the flop villains play the solution of the table's own stacks, two players after it the live street solutions of the bot game
// (playHand.ts), and a rule of thumb (tableRules.ts) where no solution exists. The hero is asked at every turn he has; what has no solution is
// not graded. Pure: the page passes the solvers and the function that asks. Same plan and choices, same hand.
import { rng } from '../cards';
import { posts } from '../chips';
import { DrillGrade, gradeOf } from '../drill';
import { scorePreflop } from '../drillPreflop';
import { evaluate } from '../evaluator';
import { fmtBb } from '../format';
import { HAND_CLASSES } from '../hands';
import { settle } from '../pots';
import { inPosition, PfAction, PREFLOP_MAX_STACK, PreflopGame, PreflopOpenerResult, preflopShape, SEAT_MIN_STACK, SMALL_OPEN_ROOM, tableDepth } from '../preflop';
import { PF_GRID } from '../preflopGrid';
import type { PreflopSolution } from '../preflopService';
import { callNode, isCallKind, isOpenerHero, nearestGridStack, PF_KIND_NODE, PreflopColdNode, PreflopNode, PreflopNodeKind, preflopReport } from '../preflopStudy';
import { ActionKind, classesToCombos, comboIndex, NUM_COMBOS, PostflopConfig, STREETS } from '../postflop/postflop';
import { resultWorth } from '../postflop/utility';
import { gameUtility, MultiGame } from '../pushfoldMulti';
import { HandPlan, HandResult, SideStart, SeatAct } from '../tourneyRun';
import { act, allInHand, Betting, legal, Move, nextStreet, playersIn, startPreflop } from './betting';
import { GTO_BOT } from './bots';
import { callPrice, CallSpot, shareAgainst } from './callPrice';
import { Ask, botChoice, Choice, fits, livePhase, MAX_ROUGH, NoGrade, openTable, PlayDecision, PlayDeps, PlayOption, playStreets, PlayStreet, PlayView, POT_LIMITS, postflopLabel, potGrade, SizeRange, SolveLimits, Who } from './playHand';
import { ALLIN_FROM, ownSize, round1 } from './sizes';
import { LIVE_LIMITS, liveConfig, PLAY_SPOTS } from './spots';
import { boardStrength, inRange, postRule, PRE_RANK, preRule } from './tableRules';
import { asPlayed, atKey, LineAct, lineKey } from './tableNodes';

/** From this second biggest stack on (bb) a hand is played with small raises; shorter tables have only all-in or fold (tourneyRun.ts). */
export const RAISE_FROM_BB = 12.5;
export const hasRaises = (stacks: readonly number[]): boolean => stacks.length > 1 && tableDepth(stacks) >= RAISE_FROM_BB;
/** Under this stack a villain first in plays the solution of the table's own stacks: the shipped grid begins here. */
const GRID_FROM_BB = 15;
/** Folding for him (his own setting): the solution never plays the hand and every way to play it loses this much (bb). */
const CLEAR_FOLD_BB = 0.2;
/** Hands no short stack opens (share of stronger hands, PRE_RANK) with this many players behind: folded without solving the game. */
const NEVER_OPENED = (behind: number) => (behind > 3 ? 0.5 : behind === 3 ? 0.65 : behind === 2 ? 0.85 : 1);
/** Open sizes the solution takes (preflop.ts). */
const OPEN_MIN = 2, OPEN_MAX = 5;
/** A size this far (share) from the solution's is another bet. */
const SIZE_OFF = 0.2;
/** With less than this (bb) a player does not call a raise to see a flop: he goes all-in or folds. */
const NO_FLAT_BB = 10;

/** Stops of a flop solved during play: about 15–30 s on a laptop. The game has one bet size and one raise; later streets are solved again. */
export const FLOP_LIMITS: SolveLimits = { targetExploitability: 1, maxIterations: 60, maxMs: 20_000 };
/** A flop solved to this many bb is exact enough to grade with, however small the pot. */
const ROUGH_BB = 0.1;
/** In a limped pot deeper than this many pots the big blind does not lead into the limper: the solve would stay too rough. */
const DEEP_POTS = 8;
/** Hands under this share of the range's top weight are left out of a flop solved during play: they cost time and change nothing. */
const FLOP_FLOOR = 0.04;

export interface TableSeat { label: string; behind: number; bet: number; inHand: boolean; /** What he did last on this street. */ last: string; cards: [number, number] | null }
/** A line of the hand's story: `hero`'s own choices carry their grade in `decisions`. */
export interface TableAct { seat: number; street: PlayStreet; text: string }
export interface TableAsk { street: PlayStreet; options: PlayOption[]; pot: number; toCall: number; size?: SizeRange; /** The choice will not be graded, and why. */ ungraded?: string; /** Which of the choices are not. */ note?: string }
/** A choice of the hero: `PlayDecision` as in the bot game, `reason`: why it has no grade, in words. */
export interface TableDecision extends PlayDecision { title: string; reason?: string; /** What the grade rests on, in words: the equity he had and needed. */ how?: string; /** Lost by the choice and at stake (bb); `share`: of the prizes, near the money. */ lost?: number; stake?: number; share?: number; /** By option, where the grade forgives a gap inside the model's error: the gap (bb). */ close?: number[] }
export interface TableView {
  no: number;
  hero: number;
  seats: TableSeat[];
  street: PlayStreet;
  board: number[];
  pot: number;
  acts: TableAct[];
  decisions: TableDecision[];
  /** The hand was folded for him, as he asked for. */
  autoFolded?: boolean;
  status: 'ask' | 'think' | 'done';
  /** What the solver is doing while the hero waits. */
  waiting?: string;
  /** The hero is in a pot where nobody can bet any more, and why: the hands are open and the rest of the board comes street by street. */
  runout?: string;
  ask: TableAsk | null;
  result: HandResult | null;
}

export interface TableDeps {
  /** `icm`: the same table with its prizes, when they count. */
  preflop(game: PreflopGame, opener: number, icm?: MultiGame): Promise<PreflopSolution>;
  /** `signal`: the solve was begun ahead and is not needed any more. */
  solve(...a: [...Parameters<PlayDeps['solve']>, AbortSignal?]): ReturnType<PlayDeps['solve']>;
  choose(v: TableView): Promise<Choice>;
  /** Between the streets of a run-out (none: no pause). */
  pause?(): Promise<void>;
  show(v: TableView): void;
}

interface Scored { grade: DrillGrade | null; loss: number[] | null; freq: number[] | null; best?: number; reason?: string; /** What the choice lost, by the usual size when he typed one near it. */ lost?: number; close?: number[] }

const noScore = (reason?: string, freq: number[] | null = null): Scored => ({ grade: null, loss: null, freq, reason });

/** What the hand needs besides the plan: the open size and whether the SB limps (settings), and the push/fold strategies for the shortest stacks. */
export interface TableRules {
  openBb: number;
  sbLimp: boolean;
  /** He switched on that clear folds are made for him (CLEAR_FOLD_BB). */
  autoFold?: boolean;
}

/** A seat's decision: what each action does and how often every hand class takes it. */
interface Decide { /** ICM: share of the prizes one bb is worth. */ chip?: number; kinds: PfAction[]; to: number[]; freq: (h: number) => number[]; key?: string; res?: PreflopOpenerResult }

const NODE_KIND = new Map(Object.entries(PF_KIND_NODE).map(([kind, key]) => [key as string, kind as PreflopNodeKind]));
/** The Study node of a decision key, for its report and grade; null for the decisions Study does not show. */
export function studyNode(key: string, opener: number): PreflopNode | null {
  if (key === 'open') return { kind: 'rfi', hero: opener, opener };
  const [name, ...at] = key.split(':'), [j, i] = at.map(Number);
  if (at.length === 1) {
    const kind = NODE_KIND.get(name);
    if (!kind) return null;
    return isOpenerHero(kind) ? { kind, hero: opener, opener, responder: j } : { kind, hero: j, opener };
  }
  return isCallKind(name as PreflopNodeKind) ? callNode(name as PreflopColdNode, opener, j, i) : null;
}

/** The game of the shipped grid nearest to a seat first in with `behind` players after him: table size, stack, open size and ante. */
export function gridGame(g: PreflopGame, n: number, opener: number, effective: number): { game: PreflopGame; opener: number } {
  const after = n - 1 - opener, size = PF_GRID.tables.includes(n) ? n : n > 2 ? Math.min(...PF_GRID.tables.filter((t) => t > n)) : 2;
  const near = (xs: readonly number[], x: number) => xs.reduce((b, y) => (Math.abs(y - x) < Math.abs(b - x) ? y : b));
  const ante = PF_GRID.antes.find((a) => a.type === g.ante.type)!;
  return { game: { n: size, stackBb: PF_GRID.stacks[nearestGridStack(effective)], ante: { type: ante.type, amount: ante.amount }, openBb: near(PF_GRID.opens, g.openBb), ...(g.sbLimp ? { sbLimp: true } : {}) }, opener: size - 1 - after };
}

/** Amounts to a tenth of a bb; the last chips of a stack to a hundredth. */
const bb = (x: number) => `${fmtBb(x < 0.1 ? Math.round(100 * x) / 100 : round1(x))}bb`;
const WORD: Record<ActionKind, (to: number, add: number) => string> = {
  fold: () => 'Fold', check: () => 'Check', call: (_t, add) => `Call ${bb(add)}`, bet: (to) => `Bet ${bb(to)}`, raise: (to) => `Raise ${bb(to)}`, allin: (to) => `All-in ${bb(to)}`,
};
const NO_REASON: Record<NoGrade, string> = {
  offRange: 'lời giải không tới đây với tay này', thin: 'đường đánh này quá hiếm trong lời giải', unstable: 'lời giải chưa đủ chính xác ở đây', size: 'cỡ bạn chọn không có trong lời giải', model: 'mô hình không đủ tin cậy ở đây',
};
const MANY = 'pot từ ba người trở lên: chưa có lời giải';
const LEAD = 'chưa có lời giải cho bet trước người raise preflop';
const BESIDE = 'có người đã all-in theo bên cạnh, lời giải không tính người này';
const NO_SOLVE = 'máy không giải được vòng cược này';
const WAS_MANY = 'vòng cược này bắt đầu với ba người trở lên: chưa có lời giải';
/** By ranges that are estimates only a fold or call this far (equity) from its price is graded. */
const CLEAR_CALL = 0.12;
/** Near the money the solution's ranges ignore the prizes: this close to the price (equity) fold and call are both right. */
const CLOSE_CALL = 0.04;
/** From this equity on a call where he could raise is not graded: the raise may be better. */
const RAISE_TOO = 0.85;
const TOO_CLOSE = 'fold và call sát nhau theo range ước lượng';
const RAISES = 'chỉ fold và call chấm được ở đây';
const GUESSED = 'range trước flop ở đây chỉ là ước lượng';
const OFF_LINE = 'cỡ raise trước đó không có trong lời giải';
const NO_PREFLOP = 'máy không giải được tình huống này';
const NO_NODE = 'chưa có lời giải cho đường đánh này';

/** `from`: the betting before the flop is over (a push/fold hand with a side pot): the hand goes on from the flop. */
export async function playTable(plan: HandPlan, rules: TableRules, deps: TableDeps, from?: SideStart): Promise<TableView> {
  const n = plan.stacks.length, hero = plan.heroPos, rand = rng(Math.floor(plan.u[0] * 2 ** 32) ^ plan.no);
  const stacks = plan.stacks.map((x) => Math.min(PREFLOP_MAX_STACK, Math.max(SEAT_MIN_STACK, x)));
  const { blind, ante, live } = posts({ stacks: plan.stacks, ante: plan.game.ante });
  const antes = ante.reduce((a, x) => a + x, 0);
  const own: PreflopGame = { n, stackBb: tableDepth(stacks), stacks, ante: plan.game.ante, openBb: rules.openBb, ...(rules.sbLimp ? { sbLimp: true } : {}) };
  /** Prizes count: before the flop and on the streets. */
  const icm = plan.game.mode === 'icm';
  /** No solution: the rule of thumb takes over. A hand that was dropped ends. */
  const orNull = (e: unknown) => { if ((e as Error)?.name === 'AbortError') throw e; return null; };
  const solved = new Map<string, Promise<PreflopSolution | null>>();
  let openAt = rules.openBb;
  const solutionKey = (k: number) => `${k} ${openAt}`;
  /** Opener k's game at the open size of the hand: the hero may have chosen his own. */
  const solutionOf = (k: number) => {
    const key = solutionKey(k);
    let p = solved.get(key);
    if (!p) solved.set(key, (p = deps.preflop({ ...own, openBb: openAt }, k, icm ? { ...plan.game, stacks } : undefined).catch(orNull)));
    return p;
  };
  /** A raise in the line has a size the solution does not know: nobody is graded or plays by it from here on. */
  let off = false;
  /** Seats whose range comes from a rule of thumb. */
  const guessed = plan.stacks.map(() => false);
  /** Chips seat p can win now: every stack up to what he has put in and must add. */
  const potFor = (p: number) => { const top = s.paid[p] + legal(s).call; return antes + s.paid.reduce((a, x) => a + Math.min(x, top), 0); };
  /** The most seat p can lose on this street: a raise near it is an all-in. */
  const reachOf = (p: number) => Math.min(s.bet[p] + s.behind[p], Math.max(...s.bet.map((x, q) => (q !== p && s.inHand[q] ? x + s.behind[q] : 0))));

  let prizes: ReturnType<typeof gameUtility> | null = null;
  const utility = () => (prizes ??= gameUtility(plan.game));
  /** What the stacks after the hand are worth to him. */
  const worth = () => (final: number[]): number => (icm ? utility().util(final)[hero] : final[hero]);

  let s: Betting = startPreflop(live, blind);
  let v: TableView = {
    no: plan.no, hero, seats: plan.labels.map((label) => ({ label, behind: 0, bet: 0, inHand: true, last: '', cards: null })), street: 'preflop', board: [], pot: 0, acts: [], decisions: [], status: 'think', ask: null, result: null,
  };
  /** Weight of every hand class of a seat, through the actions so far. */
  const reach = plan.stacks.map(() => new Float64Array(169).fill(1));
  const show = (over: Partial<TableView> = {}) => {
    v = { ...v, ...over };
    v = { ...v, pot: antes + (v.result ? contested(s.paid) : s.paid.reduce((a, x) => a + x, 0)), seats: v.seats.map((x, p) => ({ ...x, behind: v.result ? v.result.final[p] : s.behind[p], bet: s.bet[p], inHand: s.inHand[p], cards: p === hero || x.cards ? plan.cards[p] : null })) };
    deps.show(v);
  };
  const said = (p: number, text: string) => { v = { ...v, acts: [...v.acts, { seat: p, street: v.street, text }], seats: v.seats.map((x, q) => (q === p ? { ...x, last: text } : x)) }; };
  const ask = async (a: TableAsk): Promise<Choice> => {
    show({ status: 'ask', ask: a, waiting: undefined });
    const c = await deps.choose(v);
    if (!fits(c, a.options, a.size)) throw new Error('Lựa chọn không hợp lệ');
    show({ status: 'think', ask: null });
    return c;
  };
  /** Makes seat p's move and tells it; returns what it was at the table (a call that takes the whole stack stays a call). */
  const move = (p: number, kind: PfAction, to: number): ActionKind => {
    const can = legal(s), all = s.bet[p] + s.behind[p], mine = s.bet[p], first = s.level < 1e-9;
    let m: Move, as: ActionKind;
    if (kind === 'fold') { m = { kind: can.check ? 'check' : 'fold' }; as = m.kind; }
    else if (kind === 'call' || !can.raise) { m = { kind: can.check ? 'check' : 'call' }; as = m.kind; }
    else {
      const most = p === hero ? can.raise.max : Math.max(can.raise.min, reachOf(p)); // nobody bets more than can be called
      const x = kind === 'allin' || to > ALLIN_FROM * all ? can.raise.max : Math.min(most, Math.max(can.raise.min, to));
      m = { kind: 'raise', to: x };
      as = x >= all - 1e-9 ? 'allin' : first ? 'bet' : 'raise';
    }
    const goes = m.kind === 'raise' ? m.to : mine + can.call;
    said(p, wordOf(as, goes, goes - mine));
    s = act(s, m);
    return as;
  };

  // ---- before the flop
  const line: LineAct[] = [];
  /** The seat that came in beside a raise and a 3-bet with less than the 3-bet: not in `line`, the solution has decisions beside him. */
  let short: number | null = null;
  /** The first call of the big blind has its own name. */
  const wordOf = (as: ActionKind, to: number, adds: number) => (as === 'call' && v.street === 'preflop' && !line.length ? `Limp ${bb(adds)}` : WORD[as](to, adds));
  const classFreq = (sol: { freq: ArrayLike<ArrayLike<number>> }) => (h: number) => Array.from(sol.freq, (f) => f[h]);
  /** A solution as it fits the line so far (the line goes on while it is being solved). */
  const fitLine = () => { const j = line.length > 1 && line[0].kind === 'raise' ? line[1].seat : null, by = short; return <T extends PreflopOpenerResult>(res: T): T => (j === null ? res : asPlayed(res, j, by)); };
  /** What the solution offers seat p here, known before it is solved; null: it has no such decision. */
  const offered = (p: number): Pick<Decide, 'kinds' | 'to'> | null => {
    const key = lineKey(line, p);
    if (!key || off) return null;
    const at = atKey(fitLine()(preflopShape({ ...own, openBb: openAt }, line.length ? line[0].seat : p)), key);
    return at && { kinds: at.actions, to: at.sizes };
  };
  /** The hero has folded and watches: the others play the shipped grid at the stack they can win from each other, which is there at once. */
  const fromGrid = async (p: number): Promise<Decide | null> => {
    // against an all-in it is that stack which counts, however deep the others are
    const k = line[0].seat, last = line[line.length - 1], eff = Math.min(live[p], last.kind === 'allin' ? live[last.seat] : Math.max(...line.filter((x) => x.seat !== p).map((x) => live[x.seat])));
    if (eff < GRID_FROM_BB || live[k] < GRID_FROM_BB) return null;
    const near = gridGame(own, n, k, eff), shift = near.opener - k, key = lineKey(line.map((x) => ({ ...x, seat: x.seat + shift })), p + shift);
    const res = key && (await deps.preflop(near.game, near.opener).catch(orNull)), sol = res && atKey(res, key);
    return sol ? { kinds: [...sol.actions], to: sol.sizes.map((x, a) => (sol.actions[a] === 'allin' ? live[p] : x)), freq: classFreq(sol) } : null;
  };
  /** The solution's decision of seat p after the line so far, or null. */
  const fromSolution = async (p: number): Promise<Decide | null> => {
    const k = line.length ? line[0].seat : p, key = lineKey(line, p), fit = fitLine();
    if (!key || off) return null;
    if (!s.inHand[hero] && !icm && line.length && !solved.has(solutionKey(k))) { const d = await fromGrid(p); if (d) return d; }
    const all = await solutionOf(k), res = all && fit(all), sol = res && atKey(res, key);
    if (!sol) return null;
    const at = (k: PfAction) => sol.actions.indexOf(k), call = at('call'), jam = at('allin'), plays = classFreq(sol);
    // the model's price of a called pot lets short stacks call raises, which players do not do
    const freq = p !== hero && p !== n - 1 && call >= 0 && jam >= 0 && line.length > 0 && live[p] < NO_FLAT_BB
      ? (h: number) => { const f = plays(h), to = sol.ev[jam][h] > sol.ev[at('fold')][h] ? jam : at('fold'); f[to] += f[call]; f[call] = 0; return f; } : plays;
    return { kinds: [...sol.actions], to: [...sol.sizes], freq, key, res: res!, ...(res!.icm ? { chip: res!.icm.chipValue } : {}) };
  };
  /** Everybody folded to villain p. */
  const firstIn = async (p: number): Promise<Decide | null> => {
    const eff = Math.min(live[p], Math.max(...live.slice(p + 1)));
    if (eff < GRID_FROM_BB && p !== hero && PRE_RANK[plan.cls[p]] > NEVER_OPENED(n - 1 - p)) return { kinds: ['fold'], to: [0], freq: () => [1] };
    if (eff < GRID_FROM_BB) { const d = await fromSolution(p); if (d) return d; }
    const near = gridGame(own, n, p, eff), res = await deps.preflop(near.game, near.opener).catch(orNull);
    return res ? { kinds: [...res.open.actions], to: res.open.sizes.map((x, a) => (res.open.actions[a] === 'raise' ? rules.openBb : x)), freq: classFreq(res.open) } : null;
  };
  const raisesSoFar = () => line.filter((x) => x.kind !== 'call').length;
  /** Seat p by the rule of thumb. */
  const byRule = (p: number): Decide => {
    const can = legal(s), raises = raisesSoFar(), pot = potFor(p), to = standardRaise(p);
    const f = preRule({ raises, callers: line.filter((x, i) => x.kind === 'call' && i > 0).length, price: can.call / (pot + can.call), commits: can.call > 0.3 * s.behind[p], jammed: line.length > 0 && s.behind[line[line.length - 1].seat] < 1e-9 && raises > 0, short: live[p] < NO_FLAT_BB, closes: p === n - 1 });
    const kinds: PfAction[] = ['fold', 'call', 'raise', 'allin'];
    return { kinds, to: [0, 0, to, live[p]], freq: (h) => { const x = f(h); return kinds.map((y) => +(x === y)); } };
  };
  /** What villains take the hero for when he does what the solution never does (an open limp, a call in a spot without a solution). */
  const heroRule = (kind: PfAction): Decide => {
    const raises = raisesSoFar(), wide = kind === 'fold' ? 1 : kind === 'call' ? (raises ? 0.3 / raises : legal(s).check ? 1 : 0.4) : raises ? 0.12 / raises : 0.25;
    return { kinds: [kind], to: [0], freq: (h) => [+(PRE_RANK[h] < wide)] };
  };
  /** The size players use where the solution has none: an iso-raise of 3bb and one more per limper, a re-raise to three times the bet. */
  const standardRaise = (p: number): number => {
    const can = legal(s), x = raisesSoFar() === 0 ? 3 + line.length : (raisesSoFar() === 1 ? 3 : 2.3) * s.level + line.filter((y, i) => i > 0 && y.kind === 'call').length * s.level;
    return can.raise ? round1(Math.min(can.raise.max, Math.max(can.raise.min, x))) : live[p];
  };
  /** A player called all-in beside a raise and a call: the solution does not count him, so the hero is not graded after that. */
  let beside = false;
  const noteLine = (p: number, as: ActionKind) => {
    if (as === 'fold' || (as === 'check' && line.length === 0)) return;
    const broke = s.behind[p] < 1e-9;
    // a call that takes his last chips is an all-in to the solution; beside a raise and a call it changes little for the others. After an
    // all-in it is the call the solution knows: the next one faces both
    if (as === 'call' && broke && line.length > 1 && line[line.length - 1].kind !== 'allin') { if (line.length === 2 && line.every((x) => x.kind === 'raise')) short = p; else beside = true; return; }
    line.push({ seat: p, kind: as === 'check' ? 'call' : as === 'call' ? (broke && line.length === 1 && line[0].kind === 'raise' ? 'allin' : 'call') : as === 'allin' ? 'allin' : 'raise' });
  };

  const heroPreflop = async (): Promise<void> => {
    const p = hero, cls = plan.cls[p], can = legal(s), all = s.bet[p] + s.behind[p];
    // he is asked at once: what the solution offers does not depend on solving it, which goes on while he thinks
    const o = offered(p), solving = o ? fromSolution(p) : Promise.resolve(null);
    solving.catch(() => {}); // it fails where it is awaited
    const at = (k: PfAction) => o?.kinds.indexOf(k) ?? -1;
    const sizeOf = at('raise') >= 0 ? o!.to[at('raise')] : line.length ? standardRaise(p) : rules.openBb;
    const options: PlayOption[] = [], kinds: PfAction[] = [], tos: number[] = [];
    const add = (kind: PfAction, as: ActionKind, to: number) => { options.push({ label: wordOf(as, to, to - s.bet[p]), kind: as, adds: Math.max(0, to - s.bet[p]) }); kinds.push(kind); tos.push(to); };
    if (can.fold) add('fold', 'fold', s.bet[p]);
    // a call for his last chips is an all-in to some decisions of the solution
    add(at('call') < 0 && at('allin') >= 0 && !can.raise && can.call >= s.behind[p] - 1e-9 ? 'allin' : 'call', can.check ? 'check' : 'call', s.bet[p] + can.call);
    if (can.raise && sizeOf >= can.raise.min - 1e-9 && sizeOf < ALLIN_FROM * reachOf(p)) add('raise', 'raise', sizeOf);
    if (can.raise) add('allin', 'allin', all);
    if (rules.autoFold && o && !beside && can.fold) {
      show({ waiting: 'Đang xem tay này có fold rõ không…' });
      const d = await solving, x = d && scoreHero(d, cls, 'fold', 0, kinds), others = x?.loss?.filter((y, i) => kinds[i] !== 'fold' && Number.isFinite(y)) ?? [];
      if ((x?.freq?.[0] ?? 0) >= 0.995 && others.length && Math.min(...others) >= CLEAR_FOLD_BB) { v = { ...v, autoFolded: true }; move(p, 'fold', 0); show(); return; }
    }
    early = null;
    let thinking = true;
    solving.then((d) => { if (d && thinking) early = flopAhead(d); }).catch(() => {});
    const pot = potFor(p), size: SizeRange | undefined = can.raise && can.raise.min < ALLIN_FROM * all ? { kind: 'raise', min: round1(can.raise.min), max: can.raise.max, base: { level: s.level, pot: pot + can.call } } : undefined;
    const ungraded = o ? (beside ? BESIDE : undefined) : off ? OFF_LINE : NO_NODE, first = !line.length;
    const plain = o ? options.filter((_, i) => o.kinds.indexOf(kinds[i]) < 0).map((x) => x.label.replace(/ .*/, '')) : [];
    /** The biggest open the solution has for his stack. */
    const most = Math.min(OPEN_MAX, Math.floor((10 * live[p]) / SMALL_OPEN_ROOM + 1e-6) / 10);
    const sizes = !size ? '' : first && at('raise') >= 0 ? `Cỡ tự nhập được chấm từ ${OPEN_MIN} tới ${bb(most)}.` : at('raise') >= 0 ? `Cỡ tự nhập chỉ được chấm khi gần ${bb(sizeOf)}.` : 'Cỡ tự nhập không được chấm.';
    const note = o && !beside ? [plain.length ? `${plain.join(', ')} ở đây không được chấm.` : '', sizes].filter(Boolean).join(' ') : '';
    const c = await ask({ street: 'preflop', options, pot, toCall: can.call, ...(size ? { size } : {}), ...(ungraded ? { ungraded } : {}), ...(note ? { note } : {}) });
    let kind: PfAction, to: number, chosen: number;
    if (typeof c === 'number') { kind = kinds[c]; to = tos[c]; chosen = c; }
    else {
      to = c.to;
      kind = to > ALLIN_FROM * all ? 'allin' : 'raise';
      const same = kinds.findIndex((x, i) => x === kind && (x === 'allin' || Math.abs(tos[i] - to) < 0.051));
      chosen = same >= 0 ? same : options.push({ label: WORD.raise(to, to - s.bet[p]), kind: 'raise', adds: to - s.bet[p] }) - 1;
    }
    thinking = false;
    if (kind !== 'call') dropFlop();
    show({ waiting: 'Đang chấm lựa chọn của bạn…' });
    const d = await solving, std = sizeOf;
    let score = d ? scoreHero(d, cls, kind, first && kind === 'raise' ? std : to, kinds) : null, played = d;
    if (kind === 'raise' && first) {
      openAt = Math.min(OPEN_MAX, Math.max(OPEN_MIN, round1(to)));
      off = Math.abs(to - openAt) > 0.051;
      if (Math.abs(to - std) > 0.05) {
        show({ waiting: 'Đang giải với cỡ open của bạn…' });
        played = off ? null : await fromSolution(p);
        score = played && d && score?.grade ? ownOpen(d, played, cls, score, kinds) : noScore(off ? NO_REASON.size : score?.reason);
      }
    } else if (kind === 'raise' && Math.abs(to - std) > SIZE_OFF * std) off = true;
    if (beside) score = noScore(BESIDE);
    // his own size near the solution's is one more option, worth the same
    if (score?.loss && score.lost !== undefined && chosen === score.loss.length) score = { ...score, loss: [...score.loss, score.lost], freq: score.freq && [...score.freq, NaN] };
    v = { ...v, decisions: [...v.decisions, {
      who: 'hero', street: 'preflop', options, chosen, pot, title: titleOf(), freq: score?.freq ?? null, loss: score?.loss ?? null, grade: score?.grade ?? null, ...(score?.best !== undefined ? { best: score.best } : {}), ...(score?.close?.some((x) => x >= 0.005) ? { close: score.close } : {}),
      ...(score?.grade ? costOf(score.loss!, chosen, d!.chip) : { reason: score?.reason ?? ungraded ?? NO_PREFLOP }),
    }] };
    const known = played && played.kinds.includes(kind) && !off ? played : null;
    if (!known && kind !== 'fold') guessed[p] = true;
    follow(p, known ?? heroRule(kind), kind);
    noteLine(p, move(p, kind, to));
    show();
  };
  const titleOf = (): string => {
    if (!line.length) return s.level > 1 + 1e-9 ? 'Preflop' : 'Mọi người fold tới bạn';
    const word: Record<LineAct['kind'], string> = { call: 'call', raise: 'raise', allin: 'all-in' };
    const said = line.map((x, i) => `${x.seat === hero ? 'bạn' : plan.labels[x.seat]} ${i === 0 && x.kind === 'call' ? 'limp' : word[x.kind]}`).join(', ');
    return line.some((x) => x.seat === hero) ? said[0].toUpperCase() + said.slice(1) : `Gặp ${said}`;
  };
  /** His own open size against the solution's: what it earns less than the usual one is added to the loss of the raise. */
  const ownOpen = (d: Decide, mine: Decide, cls: number, x: Scored, shown: PfAction[]): Scored => {
    const worth = (y: Decide) => { const o = y.res!.open, a = o.actions.indexOf('raise'); return a < 0 ? NaN : o.ev[a][cls] - o.ev[o.actions.indexOf('fold')][cls]; };
    const less = Math.max(0, worth(d) - worth(mine)), i = shown.indexOf('raise');
    if (i < 0 || !Number.isFinite(less)) return noScore(NO_REASON.size, x.freq);
    // his size is one more option beside the usual raise
    const lost = x.loss![i] + less;
    return { ...x, loss: [...x.loss!, lost], freq: x.freq && [...x.freq, NaN], grade: less < 0.02 ? x.grade : gradeOf(lost, x.freq?.[i] ?? 0) };
  };
  /** The hero's grade before the flop, by option shown. */
  const scoreHero = (d: Decide, cls: number, kind: PfAction, to: number, shown: PfAction[]): Scored => {
    const i = d.kinds.indexOf(kind), freq = d.freq(cls), sol = atKey(d.res!, d.key!)!;
    const by = (x: ArrayLike<number>) => shown.map((k) => { const a = d.kinds.indexOf(k); return a < 0 ? NaN : x[a]; });
    if (i < 0) return noScore('lời giải không có lựa chọn này', by(freq));
    if (kind === 'raise' && Math.abs(to - d.to[i]) > SIZE_OFF * d.to[i]) return noScore(NO_REASON.size, by(freq));
    const node = studyNode(d.key!, d.res!.k), facesJam = d.kinds.length === 2 && d.kinds.includes('call');
    if (node) {
      const r = preflopReport(d.res!, node);
      if (r.reach && r.reach[cls] < 0.005 && !facesJam) return noScore(NO_REASON.offRange);
      const x = scorePreflop(r, cls, i), best = shown.indexOf(d.kinds[x.best]);
      return { grade: x.grade, loss: by(x.losses).map((y, a) => (d.kinds.indexOf(shown[a]) === i ? x.lossBb : y)), freq: by(freq), lost: x.lossBb, ...(best >= 0 ? { best } : {}), close: by(x.ev.map((e, a) => (a !== x.best && x.losses[a] === 0 ? Math.max(0, x.ev[x.best] - e) : 0))) };
    }
    const ev = sol.ev.map((e) => e[cls]), top = Math.max(...ev), loss = ev.map((e) => top - e);
    if (!ev.every(Number.isFinite) || freq.some((f, a) => f >= 0.25 && loss[a] >= 0.3)) return noScore(NO_REASON.unstable, by(freq));
    return { grade: gradeOf(loss[i], freq[i]), loss: by(loss), freq: by(freq), lost: loss[i] };
  };
  /** Seat p took action i of its decision: his range is now what plays it. */
  const follow = (p: number, d: Decide, kind: PfAction) => { reach[p] = reachAfter(p, d, kind); };
  const reachAfter = (p: number, d: Decide, kind: PfAction): Float64Array<ArrayBuffer> => {
    const i = d.kinds.indexOf(kind), next = reach[p].map((x, h) => x * d.freq(h)[i]);
    // an action nobody takes tells nothing about the hand
    const size = (r: Float64Array) => r.reduce((a, x, h) => a + x * HAND_CLASSES[h].combos.length, 0);
    return size(next) > 1e-3 * size(reach[p]) ? next : reach[p];
  };

  /** Two players and the board: the game of the streets, solved live. */
  const spotOf = (at: Betting, weights: Float64Array[], board: number[], raiser: number | null) => {
    const villain = playersIn(at).find((p) => p !== hero)!, heroIp = inPosition(n, villain, hero), seatOf = (p: 0 | 1) => ((p === 1) === heroIp ? hero : villain);
    const range = (p: 0 | 1) => rangeOn(weights[seatOf(p)], board, plan.cards[seatOf(p)], board.length === 3 ? FLOP_FLOOR : 0.002);
    const pot = antes + at.paid.reduce((a, x) => a + x, 0), deep = Math.min(at.behind[hero], at.behind[villain]);
    /** Near the money: what the results of a street that starts with this pot and stack are worth in prizes. */
    const worthOf = (pot: number, stack: number) => (icm ? resultWorth({ pot, stack, behind: at.behind.map((x, q) => (q === hero || q === villain ? x - (deep - stack) : x)), seats: [seatOf(0), seatOf(1)], util: utility().util }) : undefined);
    const base = { board, pot, stack: deep, ranges: [range(0), range(1)] as [Float64Array, Float64Array], utility: worthOf(pot, deep) };
    const oopRaised = raiser !== null && seatOf(0) === raiser;
    /** The hero acts first and did not raise last: he is asked before the solve, which has no bet for him here. */
    const opens = board.length === 3 && !heroIp && !oopRaised;
    return { villain, heroIp, seatOf, base, worthOf, oopRaised, opens, flop: () => liveFlop(base, oopRaised || (raiser === null && !opens && base.stack < DEEP_POTS * base.pot)) };
  };
  const lastRaiser = () => line.filter((x) => x.kind !== 'call').pop()?.seat ?? null;
  /** The flop solve begun while the hero still thinks about a call that would end the betting. */
  let early: { stop: AbortController; solve: ReturnType<PlayDeps['solve']> } | null = null;
  const dropFlop = () => { early?.stop.abort(); early = null; };
  const beginFlop = (config: PostflopConfig): NonNullable<typeof early> => {
    const stop = new AbortController(), solve = deps.solve(config, FLOP_LIMITS, stop.signal);
    solve.catch(() => {}); // it fails where it is awaited
    return { stop, solve };
  };
  const flopAhead = (d: Decide): typeof early => {
    const next = act(s, { kind: legal(s).check ? 'check' : 'call' });
    if (next.turn !== null || playersIn(next).length !== 2 || allInHand(next)) return null;
    const weights = reach.map((r, p) => classesToCombos(p === hero ? reachAfter(p, d.kinds.includes('call') ? d : heroRule('call'), 'call') : r));
    const { flop } = spotOf(next, weights, plan.board.slice(0, 3), lastRaiser());
    return beginFlop(flop());
  };

  if (from) {
    const paid = [...from.paid];
    s = { ...s, bet: paid, paid: [...paid], behind: live.map((x, p) => Math.max(0, x - paid[p])), inHand: [...from.inHand], turn: null };
    from.reach.forEach((r, p) => { reach[p] = Float64Array.from(r); guessed[p] = true; });
    for (const a of from.acts) said(a.seat, a.text);
  }
  show();
  while (s.turn !== null) {
    const p = s.turn;
    if (p === hero) { await heroPreflop(); continue; }
    if (line.length) show({ waiting: line[0].seat === hero || s.inHand[hero] ? 'Đối thủ đang nghĩ…' : 'Bàn đang đánh nốt ván…' });
    const sol = line.length ? await fromSolution(p) : await firstIn(p), d = sol ?? byRule(p);
    const i = botChoice(d.freq(plan.cls[p]), rand);
    if (!sol && d.kinds[i] !== 'fold') guessed[p] = true;
    follow(p, d, d.kinds[i]);
    noteLine(p, move(p, d.kinds[i], d.to[i]));
    if (playersIn(s).length === 1) break;
    show();
  }

  // ---- the streets
  const nextBoard = () => { s = nextStreet(s); const len = v.board.length ? v.board.length + 1 : 3; v = { ...v, board: plan.board.slice(0, len), street: STREETS[len - 3], seats: v.seats.map((x) => ({ ...x, last: '' })) }; };
  let combos: Float64Array[] | null = null;
  while (playersIn(s).length > 1 && !allInHand(s) && v.board.length < 5) {
    const raiser = lastRaiser();
    combos ??= reach.map((r) => classesToCombos(r));
    nextBoard();
    const ps = playersIn(s), deep = ps.filter((p) => s.behind[p] > 1e-9);
    // the hero is out: the others play on by the rule of thumb
    if (s.inHand[hero] && ps.length === 2 && deep.length === 2) {
      if (await headsUp(combos, v.board.length === 3 ? raiser : null)) break;
      continue;
    }
    await watched();
    await manyWay(combos);
  }
  return finish();

  /** Shows the table. He is all-in and two or more others still bet for the side pot: he sees each of their moves and streets. */
  async function watched(): Promise<void> {
    const on = s.inHand[hero] && s.behind[hero] < 1e-9 && !v.result;
    const more = playersIn(s).filter((p) => p !== hero && s.behind[p] > 1e-9).length > 1;
    show(on ? { runout: more ? 'Bạn đã all-in. Những người còn chip vẫn cược tiếp cho side pot.' : 'Bạn đã all-in, chờ người còn lại.', waiting: undefined, status: 'think' } : {});
    if (on) await deps.pause?.();
  }

  /** Two players: the streets of the bot game, solved live. False: only this street was played, by the rule of thumb. */
  async function headsUp(weights: Float64Array[], raiser: number | null): Promise<boolean> {
    const board = v.board, { villain, heroIp, seatOf, base, worthOf, oopRaised, opens, flop } = spotOf(s, weights, board, raiser);
    let mine: string | null = null;
    if (opens) {
      early ??= beginFlop(flop());
      const m = await askStreet(raiser === null ? GUESSED : LEAD);
      if (m.kind !== 'call') {
        dropFlop();
        guessed[hero] = true;
        move(hero, m.kind, m.to);
        show();
        await manyWay(weights, LEAD);
        return false;
      }
      mine = WORD.check(0, 0);
    }
    const before = v;
    const { pot, stack: behind } = base, who = (p: 0 | 1): Who => (seatOf(p) === hero ? 'hero' : 'bot'), at = (w: Who) => (w === 'hero' ? hero : villain);
    const PRICED = `Chỉ chấm fold và call, khi đúng sai rõ ràng theo range ước lượng${icm ? ' và ICM' : ''}.`;
    const sb: Betting = s, none = guessed[hero] || guessed[villain] ? GUESSED : undefined;
    const askSolved = (a: Ask) => ask({ street: a.street, options: a.options, pot: a.pot, toCall: a.toCall, ...(a.size ? { size: a.size } : {}), ...(none && a.toCall > 0 && (a.street === 'river' || (a.pot + a.toCall - pot) / 2 >= behind - 0.051) ? { note: PRICED } : none ? { ungraded: none } : a.street === 'flop' && a.size ? { note: `Ở flop, ${a.options.some((o) => o.kind === 'allin') ? '' : 'all-in và '}cỡ tự nhập không được chấm.` } : {}) });
    /** He raised last before the flop: the villain checks to him, or he is first. What he can do is known before the solve, so he is asked while it runs. */
    let chose: { options: PlayOption[]; c: Choice } | null = null;
    if (board.length === 3 && raiser === hero) {
      early ??= beginFlop(flop());
      if (heroIp) said(villain, WORD.check(0, 0));
      const { options, size } = firstBets(flop());
      chose = { options, c: await askSolved({ street: 'flop', options, pot, toCall: 0, ...(size ? { size } : {}) }) };
    }
    if (chose) mine = typeof chose.c === 'number' ? chose.options[chose.c].label : WORD[chose.c.to > ALLIN_FROM * behind ? 'allin' : 'bet'](chose.c.to, 0);
    show({ waiting: board.length === 3 ? `${mine ? `Bạn chọn ${mine}. ` : ''}Đang giải flop, có thể tới 30 giây…` : 'Đang giải…' });
    const config = (own: Parameters<typeof liveConfig>[0]['own']): PostflopConfig => (board.length === 3 ? flop() : liveConfig({ ...base, own }));
    const skew = { player: (who(0) === 'bot' ? 0 : 1) as 0 | 1, skew: {} };
    let phase: Awaited<ReturnType<typeof livePhase>>;
    try {
      phase = await livePhase({ solve: (c, l) => (early ? early.solve : deps.solve(c, l)) }, config, board.length === 3 ? FLOP_LIMITS : LIVE_LIMITS[STREETS[board.length - 3] as 'turn' | 'river'], skew);
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') throw e;
      // too big for the device: the street is played by the rule of thumb instead of ending the tournament
      early = null;
      if (chose) {
        // what he chose while it was being solved still stands
        const { options, c } = chose, to = typeof c === 'number' ? options[c].adds : c.to;
        v = before;
        if (heroIp) move(villain, 'call', 0);
        const all = typeof c === 'number' ? options : [...options, { label: WORD.bet(to, to), kind: 'bet' as const, adds: to }], i = typeof c === 'number' ? c : options.length;
        unsolved(all, i, pot, NO_SOLVE);
        move(hero, to < 1e-9 ? 'call' : all[i].kind === 'allin' ? 'allin' : 'raise', to);
        show();
      } else if (opens) move(hero, 'call', 0);
      await manyWay(weights, NO_SOLVE);
      return false;
    }
    if (board.length === 3) delete phase.again; // a flop takes too long to solve twice: other sizes are answered as the nearest one
    const maxRough = Math.max(1.5 * MAX_ROUGH, (100 * ROUGH_BB) / pot);
    early = null;
    const first: PlayView = {
      seed: 0, spot: PLAY_SPOTS[0], opponent: GTO_BOT, hero: { seat: hero, cards: plan.cards[hero] }, bot: { seat: villain, cards: plan.cards[villain] }, heroOop: !heroIp, street: v.street, board: [...board],
      pot, bet: { hero: 0, bot: 0 }, stack: { hero: behind, bot: behind }, log: [], status: 'think', ask: null, result: null,
    };
    /**
     * A fold or a call that ends the betting, by its equity (read from what the solution says it wins) and the equity it needs. From guessed
     * ranges this is the only grade.
     */
    const byLosses = (d: PlayDecision, loss: number[]): Partial<TableDecision> | null => {
      const f = d.options.findIndex((o) => o.kind === 'fold'), c = d.options.findIndex((o) => o.kind === 'call'), kind = d.options[d.chosen].kind;
      if (f < 0 || c < 0) return null;
      if (kind !== 'fold' && kind !== 'call') return { reason: RAISES, loss: null };
      const call = d.options[c].adds, more = loss[f] - loss[c], all = (d.pot + call - pot) / 2, mine = all - call, raise = d.options.length > 2;
      if (d.street !== 'river' && all < behind - 0.051) return null;
      const has = (q: number) => (q === hero ? mine : q === villain ? all : 0);
      const spot: CallSpot = { hero, rivals: [villain], behind: sb.behind.map((x, q) => x - has(q)), paid: sb.paid.map((x, q) => x + has(q)), antes, call };
      const { need, swing } = callPrice(spot, worth());
      return byPrice({ spot, have: Math.min(1, Math.max(0, need + more / swing)), pot: d.pot, chosen: kind, options: d.options, sure: !guessed[hero] && !guessed[villain], raise: raise && Math.min(loss[f], loss[c]) > POT_LIMITS.noise * d.pot });
    };
    /** The view of the bot game, on this table. */
    const mirror = (x: PlayView) => {
      const bets = s.bet.map(() => 0), left = [...s.behind], put = [...sb.paid];
      for (const w of ['hero', 'bot'] as const) { const q = at(w), spent = behind - x.stack[w]; bets[q] = x.bet[w]; left[q] = sb.behind[q] - spent; put[q] = sb.paid[q] + spent; }
      s = { ...s, bet: bets, behind: left, paid: put };
      const acts = x.log.map((d): TableAct => ({ seat: at(d.who), street: d.street, text: d.options[d.chosen].label }));
      const decisions = x.log.filter((d) => d.who === 'hero' && d.options.length > 1).map((d): TableDecision => {
        const why = none ?? (d.noGrade && NO_REASON[d.noGrade]), priced = (none || icm) && !d.noGrade && d.loss ? byLosses(d, d.loss) : null;
        if (priced && none) return { ...d, title: `${STREET_WORD[d.street]}, pot ${bb(d.pot)}`, freq: null, grade: null, ...priced };
        return { ...d, title: `${STREET_WORD[d.street]}, pot ${bb(d.pot)}`, ...(why ? { grade: null, reason: why, ...(none ? { freq: null } : {}) } : d.grade && d.loss ? { ...costOf(d.loss, d.chosen, icm ? utility().chipValue : undefined), ...(priced?.how ? { how: priced.how } : {}) } : {}) };
      });
      const lastOf = (q: number) => acts.filter((a) => a.seat === q && a.street === x.street).pop()?.text ?? '';
      v = { ...v, street: x.street, board: x.board, acts: [...before.acts, ...acts], decisions: [...before.decisions, ...decisions], seats: v.seats.map((y, q) => ({ ...y, last: lastOf(q) })) };
    };
    const t = openTable({
      show: (x) => { mirror(x); show({ status: 'think', ask: null, waiting: x.status === 'think' ? 'Đối thủ đang nghĩ…' : undefined }); },
      choose: async (x) => {
        mirror(x);
        const a = x.ask!, was = chose;
        chose = null;
        return was && was.options.map((o) => o.label).join() === a.options.map((o) => o.label).join() ? was.c : askSolved(a);
      },
    }, first, { hero: behind, bot: behind }, pot);
    const deck = plan.board.slice(board.length);
    /** The turn or river that could not be solved. */
    let failed: unknown = null;
    const solve = (c: PostflopConfig, l: SolveLimits) => deps.solve(c, l).catch((e) => { failed = e; throw e; });
    const end = await playStreets(t, phase, { deps: { solve }, rand, opponent: GTO_BOT, seat: who, worth: worthOf, leader: raiser === null ? null : oopRaised ? 0 : 1, draw: () => deck.shift()!, maxRough, maxJam: 2.5 }).catch((e) => {
      if (e !== failed || (e as Error)?.name === 'AbortError') throw e;
      return null;
    });
    mirror(t.v);
    if (!end) {
      // the new street is open and nobody has acted: it is played by the rule of thumb, from the ranges that left the first solved street
      for (const p of [0, 1] as const) {
        const w = (weights[seatOf(p)] = new Float64Array(NUM_COMBOS));
        phase.sol.hands[p].forEach((h, i) => { w[comboIndex(...h.cards)] = phase.reach[p][i]; });
      }
      s = nextStreet(s);
      show();
      await manyWay(weights, NO_SOLVE);
      return false;
    }
    if (end !== 'showdown') s = { ...s, inHand: s.inHand.map((x, p) => x && p !== at(end.folder)) };
    return true;
  }

  /** The hero's turn on a street without a solution: every option of a table, no grade. */
  async function askStreet(why: string, weights?: Float64Array[]): Promise<{ kind: PfAction; to: number }> {
    const p = hero, can = legal(s), pot = potFor(p), all = s.bet[p] + s.behind[p], bet = s.level < 1e-9;
    const options: PlayOption[] = [], tos: number[] = [], kinds: PfAction[] = [];
    const add = (kind: PfAction, as: ActionKind, to: number) => { options.push({ label: WORD[as](to, to - s.bet[p]), kind: as, adds: Math.max(0, to - s.bet[p]) }); tos.push(to); kinds.push(kind); };
    if (can.fold) add('fold', 'fold', s.bet[p]);
    add('call', can.check ? 'check' : 'call', s.bet[p] + can.call);
    if (can.raise) {
      for (const x of bet ? [0.33, 0.66] : [0.6]) {
        const to = Math.min(can.raise.max, Math.max(can.raise.min, round1(bet ? x * pot : s.level + x * (pot + can.call))));
        if (to < ALLIN_FROM * reachOf(p) && !tos.slice(1).includes(to)) add('raise', bet ? 'bet' : 'raise', to);
      }
      add('allin', 'allin', all);
    }
    const size: SizeRange | undefined = can.raise && can.raise.min < ALLIN_FROM * all ? { kind: bet ? 'bet' : 'raise', min: round1(can.raise.min), max: all, base: { level: s.level, pot: pot + can.call } } : undefined;
    const closes = closingCall(p);
    const c = await ask({ street: v.street, options, pot, toCall: can.call, ...(size ? { size } : {}), ...(closes ? { note: `Chỉ chấm fold và call, khi đúng sai rõ ràng theo range ước lượng${icm ? ' và ICM' : ''}.` } : { ungraded: why }) });
    const to = typeof c === 'number' ? tos[c] : c.to, kind: PfAction = typeof c === 'number' ? kinds[c] : 'raise';
    const chosen = typeof c === 'number' ? c : options.push({ label: WORD[bet ? 'bet' : 'raise'](to, to - s.bet[p]), kind: bet ? 'bet' : 'raise', adds: to - s.bet[p] }) - 1;
    if (closes && weights && (kind === 'fold' || kind === 'call')) {
      const have = shareAgainst(plan.cards[p], v.board, closes.rivals.map((q) => weights[q]), rand);
      addDecision({ options, chosen, pot }, byPrice({ spot: closes, have, pot, chosen: kind, options, sure: false, raise: !!can.raise && have >= RAISE_TOO, catches: boardStrength(v.board).rank[comboIndex(...plan.cards[p])] >= 0.5 }));
    } else unsolved(options, chosen, pot, closes ? RAISES : why);
    return { kind, to };
  }
  /** His choice on a street without a solution. */
  function unsolved(options: PlayOption[], chosen: number, pot: number, reason: string) { addDecision({ options, chosen, pot }, { reason }); }
  function addDecision(d: Pick<TableDecision, 'options' | 'chosen' | 'pot'>, score: Partial<TableDecision>) {
    const people = playersIn(s).length;
    v = { ...v, decisions: [...v.decisions, { who: 'hero', street: v.street, title: `${STREET_WORD[v.street]}, pot ${bb(d.pot)}${people > 2 ? `, ${people} người` : ''}`, freq: null, loss: null, grade: null, ...d, ...score }] };
  }
  /** The hero's call when it ends the betting for good (the river, or all-in) and every rival has as much in the pot as he will; else null. */
  function closingCall(p: number): CallSpot | null {
    const { call } = legal(s);
    if (call < 1e-9) return null;
    const next = act(s, { kind: 'call' }), rivals = playersIn(s).filter((q) => q !== p);
    if (next.turn !== null || (v.board.length < 5 && !allInHand(next)) || rivals.some((q) => s.paid[q] < next.paid[p] - 1e-6)) return null;
    return { hero: p, rivals, behind: s.behind, paid: s.paid, antes, call };
  }
  /** Grade of a fold or a call that ends the betting, by the equity it has and needs. `sure`: the equity comes from the solution. */
  function byPrice(o: { spot: CallSpot; have: number; pot: number; chosen: 'fold' | 'call'; options: PlayOption[]; sure: boolean; /** A raise may be better than both. */ raise: boolean; /** By the rule of thumb: the hand beats bluffs, and how often players bluff into several is not known. */ catches?: boolean }): Partial<TableDecision> {
    const { need, swing } = callPrice(o.spot, worth()), chips = o.spot.call / (o.pot + o.spot.call), pc = (x: number) => (!o.sure && x < 0.05 ? 'dưới 5%' : `${Math.round(100 * x)}%`);
    const gap = o.have - need, right = gap >= 0 ? 'call' : 'fold';
    const how = `${o.sure ? 'Bạn có' : 'Theo range ước lượng bạn có'} ${pc(o.have)} equity, call cần ${Math.round(100 * need)}%${icm ? ` khi tính ICM (chỉ tính chip: ${Math.round(100 * chips)}%)` : ''}.`;
    if (!Number.isFinite(o.have)) return { reason: GUESSED };
    if (!o.sure && Math.abs(gap) < CLEAR_CALL) return { reason: TOO_CLOSE, how };
    if (gap < 0 && o.catches) return { reason: 'chưa biết đối thủ bluff bao nhiêu ở đây', how };
    if (o.chosen === right && o.raise) return { reason: `${right} hơn ${right === 'call' ? 'fold' : 'call'}, nhưng raise có thể còn tốt hơn`, how };
    // the rule of thumb bets by chips; against one who counts the prizes too, calls between the two prices are part of a good strategy
    if (icm && o.chosen === 'call' && gap <= -CLOSE_CALL && o.have >= chips - CLOSE_CALL) return { reason: 'đủ giá theo chip, thiếu theo ICM; đối thủ ở đây chơi theo quy tắc gần đúng, không tính ICM', how };
    const diff = o.sure && Math.abs(gap) < CLOSE_CALL ? 0 : gap * swing;
    const loss = o.options.map((x) => (x.kind === 'fold' ? Math.max(0, diff) : x.kind === 'call' ? Math.max(0, -diff) : NaN)), chosen = o.options.findIndex((x) => x.kind === o.chosen);
    const grade = potGrade(loss[chosen], o.pot, 0);
    return { loss, how, grade: o.sure && !diff ? 'correct' : !o.sure && grade === 'blunder' ? 'mistake' : grade, ...costOf(loss, chosen, icm ? utility().chipValue : undefined) };
  }

  /** One street by the rule of thumb: three or more, or what the solution does not have. */
  async function manyWay(weights: Float64Array[], reason?: string): Promise<void> {
    for (const p of playersIn(s)) guessed[p] = true; // from here on the ranges are estimates
    const raiser = v.street === 'flop' ? lastRaiser() : null;
    const { rank, draw } = boardStrength(v.board);
    while (s.turn !== null) {
      const p = s.turn, can = legal(s), pot = potFor(p), all = s.bet[p] + s.behind[p], others = playersIn(s).length - 1;
      const price = can.call / (pot + can.call), bet = s.level < 1e-9, up = (x: number) => round1(bet ? x * pot : s.level + x * (pot + can.call));
      const fit = (x: number) => (can.raise ? Math.min(can.raise.max, Math.max(can.raise.min, x)) : all);
      if (p === hero) {
        const m = await askStreet(reason ?? (others > 1 ? MANY : WAS_MANY), weights);
        move(p, m.kind, m.to);
      } else {
        const before = raiser !== null && p !== raiser && s.inHand[raiser] && !s.acted[raiser] && s.behind[raiser] > 1e-9;
        const place = inRange(rank, weights[p]), f = (i: number) => postRule({ rank: rank[i], place: place[i], draw: !!draw[i], others, price, canRaise: !!can.raise, cbet: p === raiser, before, dry: playersIn(s).some((q) => q !== p && s.behind[q] < 1e-9 && s.bet[q] < 1e-9) });
        const mine = f(comboIndex(...plan.cards[p])), keys = ['passive', 'call', 'aggressive'] as const, i = botChoice(keys.map((k) => mine[k]), rand);
        const next = weights[p].map((x, c) => (rank[c] < 0 ? 0 : x * f(c)[keys[i]]));
        if (next.some((x) => x > 0)) weights[p] = next;
        move(p, (['fold', 'call', 'raise'] as const)[i], fit(up(0.6)));
      }
      await watched();
    }
  }

  /** Nobody can bet any more: the hands are opened and the rest of the board is dealt as at a table, one street after the other. */
  async function runOut(): Promise<void> {
    const inHand = playersIn(s), top = Math.max(...s.paid), p = s.paid.indexOf(top), back = top - Math.max(...s.paid.filter((_, q) => q !== p));
    // what nobody called goes back to him
    s = { ...s, paid: s.paid.map((x, q) => (q === p ? x - back : x)), behind: s.behind.map((x, q) => (q === p ? x + back : x)), bet: s.bet.map(() => 0) };
    const broke = inHand.filter((q) => s.behind[q] < 0.05);
    const who = broke.map((q) => (q === hero ? 'bạn' : plan.labels[q])).join(', ');
    const runout = broke.length === inHand.length ? 'Mọi người trong pot đã all-in, không còn ai cược được nữa.' : `${who[0].toUpperCase()}${who.slice(1)} đã all-in, ${broke.includes(hero) ? 'trong pot chỉ còn một người có chip, nên không còn ai để cược' : 'không còn ai có chip để cược với bạn'}.`;
    v = { ...v, seats: v.seats.map((x, q) => (s.inHand[q] ? { ...x, cards: plan.cards[q] } : x)) };
    for (let k = v.board.length; ; k = k ? k + 1 : 3) {
      show({ status: 'think', ask: null, waiting: undefined, runout, board: plan.board.slice(0, k), street: (['preflop', 'flop', 'turn', 'river'] as const)[Math.max(0, k - 2)] });
      await deps.pause?.();
      if (k === 5) return;
    }
  }

  async function finish(): Promise<TableView> {
    const inHand = playersIn(s), shown = inHand.length > 1, board = plan.board;
    if (shown && s.inHand[hero] && v.board.length < 5) await runOut();
    else v = { ...v, runout: undefined }; // the last bet was on the river: nothing was run out
    const { final, pots } = settle({
      stacks: plan.stacks, ante, anteType: plan.game.ante.type, bet: s.paid, inHand: s.inHand, score: (p) => evaluate([...plan.cards[p], ...board]),
    });
    const winners = new Set(pots.flatMap((x) => x.winners)), one = pots.length > 0 && winners.size === 1 ? [...winners][0] : null;
    const acts: SeatAct[] = plan.stacks.map((_, p) => (s.inHand[p] ? 'call' : 'fold'));
    if (!line.length && !shown && inHand[0] === n - 1) acts[n - 1] = 'walk';
    const result: HandResult = { shover: null, caller: null, acts, inHand, pots, final, winner: shown ? one : null, tie: shown && pots.every((x) => x.winners.length > 1) };
    if (shown) v = { ...v, board: [...board], street: 'river', seats: v.seats.map((x, p) => (s.inHand[p] ? { ...x, cards: plan.cards[p] } : x)) };
    s = { ...s, bet: s.bet.map(() => 0) };
    show({ status: 'done', ask: null, waiting: undefined, result });
    return v;
  }
}

const STREET_WORD: Record<PlayStreet, string> = { preflop: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River' };

/** The bets without the part of the biggest one that nobody matched. */
export const contested = (paid: readonly number[]): number => { const second = [...paid].sort((a, b) => b - a)[1]; return paid.reduce((a, x) => a + Math.min(x, second), 0); };

/** What a graded choice lost, what was at stake, and its share of the prizes when a bb is worth `chip` of them. */
const costOf = (loss: number[], chosen: number, chip?: number) => ({ lost: loss[chosen], stake: Math.max(...loss.filter(Number.isFinite)), ...(chip === undefined ? {} : { share: loss[chosen] * chip }) });

/** A range on a board, scaled to 1: no dead cards, no slivers under `floor`, the real hand kept in. */
export function rangeOn(weights: Float64Array, board: readonly number[], hand: readonly [number, number], floor: number): Float64Array {
  const out = new Float64Array(NUM_COMBOS), dead = new Set(board);
  let top = 0;
  const each = (f: (i: number) => void) => { for (let a = 0; a < 52; a++) for (let b = a + 1; b < 52; b++) if (!dead.has(a) && !dead.has(b)) f(comboIndex(a, b)); };
  each((i) => { top = Math.max(top, weights[i]); });
  each((i) => { const w = top > 0 ? weights[i] / top : 1; if (w >= floor) out[i] = w; });
  const own = comboIndex(...hand);
  out[own] = Math.max(out[own], 0.002);
  return out;
}

/** The flop game solved during play (`lead`: OOP may open the betting; a lead into the raiser takes three times as long to solve, so the hero's is played by the rule of thumb): a bet of a third of the pot, one raise that can be answered all-in, a 66 % bet on the later streets. */
export function liveFlop(o: { board: number[]; pot: number; stack: number; ranges: [Float64Array, Float64Array]; utility?: PostflopConfig['utility'] }, lead: boolean): PostflopConfig {
  const same = (bet: number[], raise: number[], maxRaises: number) => ({ betSizes: [bet, bet] as [number[], number[]], raiseSizes: [raise, raise] as [number[], number[]], maxRaises });
  const jam = o.stack <= 2.5 * o.pot ? [1000] : [];
  return { ...o, ...same([0.66], [0.5], 0), streets: { flop: { ...same([0.33, ...jam], [0.5, ...jam], 1), lastAllin: true } }, allinThreshold: 0.15, addAllin: false, donk: false, oopRaised: lead };
}

/** What the first to bet on a flop of `liveFlop` can do, as the solver will offer it (game.rs `options`): known before the solve. */
export function firstBets({ pot, stack, streets, allinThreshold }: PostflopConfig): { options: PlayOption[]; size: SizeRange | null } {
  const tos = streets!.flop!.betSizes[0].map((x) => (stack - x * pot < allinThreshold * (pot + 2 * x * pot) + 1e-9 ? stack : x * pot));
  const options = [0, ...new Set(tos)].map((x): PlayOption => { const kind: ActionKind = !x ? 'check' : x === stack ? 'allin' : 'bet', to = kind === 'bet' ? round1(x) : x; return { label: postflopLabel(kind, to), kind, adds: to }; });
  return { options, size: ownSize(0, 0, pot, stack) };
}
