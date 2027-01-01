// Tree CFR+ over the 169 hand classes for preflop betting trees (docs/PREFLOP.md §3): any tree whose terminals leave one to
// three players in the pot. preflop.ts says which tree; this file only knows seats, actions and terminals.
//
// Values are conditional on the hero's class h. The other players' actions enter as masses m(h) = Σ_x P(x | h)·reach(x), card
// removal between the hero and each other player on his own; the players' masses are multiplied (two opponents' cards do
// not remove each other). At a terminal the hero's share of the pot against one opponent is Σ_x P(x | h)·reach(x)·f(h, x)
// with f a pair table (all-in equity, or the postflop value of realization.ts); against two it is the additive form
//   share = 1/3 + THREE_WAY·Σ_q (f(h, x_q) − 1/2),
// so every value is a sum of products of matrix × vector sums and the shares always add up to 1.
import { HAND_CLASSES } from './hands';
import { PAIR_SUM_WASM } from './pairSumWasm';
import type { PfAction } from './preflop';

const N = HAND_CLASSES.length;
const PRIOR = Float64Array.from(HAND_CLASSES, (h) => h.combos.length / 1326);

/** How much of the pairwise edges counts in a pot of three (fitted to Monte Carlo three-way all-in equities, tests/preflop-tree.test.ts). */
export const THREE_WAY = 0.45;

/** An action of a decision, for the class-by-class play of its seat. */
export interface Edge {
  node: Decision;
  a: number;
  /** The seat's own reach after this action, per class. */
  r: Float64Array;
  /** Classes with a reach. */
  cnt: number;
  /** m(h): the probability that the seat has a hand that comes here, given that another player holds h. */
  m: Float64Array;
  /** Pair table → Σ_x table(h, x)·r(x), for the pots this action can end in. */
  sums: Map<Float64Array, Float64Array>;
}
interface Folds { prod: Float64Array; edge: Edge | null; up: Folds | null }

/** Utility of every seat when one live player takes the pot (`win`, by live player), and when an all-in is split. */
export interface Payout {
  win: Float64Array[]; tie: Float64Array | null;
  /**
   * A side pot that the live player `short` is not in: `win[i]` when he takes the main pot and the i-th of the other two (in live
   * order) the side pot. The side pot goes by the pair table of those two; `win[short]` above is the average.
   */
  side?: { short: number; win: [Float64Array, Float64Array] };
  /** Bounties won in a pot that is played on: `worth[me][q]` for live player `me` who busts live player q, as often as his pair table says (0: no). */
  prize?: { worth: number[][]; tables: Float64Array[][] };
}
interface Terminal {
  live: Edge[];
  folds: Folds;
  pay: Payout;
  /** [hero][opponent] (indices into live): the hero's pair table. */
  tables: Float64Array[][];
  /** Tie probabilities, only where a split is worth something else than half of both outcomes. */
  tieTable: Float64Array | null;
  /** Probability and expected utility of every seat (scalars; only for payoffs that need them). */
  mass: number;
}
interface Leaf { t: Terminal; me: number }

export interface Decision {
  key: string;
  seat: number;
  actions: PfAction[];
  sizes: number[];
  prev: Edge | null;
  /** The live players' last actions, without this seat. */
  opp: Edge[];
  folds: Folds;
  edges: Edge[];
  leaves: Leaf[][];
  next: Decision[][];
  /** Per fold action: the terminals that can follow it. */
  after: Terminal[];
  cur: Float64Array[];
  avg: Float64Array[];
  regret: Float64Array[];
  sum: Float64Array[];
  den: Float64Array;
  /** Values per action, × the probability that the others' actions lead here (`reach`). */
  cfv: Float64Array[];
  reach: Float64Array;
  /** Value of the decision with its own later play as given, and with the best play. */
  v: Float64Array;
  br: Float64Array;
}

