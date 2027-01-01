// Postflop solver prototype (Phase 4, docs/POSTFLOP.md): typed wrapper around the Rust/WASM flop + turn + river solver in
// crates/postflop. Pure (no DOM): the worker (postflopWorker.ts) and the tests load the .wasm bytes and pass the module in.
// Chip amounts are in bb; player 0 = OOP (acts first), 1 = IP.
import { classOf, HAND_CLASSES } from '../hands';
import { encodeSkew, PlayerSkew } from './skew';
import type { ResultWorth } from './utility';

export const NUM_COMBOS = 1326;
const FORMAT_VERSION = 7;

/** Index of the two-card combo {a, b} in the canonical 1326 order (a < b, row by row), same as the Rust side. */
export function comboIndex(a: number, b: number): number {
  if (a > b) [a, b] = [b, a];
  return (a * (103 - a)) / 2 + (b - a - 1);
}

/** 169-class weights (hands.ts grid order, 0..1) -> 1326 combo weights. */
export function classesToCombos(range: ArrayLike<number>): Float64Array {
  const w = new Float64Array(NUM_COMBOS);
  for (const hc of HAND_CLASSES) {
    const x = range[hc.index] ?? 0;
    if (x > 0) for (const [a, b] of hc.combos) w[comboIndex(a, b)] = Math.min(1, x);
  }
  return w;
}

/** The worker keeps its last solve only: what it answers about an earlier one. */
export const STALE_SOLVE = 'Lời giải này không còn trong bộ nhớ: hãy bấm Giải lại';
export const STREETS = ['flop', 'turn', 'river'] as const;
export type Street = (typeof STREETS)[number];

/** Betting options of a street. */
export interface StreetSizes {
  /** Bet sizes as fractions of the pot, [OOP, IP]. */
  betSizes: [number[], number[]];
  /** Raise sizes as fractions of the pot after calling, [OOP, IP]. */
  raiseSizes: [number[], number[]];
  /** Raises allowed after the first bet of a street (0 = bet / call / fold only). */
  maxRaises: number;
  /** The last raise allowed can still be answered with an all-in (default false: only fold or call). */
  lastAllin?: boolean;
}

/** The sizes given here apply to every street without an entry in `streets`. */
export interface PostflopConfig extends StreetSizes {
  /** Pot at the start of the first street solved (bb). */
  pot: number;
  /** Effective stack behind at that point (bb). */
  stack: number;
  /** Three (flop + turn + river), four (turn + river) or five (river only) board cards (cards.ts encoding). */
  board: number[];
  /** Other sizes on some streets. */
  streets?: Partial<Record<Street, StreetSizes>>;
  /** A bet/raise leaving less than this x (pot after a call) behind becomes all-in. */
  allinThreshold: number;
  /** Add an all-in to every bet / raise decision (a size that reaches the stack is all-in anyway). */
  addAllin: boolean;
  /**
   * Whether OOP may lead into the previous street's aggressor (default true). After its own bet or a street checked
   * through, OOP can always bet.
   */
  donk?: boolean;
  /** Whether OOP bet or raised last before the first street solved (default false: IP did). */
  oopRaised?: boolean;
  /** 1326 combo weights per player, [OOP, IP]. */
  ranges: [ArrayLike<number>, ArrayLike<number>];
  /** What results are worth, [OOP, IP], when not their chips (ICM, bounties: utility.ts). Every EV is then in its units. */
  utility?: [ResultWorth, ResultWorth];
}

/** Street a board starts on. */
export const streetOf = (board: ArrayLike<number>): Street => STREETS[board.length - 3];

const BOARD_ERROR = 'Board phải có 3 lá (flop), 4 lá (turn) hoặc 5 lá (river) khác nhau';

