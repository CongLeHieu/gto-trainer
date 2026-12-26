// Solved flops shipped with the bot game: a wide flop takes 30-60 s to solve in the browser, far too long to wait for in
// a hand, so scripts/build-flops.ts solves a representative set ahead (public/flops/<FLOP_SET_ID>/). A file holds the flop
// street only: strategies and the EV each action loses, per hand. The turn and river are solved live from the ranges that
// reach them (playHand.ts), with more bet sizes. Pure.
import { suitOf, cardToString, parseCards, rankOf } from '../cards';
import { isNum, isObject } from '../num';
import type { CalledPot } from '../preflop';
import { ACTION_KINDS, comboIndex, mapCard, PostflopNode, PostflopSolution, PostflopSolve, reachAlong, SuitMap } from '../postflop/postflop';
import { skewLead, skewStrategy } from '../postflop/skew';
import { Bot, BotId, BOTS_KEY } from './bots';
import type { PlaySpot } from './spots';

export const FLOP_FORMAT = 2;
/** Frequencies are stored in steps of 1/200, as in the preflop grid. */
const QUANT = 200;

/** Every way to rename the suits. */
export const SUIT_MAPS: readonly SuitMap[] = [0, 1, 2, 3].flatMap((a) => [0, 1, 2, 3].flatMap((b) => [0, 1, 2, 3].flatMap((c) => {
  const d = 6 - a - b - c;
  return a !== b && a !== c && b !== c ? [[a, b, c, d] as SuitMap] : [];
})));

const key = (cards: number[]) => cards.slice().sort((a, b) => b - a);
const compare = (a: number[], b: number[]) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

/** The 1,755 flops that differ by more than their suits' names, with the number of real flops each stands for. */
export function flopClasses(): { flop: number[]; count: number }[] {
  const seen = new Map<string, { flop: number[]; count: number }>();
  for (let a = 0; a < 52; a++) for (let b = a + 1; b < 52; b++) for (let c = b + 1; c < 52; c++) {
    const flop = SUIT_MAPS.map((m) => key([a, b, c].map((x) => mapCard(m, x)))).sort(compare)[0];
    const k = flop.join();
    const e = seen.get(k);
    if (e) e.count++;
    else seen.set(k, { flop, count: 1 });
  }
  return [...seen.values()];
}

/**
 * `n` flops standing for all 22,100, each equally likely: a systematic sample (every 22,100/n-th flop, starting at share
 * `offset` of a step) of the classes sorted by texture, so paired, suited and high-card flops come at about their real rate.
 */
export function sampleFlops(n: number, offset = 0.5, classes = flopClasses()): number[][] {
  const texture = (f: number[]) => {
    const pair = new Set(f.map(rankOf)).size < 3 ? 1 : 0;
    return [pair, new Set(f.map(suitOf)).size, ...f.map(rankOf)];
  };
  const sorted = classes.map((c) => ({ ...c, t: texture(c.flop) })).sort((x, y) => {
    const i = x.t.findIndex((v, k) => v !== y.t[k]);
    return i < 0 ? compare(x.flop, y.flop) : x.t[i] - y.t[i];
  });
  const total = sorted.reduce((s, c) => s + c.count, 0);
  const out: number[][] = [];
  let seen = 0;
  for (const c of sorted) {
    seen += c.count;
    while (out.length < n && ((out.length + offset) * total) / n < seen) out.push(c.flop);
  }
  return out;
}