/** Players still in the pot (their last actions, in the order they entered) and the folds so far. */
export interface TreeState { live: Edge[]; folds: Folds }

const zeros = () => new Float64Array(N);
const ones = () => zeros().fill(1);
/** Stands for every table of a tree built for its decisions only. */
const NONE = new Float64Array(0);

/** Where the WebAssembly sums keep the packed classes, their weights and the result; the tables follow. */
const IDX = 0, WEIGHTS = 1024, OUT = 3072, TABLES = 8192;
/** Doubles in a row of a table there: the 169 classes and a pad. */
const ROW = N + 1, PAGE = 65536;
/** A tree that is only evaluated (a grid file) goes over its ranges this often at most: not worth laying out its tables. */
const FEW_PASSES = 12;
/**
 * The sums over a range with SIMD (crates/pairsum): the same additions in the same order as `mul`, so the same bits, about 4x faster. One
 * memory for all trees, which holds the tables of the tree that used it last. Null: no SIMD here, `mul` does the work.
 */
const simd = (() => {
  try {
    const memory = new WebAssembly.Memory({ initial: 1 });
    const code = Uint8Array.from(atob(PAIR_SUM_WASM), (c) => c.charCodeAt(0));
    const { sum } = new WebAssembly.Instance(new WebAssembly.Module(code), { env: { memory } }).exports as { sum: (table: number, idx: number, w: number, cnt: number, out: number) => void };
    return { memory, sum, owner: null as PreflopTree | null, at: new Map<Float64Array, number>(), idx: new Uint32Array(0), w: new Float64Array(0), out: new Float64Array(0) };
  } catch {
    return null;
  }
})();

export class PreflopTree {
  readonly decisions: Decision[] = [];
  readonly terminals: Terminal[] = [];
  /** Every step of a fold chain, after the ones it follows. */
  private readonly chains: Folds[] = [];
  readonly start: TreeState = { live: [], folds: { prod: ones(), edge: null, up: null } };
  /** `pair`: P(x | h) per [h * 169 + x]. `linear`: a folded seat's utility never changes any more (chipEV). */
  constructor(private readonly pair: Float64Array, private readonly linear: boolean, /** Only the decisions are wanted: no tables, nothing to solve with. */ private readonly shape = false) {}

  /** `seat` decides in state `s`; `kids(action, state)` builds what follows each action. */
  act(s: TreeState, seat: number, key: string, actions: PfAction[], sizes: number[], kids: (a: PfAction, s: TreeState) => void): Decision {
    const vec = this.shape ? () => NONE : zeros, nA = actions.length, rows = () => actions.map(vec);
    const prev = s.live.find((e) => e.node.seat === seat) ?? null;
    const node: Decision = {
      key, seat, actions, sizes, prev, opp: s.live.filter((e) => e !== prev), folds: s.folds, edges: [], leaves: actions.map(() => []), next: actions.map(() => []), after: [],
      cur: actions.map(() => vec().fill(1 / nA)), avg: rows(), regret: rows(), sum: rows(), den: vec(), cfv: rows(), reach: vec(), v: vec(), br: vec(),
    };
    this.decisions.push(node);
    if (prev) prev.node.next[prev.a].push(node);
    node.edges = actions.map((_, a) => ({ node, a, r: vec(), cnt: 0, m: vec(), sums: new Map() }));
    actions.forEach((name, a) => {
      const edge = node.edges[a];
      kids(name, name === 'fold' ? { live: node.opp, folds: this.chain(edge, s.folds) } : { live: prev ? s.live.map((e) => (e === prev ? edge : e)) : [...s.live, edge], folds: s.folds });
    });
    return node;
  }
  private chain(edge: Edge, up: Folds): Folds {
    const f = { prod: this.shape ? NONE : zeros(), edge, up };
    this.chains.push(f);
    return f;
  }
  /** The hand ends in state `s`: `tables(hero, opponent)` gives the pair table by seat (not asked with one player left). */
  end(s: TreeState, pay: Payout, tables: (hero: number, opp: number) => Float64Array, tieTable: Float64Array | null = null) {
    if (this.shape) return;
    const { live, folds } = s;
    const t: Terminal = {
      live, folds, pay, tieTable: pay.tie ? tieTable : null, mass: 0,
      tables: live.map((e) => live.map((o) => (o === e ? this.pair : tables(e.node.seat, o.node.seat)))),
    };
    this.terminals.push(t);
    live.forEach((e, me) => {
      e.node.leaves[e.a].push({ t, me });
      for (let q = 0; q < live.length; q++) {
        if (q === me) continue;
        live[q].sums.set(t.tables[me][q], live[q].sums.get(t.tables[me][q]) ?? zeros());
        if (t.tieTable) live[q].sums.set(t.tieTable, live[q].sums.get(t.tieTable) ?? zeros());
        if (pay.prize?.worth[me][q]) live[q].sums.set(pay.prize.tables[me][q], live[q].sums.get(pay.prize.tables[me][q]) ?? zeros());
      }
    });
    for (let f: Folds | null = folds; f; f = f.up) f.edge?.node.after.push(t);
  }