export function encodeInput(c: PostflopConfig): Float64Array {
  // shape checks the flat layout cannot express (QA P4-0 T-1 / T-2): a wrong length would shift every later field
  if (!streetOf(c.board)) throw new Error(BOARD_ERROR);
  if (c.ranges.some((r) => r.length !== NUM_COMBOS)) throw new Error(`Range phải có đúng ${NUM_COMBOS} trọng số combo`);
  const v: number[] = [FORMAT_VERSION, c.pot, c.stack, c.allinThreshold, c.addAllin ? 1 : 0, c.donk === false ? 0 : 1, c.oopRaised ? 1 : 0, c.board.length, ...c.board];
  for (const street of STREETS) {
    const { betSizes, raiseSizes, maxRaises, lastAllin } = c.streets?.[street] ?? c;
    v.push(maxRaises, lastAllin ? 1 : 0);
    for (const p of [0, 1] as const) v.push(betSizes[p].length, ...betSizes[p], raiseSizes[p].length, ...raiseSizes[p]);
  }
  const worth = c.utility ? [c.utility[0].table.length, ...c.utility.flatMap((u) => [...u.ends, ...u.table])] : [0];
  const out = new Float64Array(v.length + 2 * NUM_COMBOS + worth.length);
  out.set(v);
  out.set(c.ranges[0], v.length);
  out.set(c.ranges[1], v.length + NUM_COMBOS);
  out.set(worth, v.length + 2 * NUM_COMBOS);
  return out;
}

export const ACTION_KINDS = ['fold', 'check', 'call', 'bet', 'raise', 'allin'] as const;
export type ActionKind = (typeof ACTION_KINDS)[number];

export interface PostflopHand { cards: [number, number]; weight: number; ev: number; equity: number }
export interface PostflopAction { kind: ActionKind; to: number; child: number }
/** A permutation of the four suits: suit s becomes `map[s]` (cards.ts encoding). */
export type SuitMap = readonly [number, number, number, number];
export const SAME_SUITS: SuitMap = [0, 1, 2, 3];
export const mapCard = (map: SuitMap, c: number): number => (c & ~3) | map[c & 3];
/** The card that `mapCard` takes to `c`. */
export const unmapCard = (map: SuitMap, c: number): number => (c & ~3) | map.indexOf(c & 3);

/** `x`: each player's chips put in since the start of the solve (all streets). */
export type PostflopNode =
  | {
    type: 'decision'; player: 0 | 1; x: [number, number]; actions: PostflopAction[];
    /** [action][hand]. */
    strategy: Float64Array;
  }
  | { type: 'fold'; folder: 0 | 1; x: [number, number] }
  | { type: 'showdown'; x: [number, number] }
  /** All-in called before the river: the remaining cards are dealt without more play. */
  | { type: 'runout'; x: [number, number] }
  /**
   * Deals the next street's card: `children[k]` follows `cards[k]`. Cards that only differ by a suit symmetry of the
   * spot share a child; the first of them is the card that child's strategies are written for, and `suits[k]` maps it
   * (and every hand below) to `cards[k]`. `suitsAlong` follows the maps down a line.
   */
  | { type: 'chance'; x: [number, number]; cards: number[]; children: number[]; suits: SuitMap[] };

export interface PostflopSolution {
  iterations: number;
  /** Exploitability of the average strategies, % of the starting pot. */
  exploitability: number;
  /** Expected chips (start-of-solve basis: the pot belongs to nobody, so ev[0] + ev[1] = pot). */
  ev: [number, number];
  /** Nodes of the whole tree, loaded or not. */
  nodeCount: number;
  /** Hands with their weight, EV at the root and equity against the opponent's whole range. */
  hands: [PostflopHand[], PostflopHand[]];
  /** By node id: only the streets loaded so far (`PostflopSolve.street`, `withStreet`), the others are holes. */
  nodes: PostflopNode[];
}