export interface FlopFile {
  format: number;
  flop: string;
  pot: number;
  stack: number;
  iterations: number;
  exploitability: number;
  ev: [number, number];
  /** Base64 bytes per player: two cards, weight (u16, 1/65535) and equity (u8, 1/255) of each hand. */
  hands: [string, string];
  /** The bots the exploits were computed for (BOTS_KEY). */
  bots: string;
  nodes: FlopFileNode[];
}
interface FlopFileNode {
  t: PostflopNode['type'];
  x: [number, number];
  /** Decision: the player; fold: who folded. */
  p?: 0 | 1;
  /** Decision: [kind, to, child]. */
  a?: [number, number, number][];
  /** Decisions with a choice: base64 of the frequencies, [action][hand], then of the losses (see `lossTop`). */
  f?: string;
  l?: string;
  /** Loss of byte 255 (bb); byte b means lossTop * (b/255)^2, finer near zero, where it decides the grade. */
  lossTop?: number;
  /** Against each flawed bot in the other seat: the same losses against the best exploit, and their top. */
  e?: Partial<Record<BotId, [string, number]>>;
}

/** A flawed bot in seat `player` with the combo weights (postflop.ts order) it brings to this flop. */
export interface FlopBot { bot: Bot; player: 0 | 1; range: Float64Array }

/** A shipped flop: the solution of its flop street and, per decision node, what each action loses against the best (bb). */
export interface SolvedFlop {
  flop: number[];
  pot: number;
  stack: number;
  sol: PostflopSolution;
  /** By node id, [action][hand]; NaN where the hand cannot be graded. */
  loss: Map<number, Float64Array>;
  /** The same against the best exploit of the bot asked for (empty: the GTO bot, or the bot never plays this pot differently). */
  exploit: Map<number, Float64Array>;
}

const toBase64 = (b: Uint8Array): string => {
  let s = '';
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s);
};
const fromBase64 = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const round = (x: number) => Math.round(x * 1e4) / 1e4;

/** Frequencies of one hand as whole units that sum to QUANT. */
function toUnits(f: number[]): number[] {
  const u = f.map((x) => Math.round(x * QUANT));
  u[u.indexOf(Math.max(...u))] += QUANT - u.reduce((s, x) => s + x, 0);
  return u;
}

/** Loss of every action against the best one, per hand (NaN stays NaN). */
export function lossOf(ev: ArrayLike<number>, nh: number): Float64Array {
  const na = ev.length / nh, out = new Float64Array(ev.length);
  for (let h = 0; h < nh; h++) {
    let top = -Infinity;
    for (let a = 0; a < na; a++) top = Math.max(top, ev[a * nh + h]);
    for (let a = 0; a < na; a++) out[a * nh + h] = top - ev[a * nh + h];
  }
  return out;
}

/** Losses as bytes, 255 for NaN and for the loss `top`. */
function lossBytes(loss: Float64Array): [string, number] {
  const top = Math.max(1e-6, ...loss.filter((v) => !Number.isNaN(v)));
  return [toBase64(Uint8Array.from(loss, (v) => (Number.isNaN(v) ? 255 : Math.round(255 * Math.sqrt(v / top))))), round(top)];
}

