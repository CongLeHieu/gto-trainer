// Postflop solver prototype (Phase 4, docs/POSTFLOP.md): typed wrapper around the Rust/WASM river solver in
// crates/postflop. Pure (no DOM): the worker (postflopWorker.ts) and the tests load the .wasm bytes and pass the module in.
// Chip amounts are in bb; player 0 = OOP (acts first), 1 = IP.
import { classOf, HAND_CLASSES } from '../hands';

export const NUM_COMBOS = 1326;
const FORMAT_VERSION = 2;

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

export interface RiverConfig {
  /** Pot at the start of the river (bb). */
  pot: number;
  /** Effective stack behind at the start of the river (bb). */
  stack: number;
  /** Five board cards (cards.ts encoding). */
  board: number[];
  /** Bet sizes as fractions of the pot, [OOP, IP]. */
  betSizes: [number[], number[]];
  /** Raise sizes as fractions of the pot after calling, [OOP, IP]. */
  raiseSizes: [number[], number[]];
  /** A bet/raise leaving less than this x (pot after a call) behind becomes all-in. */
  allinThreshold: number;
  /** Raises allowed after the first bet (0 = bet / call / fold only). */
  maxRaises: number;
  /** Add an all-in to every bet / raise decision (a size that reaches the stack is all-in anyway). */
  addAllin: boolean;
  /** 1326 combo weights per player, [OOP, IP]. */
  ranges: [ArrayLike<number>, ArrayLike<number>];
}

export function encodeInput(c: RiverConfig): Float64Array {
  // shape checks the flat layout cannot express (QA P4-0 T-1 / T-2): a wrong length would shift every later field
  if (c.board.length !== 5) throw new Error('Board phải có 5 lá khác nhau');
  if (c.ranges.some((r) => r.length !== NUM_COMBOS)) throw new Error(`Range phải có đúng ${NUM_COMBOS} trọng số combo`);
  const v: number[] = [FORMAT_VERSION, c.pot, c.stack, c.allinThreshold, c.maxRaises, c.addAllin ? 1 : 0, ...c.board];
  for (const p of [0, 1] as const) v.push(c.betSizes[p].length, ...c.betSizes[p], c.raiseSizes[p].length, ...c.raiseSizes[p]);
  const out = new Float64Array(v.length + 2 * NUM_COMBOS);
  out.set(v);
  out.set(c.ranges[0], v.length);
  out.set(c.ranges[1], v.length + NUM_COMBOS);
  return out;
}

export const ACTION_KINDS = ['fold', 'check', 'call', 'bet', 'raise', 'allin'] as const;
export type ActionKind = (typeof ACTION_KINDS)[number];

export interface RiverHand { cards: [number, number]; weight: number; ev: number; equity: number }
export interface RiverAction { kind: ActionKind; to: number; child: number }
export type RiverNode =
  | { type: 'decision'; player: 0 | 1; x: [number, number]; actions: RiverAction[]; /** [action][hand] */ strategy: Float64Array }
  | { type: 'fold'; folder: 0 | 1; x: [number, number] }
  | { type: 'showdown'; x: [number, number] };

export interface RiverSolution {
  iterations: number;
  /** Exploitability of the average strategies, % of the starting pot. */
  exploitability: number;
  /** Expected chips (river-start basis: the pot belongs to nobody, so ev[0] + ev[1] = pot). */
  ev: [number, number];
  hands: [RiverHand[], RiverHand[]];
  nodes: RiverNode[];
}