/** Header and hands of a solve (`pf_export`); no node is loaded yet. */
export function decodeExport(v: Float64Array): PostflopSolution {
  if (v[0] !== FORMAT_VERSION) throw new Error('Phiên bản dữ liệu solver không khớp');
  const nHands = [v[6], v[7]];
  let i = 8;
  const hands: [PostflopHand[], PostflopHand[]] = [[], []];
  for (const p of [0, 1] as const) {
    for (let h = 0; h < nHands[p]; h++, i += 5) hands[p].push({ cards: [v[i], v[i + 1]], weight: v[i + 2], ev: v[i + 3], equity: v[i + 4] });
  }
  if (i !== v.length) throw new Error('Dữ liệu solver bị lệch');
  return { iterations: v[1], exploitability: v[2], ev: [v[3], v[4]], nodeCount: v[5], hands, nodes: [] };
}

/** The nodes of one street with their average strategies, by node id (`pf_export_street`). */
export type StreetNodes = Map<number, PostflopNode>;

/** `nHands`: hands of each player, the length of a strategy row. */
export function decodeStreet(v: Float64Array, nHands: [number, number]): StreetNodes {
  if (v[0] !== FORMAT_VERSION) throw new Error('Phiên bản dữ liệu solver không khớp');
  const out: StreetNodes = new Map();
  let i = 2;
  for (let k = 0; k < v[1]; k++) {
    const id = v[i], type = v[i + 1], who = v[i + 2] as 0 | 1, x: [number, number] = [v[i + 3], v[i + 4]], nc = v[i + 5];
    i += 6;
    const edges = Array.from({ length: nc }, (_, a) => [v[i + 3 * a], v[i + 3 * a + 1], v[i + 3 * a + 2]] as const);
    i += 3 * nc;
    if (type === 0) {
      const len = nc * nHands[who];
      out.set(id, { type: 'decision', player: who, x, actions: edges.map(([kind, to, child]) => ({ kind: ACTION_KINDS[kind], to, child })), strategy: v.slice(i, i + len) });
      i += len;
    } else if (type === 3) {
      const suits = edges.map(([, , s]): SuitMap => [s & 3, (s >> 2) & 3, (s >> 4) & 3, (s >> 6) & 3]);
      out.set(id, { type: 'chance', x, cards: edges.map((e) => e[0]), children: edges.map((e) => e[1]), suits });
    }
    else if (type === 1) out.set(id, { type: 'fold', folder: who, x });
    else out.set(id, { type: type === 4 ? 'runout' : 'showdown', x });
  }
  if (i !== v.length) throw new Error('Dữ liệu solver bị lệch');
  return out;
}

/** A copy of `sol` with the nodes of `street` loaded (the other nodes are shared). */
export function withStreet<S extends PostflopSolution>(sol: S, street: StreetNodes): S {
  const nodes = sol.nodes.slice();
  for (const [id, n] of street) nodes[id] = n;
  return { ...sol, nodes };
}

interface Exports {
  memory: WebAssembly.Memory;
  /** Room for `len` f64 values (8-byte aligned). */
  pf_alloc(len: number): number;
  pf_free(ptr: number, len: number): void;
  pf_new(ptr: number, len: number): number;
  /** Why the last pf_new returned 0: a GameError code (crates/postflop/src/game.rs), see NEW_ERRORS. */
  pf_last_error(): number;
  pf_allow_large(): void;
  pf_destroy(h: number): void;
  /** 0, or a GameError code. */
  pf_run(h: number, iterations: number): number;
  pf_exploitability(h: number): number;
  pf_buffer_len(h: number): number;
  pf_export(h: number): number;
  pf_export_street(h: number, root: number): number;
  pf_action_ev(h: number, node: number, reach: number, len: number): number;
  /** Skews `player` in the next pf_action_ev calls (crates/postflop/src/skew.rs), len 0: as solved. 0: not valid. */
  pf_set_skew(h: number, player: number, ptr: number, len: number): number;
  pf_export_len(h: number): number;
  pf_eval7(c0: number, c1: number, c2: number, c3: number, c4: number, c5: number, c6: number): number;
}