/** The file of a finished flop solve, with the best exploits of `bots`. `lead`: a bet of OOP at the root is a donk bet. */
export function encodeFlop(solve: PostflopSolve, flop: number[], pot: number, stack: number, bots: readonly FlopBot[], lead: boolean): FlopFile {
  const sol = solve.result();
  /** The solution with the bot playing as it does: its range and its flaws. */
  const views = bots.map(({ bot, player, range }) => {
    const hands = sol.hands.slice() as PostflopSolution['hands'], equity = sol.hands[player].map((h) => h.equity);
    hands[player] = sol.hands[player].map((h) => ({ ...h, weight: range[comboIndex(...h.cards)] }));
    const nodes = sol.nodes.map((n, id) => (n?.type === 'decision' && n.player === player
      ? { ...n, strategy: skewStrategy(lead && id === 0 ? skewLead(bot.post.flop) : bot.post.flop, n.actions.map((a) => a.kind), equity, n.strategy) } : n));
    return { skew: { player, skew: bot.post }, id: bot.id, player, sol: { ...sol, hands, nodes } };
  });
  const ids = sol.nodes.flatMap((n, i) => (n ? [i] : []));
  const at = new Map(ids.map((id, i) => [id, i]));
  const paths = new Map<number, number[]>([[0, [0]]]);
  const nodes = ids.map((id): FlopFileNode => {
    const n = sol.nodes[id], x = n.x.map(round) as [number, number];
    if (n.type === 'fold') return { t: 'fold', x, p: n.folder };
    if (n.type !== 'decision') return { t: n.type, x };
    const path = paths.get(id)!;
    for (const a of n.actions) paths.set(a.child, [...path, a.child]);
    const node: FlopFileNode = { t: 'decision', x, p: n.player, a: n.actions.map((a) => [ACTION_KINDS.indexOf(a.kind), round(a.to), at.get(a.child)!]) };
    if (n.actions.length < 2) return node;
    const nh = sol.hands[n.player].length, na = n.actions.length;
    const f = new Uint8Array(na * nh);
    for (let h = 0; h < nh; h++) toUnits(n.actions.map((_, a) => n.strategy[a * nh + h])).forEach((u, a) => { f[a * nh + h] = u; });
    const loss = lossOf(solve.actionEv(id, reachAlong(sol, path)[1 - n.player]), nh);
    const [l, lossTop] = lossBytes(loss);
    const e = Object.fromEntries(views.filter((b) => b.player !== n.player).map((b) =>
      [b.id, lossBytes(lossOf(solve.actionEv(id, reachAlong(b.sol, path)[b.player], b.skew), nh))]));
    return { ...node, f: toBase64(f), l, lossTop, e };
  });
  const hands = sol.hands.map((hs) => toBase64(Uint8Array.from(hs.flatMap((h) => {
    const w = Math.round(h.weight * 65535);
    return [h.cards[0], h.cards[1], w >> 8, w & 255, Math.round(h.equity * 255)];
  })))) as [string, string];
  return {
    format: FLOP_FORMAT, flop: flop.map(cardToString).join(''), pot: round(pot), stack: round(stack), iterations: sol.iterations,
    exploitability: round(sol.exploitability), ev: sol.ev.map(round) as [number, number], hands, bots: BOTS_KEY, nodes,
  };
}

const damaged = () => new Error('Dữ liệu flop bị lỗi: hãy tải lại trang');

/** The three cards of a shipped flop, as solved. */
export function flopCards(file: unknown): number[] {
  if (!isObject(file) || file.format !== FLOP_FORMAT || typeof file.flop !== 'string') throw damaged();
  return parseCards(file.flop);
}

/** Decodes a shipped flop, its suits renamed by `suits`, with the exploits of `bot`. Throws when the file is damaged. */
export function decodeFlop(file: unknown, suits: SuitMap, bot: BotId = 'gto'): SolvedFlop {
  try {
    return decode(file, suits, bot);
  } catch {
    throw damaged();
  }
}

/** [action][hand] losses of a node; NaN for a hand that cannot be graded: the best action always has byte 0. */
function losses(text: string, top: number, na: number, nh: number): Float64Array {
  const b = fromBase64(text);
  if (b.length !== na * nh || !isNum(top)) throw damaged();
  const graded = Array.from({ length: nh }, (_, h) => Array.from({ length: na }, (_a, a) => b[a * nh + h]).some((x) => x < 255));
  return Float64Array.from(b, (x, i) => (graded[i % nh] ? top * (x / 255) ** 2 : NaN));
}