export function decodeExport(v: Float64Array): RiverSolution {
  if (v[0] !== FORMAT_VERSION) throw new Error('Phiên bản dữ liệu solver không khớp');
  const nNodes = v[5];
  const nHands = [v[6], v[7]];
  let i = 8;
  const hands: [RiverHand[], RiverHand[]] = [[], []];
  for (const p of [0, 1] as const) {
    for (let h = 0; h < nHands[p]; h++, i += 5) hands[p].push({ cards: [v[i], v[i + 1]], weight: v[i + 2], ev: v[i + 3], equity: v[i + 4] });
  }
  const nodes: RiverNode[] = [];
  for (let n = 0; n < nNodes; n++) {
    const type = v[i], who = v[i + 1], x: [number, number] = [v[i + 2], v[i + 3]], na = v[i + 4];
    i += 5;
    const actions: RiverAction[] = [];
    for (let a = 0; a < na; a++, i += 3) actions.push({ kind: ACTION_KINDS[v[i]], to: v[i + 1], child: v[i + 2] });
    if (type === 0) {
      const player = who as 0 | 1;
      const len = na * nHands[player];
      nodes.push({ type: 'decision', player, x, actions, strategy: v.subarray(i, i + len) });
      i += len;
    } else if (type === 1) nodes.push({ type: 'fold', folder: who as 0 | 1, x });
    else nodes.push({ type: 'showdown', x });
  }
  if (i !== v.length) throw new Error('Dữ liệu solver bị lệch');
  return { iterations: v[1], exploitability: v[2], ev: [v[3], v[4]], hands, nodes };
}

interface Exports {
  memory: WebAssembly.Memory;
  /** Room for `len` f64 values (8-byte aligned). */
  pf_alloc(len: number): number;
  pf_free(ptr: number, len: number): void;
  pf_new(ptr: number, len: number): number;
  /** Why the last pf_new returned 0: a GameError code (crates/postflop/src/game.rs), see NEW_ERRORS. */
  pf_last_error(): number;
  pf_destroy(h: number): void;
  pf_run(h: number, iterations: number): void;
  pf_exploitability(h: number): number;
  pf_export(h: number): number;
  pf_export_len(h: number): number;
  pf_eval7(c0: number, c1: number, c2: number, c3: number, c4: number, c5: number, c6: number): number;
}

/** Messages for the GameError codes of pf_last_error (crates/postflop/src/game.rs). */
const NEW_ERRORS: Record<number, string> = {
  1: 'Dữ liệu gửi cho solver bị lỗi',
  2: 'Pot, stack, size cược hoặc số lần raise không hợp lệ',
  3: 'Board phải có 5 lá khác nhau',
  4: 'Range trống (sau khi bỏ combo trùng board) hoặc hai range không thể cùng tồn tại',
  5: 'Cây quá lớn: bớt size cược hoặc số lần raise',
};

/** One loaded WASM instance. Each solve owns a native handle: always `dispose()` it. */
export class PostflopEngine {
  private readonly x: Exports;
  constructor(module: WebAssembly.Module) {
    this.x = new WebAssembly.Instance(module, {}).exports as unknown as Exports;
  }

  eval7(cards: number[]): number {
    const [a, b, c, d, e, f, g] = cards;
    return this.x.pf_eval7(a, b, c, d, e, f, g);
  }

  createRiver(config: RiverConfig): RiverSolve {
    const input = encodeInput(config);
    const ptr = this.x.pf_alloc(input.length);
    new Float64Array(this.x.memory.buffer, ptr, input.length).set(input);
    let h: number;
    try {
      h = this.x.pf_new(ptr, input.length);
    } finally {
      this.x.pf_free(ptr, input.length);
    }
    // the size limit is enforced in Rust while the tree is built, before any solver memory is allocated
    if (!h) throw new Error(NEW_ERRORS[this.x.pf_last_error()] ?? 'Cấu hình river không hợp lệ');
    return new RiverSolve(this.x, h);
  }
}

export class RiverSolve {
  private h: number;
  constructor(private readonly x: Exports, h: number) {
    this.h = h;
  }
  private live(): number {
    if (!this.h) throw new Error('Solve đã bị huỷ');
    return this.h;
  }
  run(iterations: number): void {
    // u32 on the wasm side: -1 would mean 4 billion iterations (QA P4-0 T-3)
    this.x.pf_run(this.live(), Math.max(0, Math.floor(iterations)));
  }
  exploitability(): number {
    return this.x.pf_exploitability(this.live());
  }
  result(): RiverSolution {
    const h = this.live();
    const ptr = this.x.pf_export(h);
    const len = this.x.pf_export_len(h);
    return decodeExport(new Float64Array(this.x.memory.buffer, ptr, len).slice());
  }
  dispose(): void {
    if (this.h) this.x.pf_destroy(this.h);
    this.h = 0;
  }
}