/** Messages for the GameError codes of pf_last_error and pf_run (crates/postflop/src/game.rs). */
const NEW_ERRORS: Record<number, string> = {
  1: 'Dữ liệu gửi cho solver bị lỗi',
  2: 'Pot, stack, size cược hoặc số lần raise không hợp lệ',
  3: BOARD_ERROR,
  4: 'Range trống (sau khi bỏ combo trùng board) hoặc hai range không thể cùng tồn tại',
  5: 'Cây quá lớn: bớt size cược hoặc số lần raise',
  6: 'Không đủ bộ nhớ để giải: bớt size cược, số lần raise hoặc thu hẹp range',
};

/** One loaded WASM instance. Each solve owns a native handle: always `dispose()` it. */
export class PostflopEngine {
  private readonly x: Exports;
  /** `large`: flop trees up to 1.5 GiB (scripts/build-flops.ts), too much for a browser. */
  constructor(module: WebAssembly.Module, large = false) {
    this.x = new WebAssembly.Instance(module, {}).exports as unknown as Exports;
    if (large) this.x.pf_allow_large();
  }

  /** Linear memory held by this instance; it never shrinks, even after `dispose()`. */
  memoryBytes(): number {
    return this.x.memory.buffer.byteLength;
  }

  eval7(cards: number[]): number {
    const [a, b, c, d, e, f, g] = cards;
    return this.x.pf_eval7(a, b, c, d, e, f, g);
  }

  create(config: PostflopConfig): PostflopSolve {
    const input = encodeInput(config);
    // wasm pointers are signed on the JS side: >>> 0 keeps addresses above 2 GiB right (QA P4-2 R-3)
    const ptr = this.x.pf_alloc(input.length) >>> 0;
    let h: number;
    try {
      new Float64Array(this.x.memory.buffer, ptr, input.length).set(input);
      h = this.x.pf_new(ptr, input.length) >>> 0;
    } finally {
      this.x.pf_free(ptr, input.length);
    }
    // the size limit is enforced in Rust while the tree is built, before any solver memory is allocated
    if (!h) throw new Error(NEW_ERRORS[this.x.pf_last_error()] ?? 'Cấu hình postflop không hợp lệ');
    return new PostflopSolve(this.x, h);
  }
}