function decode(file: unknown, suits: SuitMap, bot: BotId): SolvedFlop {
  const flop = flopCards(file).map((c) => mapCard(suits, c));
  const f = file as unknown as FlopFile;
  if (!isNum(f.pot) || !isNum(f.stack) || !Array.isArray(f.hands) || !Array.isArray(f.nodes)) throw damaged();
  const hands = f.hands.map((s) => {
    const b = fromBase64(s);
    if (b.length % 5) throw damaged();
    return Array.from({ length: b.length / 5 }, (_, i) => ({
      cards: [mapCard(suits, b[5 * i]), mapCard(suits, b[5 * i + 1])] as [number, number],
      weight: (b[5 * i + 2] * 256 + b[5 * i + 3]) / 65535, ev: NaN, equity: b[5 * i + 4] / 255,
    }));
  }) as PostflopSolution['hands'];
  const loss = new Map<number, Float64Array>(), exploit = new Map<number, Float64Array>();
  const nodes = f.nodes.map((n, id): PostflopNode => {
    if (n.t === 'fold') return { type: 'fold', folder: n.p!, x: n.x };
    if (n.t === 'chance') return { type: 'chance', x: n.x, cards: [], children: [], suits: [] };
    if (n.t !== 'decision') return { type: n.t, x: n.x };
    const player = n.p!, nh = hands[player].length;
    const actions = n.a!.map(([kind, to, child]) => ({ kind: ACTION_KINDS[kind], to, child }));
    if (actions.length < 2) return { type: 'decision', player, x: n.x, actions, strategy: new Float64Array(nh).fill(1) };
    const freq = fromBase64(n.f!);
    if (freq.length !== nh * actions.length) throw damaged();
    loss.set(id, losses(n.l!, n.lossTop!, actions.length, nh));
    const e = n.e?.[bot];
    if (e) exploit.set(id, losses(e[0], e[1], actions.length, nh));
    return { type: 'decision', player, x: n.x, actions, strategy: Float64Array.from(freq, (u) => u / QUANT) };
  });
  return {
    flop, pot: f.pot, stack: f.stack, loss, exploit,
    sol: { iterations: f.iterations, exploitability: f.exploitability, ev: f.ev, nodeCount: nodes.length, hands, nodes },
  };
}

/** A solved flop in the chips of another pot: every bet keeps its share of the pot (heads-up, a shorter stack 3-bets smaller). */
export function fitPot(s: SolvedFlop, pot: number): SolvedFlop {
  if (Math.abs(s.pot - pot) < 1e-6) return s;
  const f = pot / s.pot, all = (l: SolvedFlop['loss']): SolvedFlop['loss'] => new Map([...l].map(([id, x]) => [id, x.map((y) => y * f)]));
  return {
    ...s, pot, stack: s.stack * f, loss: all(s.loss), exploit: all(s.exploit),
    sol: {
      ...s.sol, ev: s.sol.ev.map((x) => x * f) as typeof s.sol.ev,
      nodes: s.sol.nodes.map((n) => (n && {
        ...n, x: n.x.map((x) => x * f) as [number, number], ...(n.type === 'decision' ? { actions: n.actions.map((a) => ({ ...a, to: a.to * f })) } : {}),
      } as PostflopNode)),
    },
  };
}

/** The flop tree at another stack behind: its all-ins, and the answers to them, are for the real one. Smaller bets never reach it. */
export function fitStack(sol: PostflopSolution, from: number, to: number): PostflopSolution {
  if (Math.abs(from - to) < 1e-6) return sol;
  const at = (x: number) => (Math.abs(x - from) < 1e-3 ? to : x);
  return {
    ...sol,
    nodes: sol.nodes.map((n) => (n && {
      ...n, x: n.x.map(at) as [number, number], ...(n.type === 'decision' ? { actions: n.actions.map((a) => ({ ...a, to: at(a.to) })) } : {}),
    } as PostflopNode)),
  };
}

const POT_NAMES: Record<CalledPot, string> = { srp: 'srp', threeBetPot: '3bp', fourBetPot: '4bp', limpPot: 'limp', isoPot: 'iso' };
export const flopFileName = (spot: Pick<PlaySpot, 'id'>, pot: CalledPot, i: number): string => `${spot.id}-${POT_NAMES[pot]}-${String(i).padStart(2, '0')}`;