/**
 * Runs until `targetExploitability` (% pot), `maxIterations` or `maxMs` of solving, checking every `step` iterations,
 * and returns the average strategies reached (check `exploitability` against the target).
 */
export function solveRiver(
  engine: PostflopEngine,
  config: RiverConfig,
  opts: {
    maxIterations?: number; targetExploitability?: number; step?: number; maxMs?: number;
    onProgress?: (iterations: number, exploitability: number) => boolean | void;
  } = {},
): RiverSolution {
  const { maxIterations = 1000, targetExploitability = 0.3, maxMs = Infinity } = opts;
  const step = Math.max(1, Math.floor(opts.step ?? 50));
  const t0 = Date.now();
  const s = engine.createRiver(config);
  try {
    for (let done = 0; done < maxIterations; ) {
      const n = Math.min(step, maxIterations - done);
      s.run(n);
      done += n;
      const e = s.exploitability();
      if (opts.onProgress?.(done, e) === false || e <= targetExploitability || Date.now() - t0 >= maxMs) break;
    }
    return s.result();
  } finally {
    s.dispose();
  }
}

/** Range reaching `node` for each player: root weights times the strategy of every action on `path` (node ids). */
export function reachAlong(sol: RiverSolution, path: number[]): [Float64Array, Float64Array] {
  const reach: [Float64Array, Float64Array] = [Float64Array.from(sol.hands[0], (h) => h.weight), Float64Array.from(sol.hands[1], (h) => h.weight)];
  for (let k = 0; k + 1 < path.length; k++) {
    const n = sol.nodes[path[k]];
    if (n.type !== 'decision') break;
    const a = n.actions.findIndex((x) => x.child === path[k + 1]);
    if (a < 0) throw new Error('Đường đi không hợp lệ');
    const r = reach[n.player], nh = r.length;
    for (let h = 0; h < nh; h++) r[h] *= n.strategy[a * nh + h];
  }
  return reach;
}

/** Strategy at a decision node aggregated over the acting player's reach: overall action frequencies. */
export function actionFrequencies(sol: RiverSolution, node: number, reach: Float64Array): number[] {
  const n = sol.nodes[node];
  if (n.type !== 'decision') return [];
  const nh = reach.length;
  const total = reach.reduce((s, x) => s + x, 0);
  return n.actions.map((_, a) => {
    let s = 0;
    for (let h = 0; h < nh; h++) s += reach[h] * n.strategy[a * nh + h];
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

/** Per 169-class action mix of the acting player at a decision node (hands.ts grid order). */
export function classMix(sol: RiverSolution, node: number, reach: Float64Array): ClassMix[] {
  const n = sol.nodes[node];
  if (n.type !== 'decision') return [];
  const hands = sol.hands[n.player], nh = hands.length, na = n.actions.length;
  const out: ClassMix[] = HAND_CLASSES.map(() => ({ weight: 0, freqs: new Array(na).fill(0), ev: 0 }));
  for (let h = 0; h < nh; h++) {
    const r = reach[h];
    if (r <= 0) continue;
    const m = out[classOf(hands[h].cards[0], hands[h].cards[1])];
    m.weight += r;
    m.ev += r * hands[h].ev;
    for (let a = 0; a < na; a++) m.freqs[a] += r * n.strategy[a * nh + h];
  }
  for (const m of out) {
    if (m.weight <= 0) continue;
    m.ev /= m.weight;
    for (let a = 0; a < na; a++) m.freqs[a] /= m.weight;
  }
  return out;
}