export class PostflopSolve {
  private h: number;
  private nHands: [number, number] = [0, 0];
  constructor(private readonly x: Exports, h: number) {
    this.h = h;
  }
  private live(): number {
    if (!this.h) throw new Error('Solve đã bị huỷ');
    return this.h;
  }
  run(iterations: number): void {
    // u32 on the wasm side: -1 would mean 4 billion iterations (QA P4-0 T-3)
    const err = this.x.pf_run(this.live(), Math.max(0, Math.floor(iterations)));
    if (err) throw new Error(NEW_ERRORS[err] ?? 'Solver dừng vì lỗi');
  }
  exploitability(): number {
    return this.x.pf_exploitability(this.live());
  }
  /** Regret / strategy entries of the tree: solving time grows with it (about 10 ns per entry and iteration). */
  entries(): number {
    return this.x.pf_buffer_len(this.live());
  }
  private exported(ptr: number): Float64Array {
    return new Float64Array(this.x.memory.buffer, ptr >>> 0, this.x.pf_export_len(this.h)).slice();
  }
  /** The solution with the first street loaded (the street of the root). */
  result(): PostflopSolution {
    const h = this.live();
    const sol = decodeExport(this.exported(this.x.pf_export(h)));
    this.nHands = [sol.hands[0].length, sol.hands[1].length];
    return withStreet(sol, this.street(0));
  }
  /** Nodes and strategies of the street that starts at node `root` (0, or a child of a chance node). After `result()`. */
  street(root: number): StreetNodes {
    const h = this.live();
    const v = this.exported(this.x.pf_export_street(h, Math.max(0, Math.floor(root))));
    if (!v.length) throw new Error('Không có nút này trong cây');
    return decodeStreet(v, this.nHands);
  }
  /**
   * EV (bb) of every action at decision node `node`, [action][hand] of the player to act, counted from the node on:
   * chips already in the pot belong to nobody, so folding is worth 0. `reach`: the opponent's reach there (`reachAlong`),
   * any scale. The opponent keeps its average strategy, the player plays its best after the action, so the best action
   * minus the chosen one is what that single decision costs. NaN: no opponent hand to play against. A hand holding a
   * card dealt on the way has no meaningful value (nobody can hold it).
   *
   * `skew`: the opponent deviates from its average strategy that way here and on every later street, so the best action is
   * the best exploit of it (T-11b). Only for nodes of the first street; `reach` must then be the skewed player's own.
   */
  actionEv(node: number, reach: Float64Array, skew?: PlayerSkew): Float64Array {
    const h = this.live(), n = reach.length;
    this.setSkew(h, skew?.player ?? 0, skew ? encodeSkew(skew.skew) : new Float64Array(0));
    const ptr = this.x.pf_alloc(n) >>> 0;
    try {
      new Float64Array(this.x.memory.buffer, ptr, n).set(reach);
      const v = this.exported(this.x.pf_action_ev(h, Math.max(0, Math.floor(node)), ptr, n));
      if (!v.length) throw new Error('Không tính được EV ở nút này');
      return v;
    } finally {
      this.x.pf_free(ptr, n);
    }
  }
  private setSkew(h: number, player: number, values: Float64Array): void {
    const ptr = this.x.pf_alloc(values.length) >>> 0;
    try {
      new Float64Array(this.x.memory.buffer, ptr, values.length).set(values);
      if (!this.x.pf_set_skew(h, player, ptr, values.length)) throw new Error('Kiểu chơi của bot không hợp lệ');
    } finally {
      this.x.pf_free(ptr, values.length);
    }
  }
  dispose(): void {
    if (this.h) this.x.pf_destroy(this.h);
    this.h = 0;
  }
}

export interface SolveOptions {
  maxIterations?: number; targetExploitability?: number; step?: number; maxMs?: number;
  /** Called after each exploitability check (every `step` iterations); `false` stops the solve. */
  onProgress?: (iterations: number, exploitability: number) => boolean | void;
  /**
   * Called after every slice of at most about `sliceMs` of solving (QA P4-1 perf F-4: a step of a big turn tree took
   * 5-13 s, so progress froze and the deadline was overshot by a whole step).
   */
  onSlice?: (iterations: number) => void;
  sliceMs?: number;
}

/**
 * Runs `s` until `targetExploitability` (% pot), `maxIterations` or `maxMs` of solving, checking every `step` iterations
 * (check the result's `exploitability` against the target). The iterations run in time slices of about `sliceMs`, each
 * clamped to the time left before `maxMs`; splitting a run does not change the result.
 */
export function runSolve(s: PostflopSolve, opts: SolveOptions = {}): void {
  const { maxIterations = 1000, targetExploitability = 0.3, maxMs = Infinity, sliceMs = 500 } = opts;
  const step = Math.max(1, Math.floor(opts.step ?? 50));
  const t0 = Date.now();
  // ms per iteration, measured on the first iteration and then on every slice (0 = not measured yet)
  let perIt = 0;
  for (let done = 0; done < maxIterations; ) {
    const check = Math.min(maxIterations, (Math.floor(done / step) + 1) * step);
    const budget = Math.min(sliceMs, maxMs - (Date.now() - t0));
    const n = perIt ? Math.max(1, Math.min(check - done, Math.floor(budget / perIt))) : 1;
    const t = Date.now();
    s.run(n);
    perIt = Math.max((Date.now() - t) / n, 1e-3);
    done += n;
    opts.onSlice?.(done);
    if (done === check) {
      const e = s.exploitability();
      if (opts.onProgress?.(done, e) === false || e <= targetExploitability) break;
    }
    if (Date.now() - t0 >= maxMs) break;
  }
}