  /** The classes with a weight in the vector at hand, and their weights. */
  private readonly nz = new Int32Array(N);
  private readonly nzW = new Float64Array(N);
  private pack(r: Float64Array): number {
    const { nz, nzW } = this;
    let cnt = 0;
    for (let x = 0; x < N; x++) if (r[x] > 0) { nz[cnt] = x; nzW[cnt++] = r[x]; }
    return cnt;
  }
  /** out[h] = Σ_x table[h, x]·w[x] over the `cnt` packed classes. Four rows at a time: a sum waits for its last addition, four of them fill the gap (about 3× faster). */
  private mul(table: Float64Array, cnt: number, out: Float64Array) {
    const { nz, nzW } = this;
    let h = 0;
    for (; h + 4 <= N; h += 4) {
      const i0 = h * N, i1 = i0 + N, i2 = i1 + N, i3 = i2 + N;
      let s0 = 0, s1 = 0, s2 = 0, s3 = 0;
      for (let i = 0; i < cnt; i++) { const x = nz[i], w = nzW[i]; s0 += table[i0 + x] * w; s1 += table[i1 + x] * w; s2 += table[i2 + x] * w; s3 += table[i3 + x] * w; }
      out[h] = s0; out[h + 1] = s1; out[h + 2] = s2; out[h + 3] = s3;
    }
    for (; h < N; h++) {
      let s = 0;
      for (let i = 0; i < cnt; i++) s += table[h * N + nz[i]] * nzW[i];
      out[h] = s;
    }
  }

  /** Puts this tree's tables (by opponent class: a column of `mul`'s is a row there) in the memory of the SIMD sums; false: not available. */
  private passes = 0;
  private simdReady(): boolean {
    if (!simd) return false;
    if (simd.owner === this) return true;
    if (++this.passes <= FEW_PASSES) return false;
    const tables = new Set<Float64Array>([this.pair]), size = ROW * N * 8;
    for (const d of this.decisions) for (const e of d.edges) for (const t of e.sums.keys()) tables.add(t);
    const { memory } = simd, pages = Math.ceil((TABLES + tables.size * size) / PAGE), have = memory.buffer.byteLength / PAGE;
    simd.owner = null;
    try { if (pages > have) memory.grow(pages - have); } catch { return false; }
    const all = new Float64Array(memory.buffer);
    simd.at.clear();
    let at = TABLES;
    for (const t of tables) {
      const base = at / 8;
      for (let h = 0; h < N; h++) for (let x = 0; x < N; x++) all[base + x * ROW + h] = t[h * N + x];
      simd.at.set(t, at);
      at += size;
    }
    simd.idx = new Uint32Array(memory.buffer, IDX, N); simd.w = new Float64Array(memory.buffer, WEIGHTS, N); simd.out = new Float64Array(memory.buffer, OUT, N);
    simd.owner = this;
    return true;
  }

