// Exact Malmuth–Harville ICM with a field of any size (B-18), by the exponential race.
//
// The Malmuth–Harville finishing order is the ascending order of independent keys T_i ~ Exp(rate = stack_i). So
//   equity_i = ∫₀^∞ s_i e^{−s_i t} · E[ pay(number of other players whose key is < t) ] dt,
// and at a fixed t the other players are independent (each has finished with probability 1 − e^{−s_j t}): the field's
// count is a sum of binomials (one per stack group), the table's a short Poisson-binomial. No approximation of the
// model: the only error is the quadrature's and the pmf cut-off (≈ 1e-11 of the prize pool, tests/b18-icm-field.test.ts
// against the finishing-order DP).
//
// W(t, c) = E[pay(c + field count at t)] depends only on the field and the payouts, not on the table: it is computed
// once per quadrature node (`fieldGrid`, cached) and every table of a push/fold solve reads it, at O(nodes × seats²).
//
// Quadrature: composite Gauss–Legendre. Panels grow with t (the exponentials) and are never wider than PANEL_SD
// standard deviations of the field count (the payout steps are smoothed by that spread), so the node count grows like
// √(paid places).

/** Field group: n players of s chips each (n > 0, s > 0). */
export interface RaceGroup { n: number; s: number }

// Gauss–Legendre nodes / weights on [0, 1], computed by Newton's method.
const GL_N = 12;
const [GL_X, GL_W] = gaussLegendre(GL_N);
/** Panel width limits: a fraction of t, and standard deviations of the field count. */
const PANEL_GROWTH = 1;
const PANEL_SD = 5;
/** Terms below this share of a pmf's peak are dropped. */
const PMF_EPS = 1e-15;
/** s·t beyond which a player has surely finished (e^{−40} ≈ 4e-18). */
const DONE = 40;
/** Smallest stack solved as it is, with all chips in play ≈ 1. */
const MIN_STACK = 1e-200;

function gaussLegendre(n: number): [Float64Array, Float64Array] {
  const x = new Float64Array(n);
  const w = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let z = Math.cos((Math.PI * (i + 0.75)) / (n + 0.5));
    let d = 1;
    for (let it = 0; it < 50; it++) {
      let a = 1, b = 0;
      for (let j = 0; j < n; j++) [a, b] = [((2 * j + 1) * z * a - j * b) / (j + 1), a];
      d = (n * (z * a - b)) / (z * z - 1);
      const step = a / d;
      z -= step;
      if (Math.abs(step) < 1e-16) break;
    }
    x[i] = (1 - z) / 2;
    w[i] = 1 / ((1 - z * z) * d * d);
  }
  return [x, w];
}

/** Probabilities of the counts lo, lo + 1, … (the rest is negligible); `sd`: standard deviation. */
export interface Pmf { lo: number; p: Float64Array; sd: number }

const POINT: Pmf = { lo: 0, p: Float64Array.of(1), sd: 0 };

/** Binomial(n, p) pmf by the ratio recurrence outwards from the mode, normalised (q = 1 − p, given for precision). */
export function binomialPmf(n: number, p: number, q: number): Pmf {
  if (n <= 0 || p <= 0) return POINT;
  if (q <= 0) return { lo: n, p: Float64Array.of(1), sd: 0 };
  const mode = Math.min(n, Math.floor((n + 1) * p));
  const up: number[] = [];
  const down: number[] = [];
  const r = p / q;
  let sum = 1;
  for (let j = mode, v = 1; j < n; j++) {
    v *= ((n - j) / (j + 1)) * r;
    if (v < PMF_EPS) break;
    up.push(v);
    sum += v;
  }
  for (let j = mode, v = 1; j > 0; j--) {
    v *= j / ((n - j + 1) * r);
    if (v < PMF_EPS) break;
    down.push(v);
    sum += v;
  }
  const out = new Float64Array(down.length + 1 + up.length);
  for (let i = 0; i < down.length; i++) out[i] = down[down.length - 1 - i] / sum;
  out[down.length] = 1 / sum;
  for (let i = 0; i < up.length; i++) out[down.length + 1 + i] = up[i] / sum;
  return { lo: mode - down.length, p: out, sd: Math.sqrt(n * p * q) };
}

/**
 * Pmf of the sum of two independent counts. Wide pmfs (both standard deviations large) are smooth: the narrower one is
 * summed over every `step`-th count (trapezoid rule on a bell curve: the error is far below the pmf cut-off), which
 * makes the cost linear in the width.
 */
export function convolve(a: Pmf, b: Pmf): Pmf {
  if (a.sd > b.sd) [a, b] = [b, a];
  if (a.p.length === 1) return { lo: a.lo + b.lo, p: b.p, sd: b.sd };
  const step = Math.max(1, Math.floor(a.sd * 0.45));
  const by = step >= 8 ? step : 1;
  const out = new Float64Array(a.p.length + b.p.length - 1);
  for (let i = 0; i < a.p.length; i += by) {
    const x = a.p[i] * by;
    for (let j = 0; j < b.p.length; j++) out[i + j] += x * b.p[j];
  }
  return { lo: a.lo + b.lo, p: out, sd: Math.hypot(a.sd, b.sd) };
}

/** W(t, 0..cols − 1) at one t: expected payout with c table players and the field's finished players placed before. */
function expectedPay(groups: readonly RaceGroup[], pay: Float64Array, t: number, cols: number, out: Float64Array, at: number) {
  const pmfs = groups.map((g) => binomialPmf(g.n, -Math.expm1(-g.s * t), Math.exp(-g.s * t))).sort((a, b) => a.sd - b.sd);
  const f = pmfs.reduce(convolve, POINT);
  for (let c = 0; c < cols; c++) {
    let v = 0;
    const end = Math.min(f.p.length, pay.length - c - f.lo);
    for (let i = 0; i < end; i++) v += f.p[i] * pay[c + f.lo + i];
    out[at + c] = v;
  }
}