/** Solves a spot and returns the tree with the first street's strategies; the native solve is released. */
export function solvePostflop(engine: PostflopEngine, config: PostflopConfig, opts: SolveOptions = {}): PostflopSolution {
  const s = engine.create(config);
  try {
    runSolve(s, opts);
    return s.result();
  } finally {
    s.dispose();
  }
}

/** Node `id` of the solution; throws when its street is not loaded. */
export function nodeAt(sol: PostflopSolution, id: number): PostflopNode {
  const n = sol.nodes[id];
  if (!n) throw new Error('Chưa tải chiến lược của street này');
  return n;
}

/**
 * Range reaching the last node of `path` (node ids from the root) for each player: root weights times the strategy of
 * every action on the path; below a chance node, hands holding the card dealt are removed.
 */
export function reachAlong(sol: PostflopSolution, path: number[]): [Float64Array, Float64Array] {
  const reach: [Float64Array, Float64Array] = [Float64Array.from(sol.hands[0], (h) => h.weight), Float64Array.from(sol.hands[1], (h) => h.weight)];
  for (let k = 0; k + 1 < path.length; k++) {
    const n = nodeAt(sol, path[k]);
    if (n.type === 'chance') {
      const j = n.children.indexOf(path[k + 1]);
      if (j < 0) throw new Error('Đường đi không hợp lệ');
      const c = n.cards[j];
      for (const p of [0, 1] as const) sol.hands[p].forEach((h, i) => { if (h.cards[0] === c || h.cards[1] === c) reach[p][i] = 0; });
      continue;
    }
    if (n.type !== 'decision') break;
    const a = n.actions.findIndex((x) => x.child === path[k + 1]);
    if (a < 0) throw new Error('Đường đi không hợp lệ');
    const strategy = n.strategy;
    const r = reach[n.player], nh = r.length;
    for (let h = 0; h < nh; h++) r[h] *= strategy[a * nh + h];
  }
  return reach;
}

/**
 * Contributions [OOP, IP] at the start of the street of the last node of `path`: `x` of the last chance node on the
 * path, [0, 0] on the first street. Bet / raise / all-in amounts are shown from there (QA P4-1 P-1).
 */
export function streetStart(sol: PostflopSolution, path: number[]): [number, number] {
  for (let k = path.length - 2; k >= 0; k--) {
    const n = nodeAt(sol, path[k]);
    if (n.type === 'chance') return n.x;
  }
  return [0, 0];
}

/** Cards dealt along `path` (turn, river), in order. */
export function cardsAlong(sol: PostflopSolution, path: number[]): number[] {
  const out: number[] = [];
  for (let k = 0; k + 1 < path.length; k++) {
    const n = nodeAt(sol, path[k]);
    if (n.type === 'chance') out.push(n.cards[n.children.indexOf(path[k + 1])]);
  }
  return out;
}

/** Where card `c` leads at a chance node, `suits` being the map in force there (`suitsAlong`); null when it is not dealt. */
export function dealCard(n: PostflopNode & { type: 'chance' }, suits: SuitMap, c: number): { child: number; suits: SuitMap } | null {
  const k = n.cards.indexOf(mapCard(suits, c));
  if (k < 0) return null;
  const to = n.suits[k];
  return { child: n.children[k], suits: [0, 1, 2, 3].map((s) => to.indexOf(suits[s])) as unknown as SuitMap };
}

/**
 * Maps the suits of a real board to the suits the last node of `path` was solved in. `dealt`: the real turn and river,
 * in order, one per chance node passed. A real hand's strategy is the one of `handIndex(sol, p, cards, map)`.
 */