  /** Reaches and masses of the decisions that `who` picks, from the profile `P`. */
  forward(P: 'cur' | 'avg', who: (d: Decision) => boolean) {
    const fast = this.simdReady() ? simd : null;
    const mul = (table: Float64Array, cnt: number, out: Float64Array) => {
      if (!fast) return this.mul(table, cnt, out);
      fast.sum(fast.at.get(table)!, IDX, WEIGHTS, cnt, OUT);
      out.set(fast.out);
    };
    for (const d of this.decisions) {
      if (!who(d)) continue;
      const before = d.prev;
      let wide = d.edges[0];
      for (const e of d.edges) {
        const s = d[P][e.a], { r } = e;
        let cnt = 0;
        for (let h = 0; h < N; h++) { const x = before ? before.r[h] * s[h] : s[h]; r[h] = x; if (x > 0) cnt++; }
        e.cnt = cnt;
        if (cnt > wide.cnt) wide = e;
      }
      for (const e of d.edges) {
        const cnt = e.sums.size || e !== wide ? this.pack(e.r) : 0;
        if (fast) { fast.idx.set(this.nz); fast.w.set(this.nzW); }
        if (e !== wide) { if (cnt) mul(this.pair, cnt, e.m); else e.m.fill(0); }
        for (const [table, out] of e.sums) if (cnt) mul(table, cnt, out); else out.fill(0);
      }
      // The masses of a decision's actions add up to the mass that came to it: the widest one (mostly the fold) needs no sum of its own.
      const m = wide.m;
      if (!wide.cnt) { m.fill(0); continue; }
      if (before) m.set(before.m); else m.fill(1);
      for (const e of d.edges) if (e !== wide) for (let h = 0; h < N; h++) m[h] -= e.m[h];
      for (let h = 0; h < N; h++) if (!(m[h] > 0)) m[h] = 0;
    }
    // The probability of the folds so far, per hero class.
    for (const { prod, edge, up } of this.chains) {
      const m = edge!.m, before = up!.prod;
      for (let h = 0; h < N; h++) prod[h] = before[h] * m[h];
    }
    if (!this.linear) this.masses();
  }

