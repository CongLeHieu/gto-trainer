// Solved flops shipped with the bot game: a wide flop takes 30-60 s to solve in the browser, far too long to wait for in
// a hand, so scripts/build-flops.ts solves a representative set ahead (public/flops/<FLOP_SET_ID>/). A file holds the flop
// street only: strategies and the EV each action loses, per hand. The turn and river are solved live from the ranges that
// reach them (playHand.ts), with more bet sizes. Pure.
import { suitOf, cardToString, parseCards, rankOf } from '../cards';
import { isNum, isObject } from '../num';
import type { CalledPot } from '../preflop';
import { ACTION_KINDS, mapCard, PostflopNode, PostflopSolution, PostflopSolve, reachAlong, SuitMap } from '../postflop/postflop';
import type { PlaySpot } from './spots';

export const FLOP_FORMAT = 1;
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
}

/** A shipped flop: the solution of its flop street and, per decision node, what each action loses against the best (bb). */
export interface SolvedFlop {
  flop: number[];
  pot: number;
  stack: number;
  sol: PostflopSolution;
  /** By node id, [action][hand]; NaN where the hand cannot be graded. */
  loss: Map<number, Float64Array>;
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

/** The file of a finished flop solve. */
export function encodeFlop(solve: PostflopSolve, flop: number[], pot: number, stack: number): FlopFile {
  const sol = solve.result();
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
    const f = new Uint8Array(na * nh), l = new Uint8Array(na * nh);
    for (let h = 0; h < nh; h++) toUnits(n.actions.map((_, a) => n.strategy[a * nh + h])).forEach((u, a) => { f[a * nh + h] = u; });
    const loss = lossOf(solve.actionEv(id, reachAlong(sol, path)[1 - n.player]), nh);
    const lossTop = Math.max(1e-6, ...loss.filter((v) => !Number.isNaN(v)));
    loss.forEach((v, i) => { l[i] = Number.isNaN(v) ? 255 : Math.round(255 * Math.sqrt(v / lossTop)); });
    return { ...node, f: toBase64(f), l: toBase64(l), lossTop: round(lossTop) };
  });
  const hands = sol.hands.map((hs) => toBase64(Uint8Array.from(hs.flatMap((h) => {
    const w = Math.round(h.weight * 65535);
    return [h.cards[0], h.cards[1], w >> 8, w & 255, Math.round(h.equity * 255)];
  })))) as [string, string];
  return {
    format: FLOP_FORMAT, flop: flop.map(cardToString).join(''), pot: round(pot), stack: round(stack), iterations: sol.iterations,
    exploitability: round(sol.exploitability), ev: sol.ev.map(round) as [number, number], hands, nodes,
  };
}

const damaged = () => new Error('Dữ liệu flop bị lỗi: hãy tải lại trang');

/** The three cards of a shipped flop, as solved. */
export function flopCards(file: unknown): number[] {
  if (!isObject(file) || file.format !== FLOP_FORMAT || typeof file.flop !== 'string') throw damaged();
  return parseCards(file.flop);
}

/** Decodes a shipped flop, its suits renamed by `suits`. Throws when the file is damaged. */
export function decodeFlop(file: unknown, suits: SuitMap): SolvedFlop {
  try {
    return decode(file, suits);
  } catch {
    throw damaged();
  }
}

function decode(file: unknown, suits: SuitMap): SolvedFlop {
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
  const loss = new Map<number, Float64Array>();
  const nodes = f.nodes.map((n, id): PostflopNode => {
    if (n.t === 'fold') return { type: 'fold', folder: n.p!, x: n.x };
    if (n.t === 'chance') return { type: 'chance', x: n.x, cards: [], children: [], suits: [] };
    if (n.t !== 'decision') return { type: n.t, x: n.x };
    const player = n.p!, nh = hands[player].length;
    const actions = n.a!.map(([kind, to, child]) => ({ kind: ACTION_KINDS[kind], to, child }));
    if (actions.length < 2) return { type: 'decision', player, x: n.x, actions, strategy: new Float64Array(nh).fill(1) };
    const freq = fromBase64(n.f!), lost = fromBase64(n.l!);
    if (freq.length !== nh * actions.length || lost.length !== freq.length) throw damaged();
    // the best action always has byte 0, so a hand with 255 everywhere is one that cannot be graded
    const graded = Array.from({ length: nh }, (_, h) => actions.some((_a, i) => lost[i * nh + h] < 255));
    loss.set(id, Float64Array.from(lost, (b, i) => (graded[i % nh] ? n.lossTop! * (b / 255) ** 2 : NaN)));
    return { type: 'decision', player, x: n.x, actions, strategy: Float64Array.from(freq, (u) => u / QUANT) };
  });
  return {
    flop, pot: f.pot, stack: f.stack, loss,
    sol: { iterations: f.iterations, exploitability: f.exploitability, ev: f.ev, nodeCount: nodes.length, hands, nodes },
  };
}

export const flopFileName = (spot: Pick<PlaySpot, 'id'>, pot: CalledPot, i: number): string => `${spot.id}-${pot === 'srp' ? 'srp' : '3bp'}-${String(i).padStart(2, '0')}`;