export function suitsAlong(sol: PostflopSolution, path: number[], dealt: number[]): SuitMap {
  let suits = SAME_SUITS, k = 0;
  for (let i = 0; i + 1 < path.length; i++) {
    const n = nodeAt(sol, path[i]);
    if (n.type !== 'chance') continue;
    const next = k < dealt.length ? dealCard(n, suits, dealt[k++]) : null;
    if (next?.child !== path[i + 1]) throw new Error('Đường đi không hợp lệ');
    suits = next.suits;
  }
  return suits;
}

/** Index of a real hand in player `p`'s solved hands (-1: not in the range), under the suit map of the node. */
export function handIndex(sol: PostflopSolution, p: 0 | 1, [a, b]: readonly [number, number], suits: SuitMap = SAME_SUITS): number {
  const x = mapCard(suits, a), y = mapCard(suits, b);
  return sol.hands[p].findIndex(({ cards: [c, d] }) => (c === x && d === y) || (c === y && d === x));
}

/** Strategy at a decision node aggregated over the acting player's reach: overall action frequencies. */
export function actionFrequencies(sol: PostflopSolution, node: number, reach: Float64Array): number[] {
  const n = nodeAt(sol, node);
  if (n.type !== 'decision') return [];
  const strategy = n.strategy;
  const nh = reach.length;
  const total = reach.reduce((s, x) => s + x, 0);
  return n.actions.map((_, a) => {
    let s = 0;
    for (let h = 0; h < nh; h++) s += reach[h] * strategy[a * nh + h];
    return total > 0 ? s / total : 0;
  });
}

export interface ClassMix {
  /** Sum of reach weights of the class's combos at this node (0 = not in range here). */
  weight: number;
  /** Reach-weighted action frequencies (sum 1 when weight > 0). */
  freqs: number[];
  /** Reach-weighted mean root EV (bb) of the class's combos, for the acting player. */
  ev: number;
}

/** Reach-weighted mean of `actionEv` over the combos of a hand class, per action; null when none of them has a value. */
export function classActionEv(sol: PostflopSolution, node: number, reach: Float64Array, ev: Float64Array, cls: number): number[] | null {
  const n = nodeAt(sol, node);
  if (n.type !== 'decision') return null;
  const hands = sol.hands[n.player], out = new Array<number>(n.actions.length).fill(0);
  let total = 0;
  hands.forEach(({ cards }, h) => {
    if (!(reach[h] > 0) || Number.isNaN(ev[h]) || classOf(cards[0], cards[1]) !== cls) return;
    total += reach[h];
    for (let a = 0; a < out.length; a++) out[a] += reach[h] * ev[a * hands.length + h];
  });
  return total > 0 ? out.map((x) => x / total) : null;
}

/** Per 169-class action mix of the acting player at a decision node (hands.ts grid order). */
export function classMix(sol: PostflopSolution, node: number, reach: Float64Array): ClassMix[] {
  const n = nodeAt(sol, node);
  if (n.type !== 'decision') return [];
  const strategy = n.strategy;
  const hands = sol.hands[n.player], nh = hands.length, na = n.actions.length;
  const out: ClassMix[] = HAND_CLASSES.map(() => ({ weight: 0, freqs: new Array(na).fill(0), ev: 0 }));
  for (let h = 0; h < nh; h++) {
    const r = reach[h];
    if (r <= 0) continue;
    const m = out[classOf(hands[h].cards[0], hands[h].cards[1])];
    m.weight += r;
    m.ev += r * hands[h].ev;
    for (let a = 0; a < na; a++) m.freqs[a] += r * strategy[a * nh + h];
  }
  for (const m of out) {
    if (m.weight <= 0) continue;
    m.ev /= m.weight;
    for (let a = 0; a < na; a++) m.freqs[a] /= m.weight;
  }
  return out;
}