  /** Every seat's expected utility × probability at `t`, added to `out`; returns the probability. */
  private totals(t: Terminal, out: Float64Array | null): number {
    const { live, pay } = t, view = live[0], prod = t.folds.prod, r = view.r;
    let mass = 0;
    if (live.length === 1) {
      for (let h = 0; h < N; h++) mass += PRIOR[h] * r[h] * prod[h];
      if (out) for (let p = 0; p < out.length; p++) out[p] += mass * pay.win[0][p];
      return mass;
    }
    const share = live.map(() => 0), beats = live.map(() => 0), short = pay.side?.short ?? -1;
    let tie = 0;
    if (live.length === 2) {
      const { m, sums } = live[1], s = sums.get(t.tables[0][1])!, eq = t.tieTable && sums.get(t.tieTable)!;
      for (let h = 0; h < N; h++) {
        const w = PRIOR[h] * r[h] * prod[h];
        if (!(w > 0)) continue;
        mass += w * m[h]; share[0] += w * s[h];
        if (eq) tie += w * eq[h];
      }
      share[1] = mass - share[0];
    } else {
      live.forEach((e, me) => {
        const [q1, q2] = [0, 1, 2].filter((q) => q !== me), m1 = live[q1].m, m2 = live[q2].m;
        const s1 = live[q1].sums.get(t.tables[me][q1])!, s2 = live[q2].sums.get(t.tables[me][q2])!;
        let a = 0, s = 0, b = 0;
        for (let h = 0; h < N; h++) {
          const w = PRIOR[h] * e.r[h] * prod[h];
          if (!(w > 0)) continue;
          a += w * m1[h] * m2[h];
          s += w * ((1 / 3 - THREE_WAY) * m1[h] * m2[h] + THREE_WAY * (s1[h] * m2[h] + m1[h] * s2[h]));
          if (short >= 0) b += w * (q1 === short ? m1[h] * s2[h] : s1[h] * m2[h]);
        }
        beats[me] = a > 0 ? b / a : 0;
        if (me === 0) mass = a;
        share[me] = a > 0 ? s / a : 0;
      });
      const sum = share[0] + share[1] + share[2];
      for (let q = 0; q < 3; q++) share[q] = sum > 0 ? (share[q] / sum) * mass : 0;
    }
    if (out) for (let p = 0; p < out.length; p++) {
      for (let q = 0; q < live.length; q++) if (q !== short) out[p] += share[q] * pay.win[q][p];
      if (pay.side) {
        const [x, y] = [0, 1, 2].filter((q) => q !== short), sum = beats[x] + beats[y], X = sum > 0 ? (beats[x] / sum) * mass : 0;
        out[p] += (X - share[x]) * pay.side.win[0][p] + (mass - X - share[y]) * pay.side.win[1][p];
      }
      if (tie > 0) out[p] += tie * (pay.tie![p] - (pay.win[0][p] + pay.win[1][p]) / 2);
    }
    if (out && pay.prize) live.forEach((e, me) => {
      const won = this.prize.fill(0);
      this.prizes({ t, me }, won);
      let sum = 0;
      for (let h = 0; h < N; h++) sum += PRIOR[h] * e.r[h] * won[h];
      out[e.node.seat] += sum;
    });
    return mass;
  }
  /** Non-linear payoffs: what a seat that has folded can expect, per fold. */
  private readonly foldEv = new Map<Decision, number>();
  private masses() {
    const seats = this.terminals[0].pay.win[0].length;
    const evs = new Map<Terminal, Float64Array>();
    for (const t of this.terminals) { const ev = new Float64Array(seats); t.mass = this.totals(t, ev); evs.set(t, ev); }
    for (const d of this.decisions) {
      if (!d.after.length) continue;
      let m = 0, v = 0;
      for (const t of d.after) { m += t.mass; v += evs.get(t)![d.seat]; }
      this.foldEv.set(d, m > 0 ? v / m : d.after[0].pay.win[0][d.seat]);
    }
  }
  /** What a seat ends up with after folding. */
  private outValue = (d: Decision) => (this.linear ? d.after[0].pay.win[0][d.seat] : this.foldEv.get(d)!);
  /** Every seat's expected utility over the whole tree; `foldValue`: when the first seat folds. */
  seatValues(foldValue: ArrayLike<number>): Float64Array {
    const out = new Float64Array(foldValue.length), root = this.decisions[0], f = root.edges[root.actions.indexOf('fold')];
    let mass = 0;
    for (const t of this.terminals) mass += this.totals(t, out);
    let p = 0;
    for (let h = 0; h < N; h++) p += PRIOR[h] * f.r[h];
    for (let s = 0; s < out.length; s++) out[s] = (out[s] * (mass > 0 ? (1 - p) / mass : 0)) + p * foldValue[s];
    return out;
  }