/** Quadrature nodes of one field + payout table, extended on demand up to the largest t a table needs. */
export interface FieldGrid {
  groups: readonly RaceGroup[];
  pay: Float64Array;
  /** Table seats covered: W has `cols` columns (finished table players 0..cols − 1). */
  cols: number;
  /** Nodes so far, with their weights; W[i * cols + c]. */
  size: number;
  t: Float64Array;
  weight: Float64Array;
  W: Float64Array;
  /** The nodes cover [0, end]; `closed`: nothing is paid beyond it. */
  end: number;
  closed: boolean;
  /** Width of the first panel. */
  first: number;
}

/** `total`: all chips in play (table + field); only its power of two enters, so equal inputs give equal grids. */
export function fieldGrid(groups: readonly RaceGroup[], pay: Float64Array, cols: number, total: number): FieldGrid {
  return {
    groups, pay, cols, size: 0, t: new Float64Array(0), weight: new Float64Array(0), W: new Float64Array(0), end: 0,
    closed: pay.length === 0, first: firstPanel(total),
  };
}
const firstPanel = (total: number) => 2 ** -Math.ceil(Math.log2(total));

/** Adds panels until the grid covers [0, tMax] or nothing is paid any more. */
function extend(g: FieldGrid, tMax: number) {
  while (!g.closed && g.end < tMax) {
    let rate = 0, variance = 0;
    for (const { n, s } of g.groups) {
      const q = Math.exp(-s * g.end);
      rate += n * s * q;
      variance += n * q * -Math.expm1(-s * g.end);
    }
    const h = Math.min(g.first + PANEL_GROWTH * g.end, rate > 0 ? (PANEL_SD * Math.sqrt(1 + variance)) / rate : Infinity);
    const need = g.size + GL_N;
    if (g.t.length < need) {
      const grow = (a: Float64Array, len: number) => { const b = new Float64Array(len); b.set(a); return b; };
      const cap = Math.max(need, g.t.length * 2, 16 * GL_N);
      g.t = grow(g.t, cap);
      g.weight = grow(g.weight, cap);
      g.W = grow(g.W, cap * g.cols);
    }
    let paid = false;
    for (let i = 0; i < GL_N; i++) {
      const at = g.size + i;
      g.t[at] = g.end + h * GL_X[i];
      g.weight[at] = h * GL_W[i];
      expectedPay(g.groups, g.pay, g.t[at], g.cols, g.W, at * g.cols);
      paid ||= g.W[at * g.cols] > g.pay[0] * 1e-16;
    }
    g.size = need;
    g.end += h;
    if (!paid) g.closed = true; // the finished players only grow with t: every later place is unpaid too
  }
}

/** Equity of every table player (stacks > 0, at most grid.cols of them), as a share of the prize pool. */
export function raceEquity(stacks: readonly number[], grid: FieldGrid): Float64Array {
  const n = stacks.length;
  const { cols } = grid;
  if (n > cols) throw new Error(`Lưới ICM chỉ đủ cho ${cols} người ở bàn`);
  // A stack below MIN_STACK of all chips is worth the same as MIN_STACK; it would only stretch the range of t.
  const s = stacks.map((x) => Math.max(MIN_STACK, x));
  const tMax = DONE / Math.min(...s);
  extend(grid, tMax);
  const eq = new Float64Array(n);
  const q = new Float64Array(n);
  // before[c]: probability that c of the players before i have finished; after[i * cols + c]: expected payout with c
  // finished among them, over the players after i and the field.
  const before = new Float64Array(n + 1);
  const after = new Float64Array(n * cols);
  for (let k = 0; k < grid.size; k++) {
    const t = grid.t[k];
    if (t > tMax) break; // the grid may reach further (other tables): the result does not depend on it
    for (let i = 0; i < n; i++) q[i] = Math.exp(-s[i] * t);
    const last = (n - 1) * cols;
    for (let c = 0; c < n; c++) after[last + c] = grid.W[k * cols + c];
    for (let i = n - 2; i >= 0; i--) {
      const q1 = q[i + 1], p1 = 1 - q1;
      const row = i * cols;
      for (let c = 0; c <= i; c++) after[row + c] = q1 * after[row + cols + c] + p1 * after[row + cols + c + 1];
    }
    before.fill(0);
    before[0] = 1;
    for (let i = 0; i < n; i++) {
      const row = i * cols;
      let v = 0;
      for (let c = 0; c <= i; c++) v += before[c] * after[row + c];
      eq[i] += grid.weight[k] * s[i] * q[i] * v;
      const p = 1 - q[i];
      for (let c = i + 1; c > 0; c--) before[c] = before[c] * q[i] + before[c - 1] * p;
      before[0] *= q[i];
    }
  }
  return eq;
}

/** Equity of ONE player of each field group (share of the prize pool), given the table's stacks (> 0). */
export function raceGroupEquity(stacks: readonly number[], groups: readonly RaceGroup[], pay: Float64Array, total: number): number[] {
  return groups.map((g, gi) => {
    // One player of the group joins the table; the rest stays in the field.
    const rest = groups.map((x, i) => (i === gi ? { n: x.n - 1, s: x.s } : x)).filter((x) => x.n > 0);
    return raceEquity([...stacks, g.s], fieldGrid(rest, pay, stacks.length + 1, total))[stacks.length];
  });
}