  /** How often live player q has the better hand than o at `t`, over both ranges. */
  private beats(t: Terminal, q: number, o: number): number {
    const { r } = t.live[q], { m, sums } = t.live[o], s = sums.get(t.tables[q][o])!;
    let a = 0, b = 0;
    for (let h = 0; h < N; h++) { const w = PRIOR[h] * r[h]; a += w * m[h]; b += w * s[h]; }
    return a > 0 ? b / a : 0.5;
  }
  private readonly prize = zeros();
  /** Adds the bounties that live player `me` wins at terminal t to `out`. */
  private prizes({ t, me }: Leaf, out: Float64Array) {
    const { live, pay } = t, prod = t.folds.prod;
    for (let q = 0; q < live.length; q++) {
      const w = q === me ? 0 : pay.prize!.worth[me][q];
      if (!w) continue;
      const s = live[q].sums.get(pay.prize!.tables[me][q])!, other = live.length > 2 ? live[3 - me - q].m : null;
      for (let h = 0; h < N; h++) out[h] += prod[h] * w * s[h] * (other ? other[h] : 1);
    }
  }
  /** Adds terminal t's value for its live player `me` to `out`. */
  private leaf({ t, me }: Leaf, out: Float64Array) {
    const { live, pay } = t;
    for (let q = 0; q < live.length; q++) if (q !== me && !live[q].cnt) return; // nobody comes here
    if (pay.prize) this.prizes({ t, me }, out);
    const prod = t.folds.prod, p = live[me].node.seat, mine = pay.win[me][p];
    if (live.length === 1) { for (let h = 0; h < N; h++) out[h] += prod[h] * mine; return; }
    if (live.length === 2) {
      const q = 1 - me, { m, sums } = live[q], s = sums.get(t.tables[me][q])!, c0 = pay.win[q][p], cS = mine - c0;
      for (let h = 0; h < N; h++) out[h] += prod[h] * (c0 * m[h] + cS * s[h]);
      if (t.tieTable) {
        const tie = sums.get(t.tieTable)!, cT = pay.tie![p] - (c0 + mine) / 2;
        for (let h = 0; h < N; h++) out[h] += prod[h] * cT * tie[h];
      }
      return;
    }
    const q1 = me === 0 ? 1 : 0, q2 = me === 2 ? 1 : 2, m1 = live[q1].m, m2 = live[q2].m;
    const s1 = live[q1].sums.get(t.tables[me][q1])!, s2 = live[q2].sums.get(t.tables[me][q2])!;
    if (pay.side && me !== pay.side.short) {
      // Whole pot, the other's whole pot, or the short stack's main pot with the side pot to either.
      const { short } = pay.side, q = q1 === short ? q2 : q1, [mq, ms, sq, ss] = q === q1 ? [m1, m2, s1, s2] : [m2, m1, s2, s1];
      const [sideMe, sideQ] = me < q ? pay.side.win : [pay.side.win[1], pay.side.win[0]];
      const wS = sideMe[p], lS = sideQ[p], w = mine - wS, l = pay.win[q][p] - lS, base = 1 / 3 + THREE_WAY * this.beats(t, q, short);
      const cM = (1 / 3 - THREE_WAY) * w + base * l + lS, cQ = THREE_WAY * (w - l) + wS - lS, cs = THREE_WAY * w;
      for (let h = 0; h < N; h++) out[h] += prod[h] * (cM * mq[h] * ms[h] + cQ * sq[h] * ms[h] + cs * mq[h] * ss[h]);
      return;
    }
    const c0 = (pay.win[q1][p] + pay.win[q2][p]) / 2, cS = mine - c0, cM = c0 + cS * (1 / 3 - THREE_WAY), cX = cS * THREE_WAY;
    for (let h = 0; h < N; h++) out[h] += prod[h] * (cM * m1[h] * m2[h] + cX * (s1[h] * m2[h] + m1[h] * s2[h]));
  }

  /**
   * Fills the values of the decisions that `who` picks, from the last action back, against the masses of the last `forward`.
   * `foldValue`: the first seat's fold, which ends this tree. `fill(d, h)`: this row of the average profile becomes the best
   * response (ties: the first action) before the seat's earlier decisions are valued; call `forward` afterwards.
   */
  values(P: 'cur' | 'avg', who: (d: Decision) => boolean, foldValue: number, fill?: (d: Decision, h: number) => boolean) {
    for (let i = this.decisions.length - 1; i >= 0; i--) {
      const d = this.decisions[i];
      if (!who(d)) continue;
      const { reach, v, br } = d;
      reach.set(d.folds.prod);
      for (const o of d.opp) for (let h = 0; h < N; h++) reach[h] *= o.m[h];
      br.fill(-Infinity);
      const strat = d[P];
      d.actions.forEach((name, a) => {
        const c = d.cfv[a];
        if (name === 'fold') {
          const x = i === 0 ? foldValue : this.outValue(d);
          for (let h = 0; h < N; h++) { c[h] = reach[h] * x; if (c[h] > br[h]) br[h] = c[h]; }
          return;
        }
        c.fill(0);
        for (const l of d.leaves[a]) this.leaf(l, c);
        const next = d.next[a];
        for (let h = 0; h < N; h++) {
          let x = c[h], y = c[h];
          for (const e of next) { x += e.v[h]; y += e.br[h]; }
          c[h] = x;
          if (y > br[h]) br[h] = y;
        }
      });
      if (fill) for (let h = 0; h < N; h++) {
        if (!fill(d, h)) continue;
        let b = 0;
        for (let a = 1; a < strat.length; a++) if (d.cfv[a][h] > d.cfv[b][h]) b = a;
        for (let a = 0; a < strat.length; a++) strat[a][h] = a === b ? 1 : 0;
      }
      v.fill(0);
      strat.forEach((s, a) => { const c = d.cfv[a]; for (let h = 0; h < N; h++) v[h] += s[h] * c[h]; });
    }
  }

  /** One CFR+ step (regret matching+, averages weighted by `t` × own reach) of the decisions that `who` picks, after `values('cur')`. */
  step(who: (d: Decision) => boolean, t: number) {
    for (const d of this.decisions) {
      if (!who(d)) continue;
      const nA = d.actions.length, { v, den } = d, own = d.prev?.r, tot = this.nzW.fill(0);
      if (own) for (let h = 0; h < N; h++) den[h] += t * own[h]; else for (let h = 0; h < N; h++) den[h] += t;
      for (let a = 0; a < nA; a++) {
        const sum = d.sum[a], cur = d.cur[a], regret = d.regret[a], cfv = d.cfv[a];
        for (let h = 0; h < N; h++) {
          sum[h] += (own ? t * own[h] : t) * cur[h];
          const x = regret[h] + cfv[h] - v[h];
          tot[h] += regret[h] = x > 0 ? x : 0;
        }
      }
      for (let a = 0; a < nA; a++) {
        const cur = d.cur[a], regret = d.regret[a];
        for (let h = 0; h < N; h++) cur[h] = tot[h] > 0 ? regret[h] / tot[h] : 1 / nA;
      }
    }
  }
  /** The average strategies; a class that never came to a decision keeps its current strategy there. */
  average() {
    for (const { avg, sum, den, cur } of this.decisions) {
      for (let a = 0; a < avg.length; a++) for (let h = 0; h < N; h++) avg[a][h] = den[h] > 0 ? sum[a][h] / den[h] : cur[a][h];
    }
  }

  /** What best responses would gain over the play of the last `values`, summed over the seats, per time the tree is played. */
  gain(): number {
    let g = 0;
    for (const d of this.decisions) if (!d.prev) for (let h = 0; h < N; h++) g += PRIOR[h] * (d.br[h] - d.v[h]);
    return g;
  }

  /** Conditional values of a decision's actions (utility, given that the others' actions lead there). */
  evs(d: Decision): Float64Array[] {
    const never = d.after.length ? this.outValue(d) : this.fallback(d);
    return d.cfv.map((c) => Float64Array.from(c, (x, h) => (d.reach[h] > 0 ? x / d.reach[h] : never)));
  }
  /** Worth of a decision without a fold where nobody comes: losing what is in. */
  private fallback(d: Decision): number {
    for (const list of d.leaves) for (const { t, me } of list) if (t.live.length > 1) return t.pay.win[me === 0 ? 1 : 0][d.seat];
    return 0;
  }
}
