// Push/fold "Nash charts" (B-4): for a table setup, per position and hand class, the stack (bb) up to which the hand is
// in the Nash shove range when the action folds to that position (opener chart), and up to which a later seat calls a
// shove from a given opener, everyone in between folded (call charts: any caller vs any opener, same solves).
//
// Method: the multiway push/fold game (pushfoldMulti.ts: one caller at most, chipEV) is solved at every stack of a
// uniform-stack grid (CHART_MIN..CHART_MAX bb, step CHART_STEP; every seat holds the same stack) to a tight target
// (CHART_TARGET). Each decision is classified by its EV MARGIN against the solved strategies (EV(shove) − EV(fold), or
// EV(call) − EV(fold)), not by the solver's average frequency (QA B-4 P-1): the frequency of a near-indifferent hand
// keeps drifting long after its margin has settled, so a "freq ≥ 50%" rule read solver noise. A decision is
//  - in when margin ≥ CHART_EPS, out when margin ≤ −CHART_EPS,
//  - ≈ indifferent ("mixed") when |margin| < CHART_EPS (0.01bb per hand: whatever the choice, it costs < 1/100 bb);
//    for the chart it counts as played.
// Cell value (P-2): the LOWEST UNBROKEN stack S: the hand is played at every grid stack ≤ S ("shove at every stack ≤ S"
// is always true). 0 ("—") when not played at the smallest stack, CHART_PLUS ("20+") when played at every grid stack.
// Played stacks above S (non-monotone hands: wheel aces that shove short and again deeper because of blocker effects,
// but also pairs, broadways and suited connectors near the boundary) are kept as `islands` and listed by the UI
// ("A5s: ≤5, 11.5–20+"). A cell is `mixed` when the hand is ≈ indifferent at its boundary stack S: its exact number
// barely matters.
//
// Only chipEV: an ICM / PKO chart depends on the payouts, field and bounties (one chart per tournament state, each ≈ 40
// ICM solves): the solver view covers those spots.
import {
  CHART_MAX_ITERATIONS, CHART_TARGET, MultiGame, MultiMargins, positionLabels, solveMultiPushFold, TieEquityMatrix,
} from './pushfoldMulti';
import { N_CLASSES } from './pushfold';
import { realStrategy } from './shortRanges';
import type { Ante } from './tournament';

export const CHART_MIN = 1;
/** Below this stack a table of three or more shows the ranges of this stack: with everybody on 1bb all is in the pot anyway, and hands that shove at 3bb would fold there. */
export const CHART_TABLE_MIN = 2;
export const CHART_MAX = 20;
export const CHART_STEP = 0.5;
/** Uniform stacks (bb) solved for a chart: 1, 1.5, ..., 20. */
export const CHART_GRID: number[] = Array.from({ length: (CHART_MAX - CHART_MIN) / CHART_STEP + 1 }, (_, i) => CHART_MIN + i * CHART_STEP);
/** "Played at every grid stack": shown as "20+". */
export const CHART_PLUS = CHART_MAX + CHART_STEP;
/** Indifference band (bb per hand): |EV margin| below it = "≈ indifferent" (counted as played). */
export const CHART_EPS = 0.01;
/** Solver exploitability target and iteration cap of every chart solve, shipped and on demand (see pushfoldMulti.ts). */
export { CHART_MAX_ITERATIONS, CHART_TARGET };

export interface ChartSetup {
  /** Seats at the table (2..9). */
  n: number;
  ante: Ante;
}

/** Played-stack intervals [from, to] (grid stacks; to = CHART_PLUS: through the last grid stack). */
export type ChartRanges = [number, number][];

/** One chart (one opener, or one caller vs one opener): a value per class, plus the mixed and non-monotone classes. */
export interface ChartRow {
  /** Lowest unbroken stack per class: 0 = not played at CHART_MIN, CHART_PLUS = played at every grid stack. */
  values: number[];
  /** Classes ≈ indifferent at their boundary stack (ascending). */
  mixed: number[];
  /** Non-monotone classes: played stack ranges ABOVE the value (by class index). */
  islands: Record<number, ChartRanges>;
}

export interface NashChart extends ChartSetup {
  mode: 'chipEV';
  /** Position names in action order (the last one, BB, never opens). */
  labels: string[];
  /** push[k]: opener k (0 = first to act … n−2 = SB) shoves when folded to. */
  push: ChartRow[];
  /** call[k][j]: seat j (> k) calls k's shove, everyone in between folded; null for j ≤ k. */
  call: (ChartRow | null)[][];
}

/** The setup of a table size and ante: the amount of "no ante" is always 0 (one chart, one key). */
export const chartSetup = (n: number, ante: Ante): ChartSetup => ({ n, ante: { type: ante.type, amount: ante.type === 'none' ? 0 : ante.amount } });

/** Key of a setup (normalised: "no ante" with any amount is the same chart). */
export const chartKey = (s: ChartSetup): string => `${s.n}|${s.ante.type}|${s.ante.type === 'none' ? 0 : s.ante.amount}`;

/** The solver game of a chart at one uniform stack. */
export const chartGame = (s: ChartSetup, stack: number): MultiGame => ({
  stacks: Array<number>(s.n).fill(stack), ante: { ...s.ante }, mode: 'chipEV',
});

/** 2 = in, 1 = ≈ indifferent, 0 = out (NaN: out). */
const classify = (margin: number): number => (margin >= CHART_EPS ? 2 : margin > -CHART_EPS ? 1 : 0);

/** One chart row from the EV margins of a decision at every grid stack (`margins[g][class]`, ascending `grid`). */
export function chartRow(grid: number[], margins: ArrayLike<number>[]): ChartRow {
  const last = grid.length - 1;
  const values = new Array<number>(N_CLASSES).fill(0);
  const mixed: number[] = [];
  const islands: Record<number, ChartRanges> = {};
  const at = (g: number) => (g === last ? CHART_PLUS : grid[g]);
  for (let h = 0; h < N_CLASSES; h++) {
    const st = margins.map((m) => classify(m[h]));
    let top = -1;
    while (top < last && st[top + 1] > 0) top++;
    if (top >= 0) {
      values[h] = at(top);
      if (st[top] === 1) mixed.push(h);
    }
    const ranges: ChartRanges = [];
    for (let g = top + 1; g <= last; g++) {
      if (!st[g]) continue;
      let e = g;
      while (e < last && st[e + 1] > 0) e++;
      ranges.push([grid[g], at(e)]);
      g = e;
    }
    if (ranges.length) islands[h] = ranges;
  }
  return { values, mixed, islands };
}

/** Builds a chart from the EV margins of one solve per grid stack (`solves[g]` solved at `grid[g]`, ascending). */
export function chartFromSolves(setup: ChartSetup, grid: number[], solves: MultiMargins[]): NashChart {
  const { n } = setup;
  const push: ChartRow[] = [];
  const call: (ChartRow | null)[][] = [];
  for (let k = 0; k < n - 1; k++) {
    push.push(chartRow(grid, solves.map((s) => s.push[k])));
    call.push(Array.from({ length: n }, (_, j) => (j > k ? chartRow(grid, solves.map((s) => s.call[k][j])) : null)));
  }
  return { n, ante: { ...setup.ante }, mode: 'chipEV', labels: positionLabels(n), push, call };
}

/** EV margins of the setup's solve at one grid stack (chipEV, uniform stacks; CHART_TARGET unless given). */
export function chartStackSolve(m: TieEquityMatrix, setup: ChartSetup, stack: number, target = CHART_TARGET): MultiMargins {
  const game = chartGame(setup, setup.n > 2 ? Math.max(stack, CHART_TABLE_MIN) : stack), res = solveMultiPushFold(m, game, { target, maxIterations: CHART_MAX_ITERATIONS, margins: true });
  // Few bb: the one-caller ranges are cut to real widths (shortRanges.ts); what is cut off is out, what is left is in.
  const real = realStrategy(game, res), { push, call } = res.margins!;
  const cut = <T extends ArrayLike<number>>(margin: T, row: number[], was: number[]): ArrayLike<number> =>
    row === was ? margin : Array.from(margin, (x, h) => (row[h] >= 0.5 ? Math.max(x, CHART_EPS) : -1));
  return { push: push.map((x, k) => (k < setup.n - 1 ? cut(x, real.push[k], res.push[k]) : x)), call: call.map((rows, k) => rows.map((x, j) => (j > k && k < setup.n - 1 ? cut(x, real.call[k][j], res.call[k][j]) : x))) } as MultiMargins;
}

interface BuildChartOptions {
  grid?: number[];
  /** Called after each grid stack: done = 1..grid.length. */
  onProgress?: (done: number, total: number) => void;
  /** Exploitability target per opening seat (bb), default CHART_TARGET. */
  target?: number;
}

/** Solves the setup at every grid stack (chipEV, uniform stacks) and builds its chart. Deterministic. */
export function buildNashChart(m: TieEquityMatrix, setup: ChartSetup, opts: BuildChartOptions = {}): NashChart {
  const grid = opts.grid ?? CHART_GRID;
  const solves = grid.map((stack, g) => {
    const r = chartStackSolve(m, setup, stack, opts.target);
    opts.onProgress?.(g + 1, grid.length);
    return r;
  });
  return chartFromSolves(setup, grid, solves);
}

/** Display text of a chart value: "—" (none), "20+" (all), else the stack ("12.5"). */
export function formatChartValue(v: number): string {
  if (!(v > 0)) return '—';
  if (v >= CHART_PLUS) return `${CHART_MAX}+`;
  return String(v);
}

/** Played stacks of a class as text, e.g. "≤5, 11.5–20+" (value 5, range [11.5, CHART_PLUS]); "—" when none. */
export function formatRanges(value: number, ranges: ChartRanges = []): string {
  const parts = value > 0 ? [`≤${formatChartValue(value)}`] : [];
  // A range of only the last grid stack ([CHART_MAX, CHART_PLUS]) reads "20+", not "20–20+".
  for (const [a, b] of ranges) parts.push(a === b || (a >= CHART_MAX && b >= CHART_PLUS) ? formatChartValue(b) : `${formatChartValue(a)}–${formatChartValue(b)}`);
  return parts.length ? parts.join(', ') : '—';
}

/**
 * The range of a chart row at one grid stack (B-81): 169 weights in {0, 1}. A class is played when its unbroken value
 * reaches the stack, or the stack lies in one of its islands (to = CHART_PLUS: through CHART_MAX). ≈ indifferent classes
 * count as played (the chart's convention); charts store in / out, not frequencies. Throws for a non-grid stack.
 */
export function chartRangeAt(row: ChartRow, stack: number): number[] {
  if (!CHART_GRID.includes(stack)) throw new Error(`not a chart stack: ${stack}`);
  return row.values.map((v, h) => (v >= stack || (row.islands[h] ?? []).some(([a, b]) => stack >= a && stack <= Math.min(b, CHART_MAX)) ? 1 : 0));
}

// ---- Compact JSON (shipped / stored charts): one character per class, value = alphabet[v / CHART_STEP]. ------------

const ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const MAX_INDEX = Math.round(CHART_PLUS / CHART_STEP);

export interface EncodedRow {
  /** 169 characters. */
  v: string;
  /** Mixed classes, and the non-monotone ranges by class (omitted when empty). */
  m?: number[];
  i?: Record<string, ChartRanges>;
}

export interface EncodedChart extends ChartSetup {
  push: EncodedRow[];
  /** call[k][j]: null for j ≤ k. */
  call: (EncodedRow | null)[][];
}

/** A shipped / stored chart file: the method parameters it was built with, and the chart. */
export interface ChartFile {
  grid: { min: number; max: number; step: number };
  eps: number;
  target: number;
  chart: EncodedChart;
}

/** A chart value is 0, a grid stack or CHART_PLUS. */
const isChartValue = (v: unknown): v is number => {
  if (typeof v !== 'number') return false;
  const i = v / CHART_STEP;
  return Number.isInteger(i) && (i === 0 || (v >= CHART_MIN && i <= MAX_INDEX));
};

const encodeValues = (row: number[]): string => {
  if (row.length !== N_CLASSES) throw new Error('chart row must have 169 values');
  return row.map((v) => {
    if (!isChartValue(v)) throw new Error(`chart value out of range: ${v}`);
    return ALPHABET[v / CHART_STEP];
  }).join('');
};

const decodeValues = (s: unknown): number[] => {
  if (typeof s !== 'string' || s.length !== N_CLASSES) throw new Error('chart row must have 169 values');
  return Array.from(s, (ch) => {
    const i = ALPHABET.indexOf(ch);
    if (!isChartValue(i * CHART_STEP)) throw new Error(`bad chart character ${ch}`);
    return i * CHART_STEP;
  });
};

const isClass = (h: unknown): h is number => Number.isInteger(h) && (h as number) >= 0 && (h as number) < N_CLASSES;

function encodeRow(r: ChartRow): EncodedRow {
  const e: EncodedRow = { v: encodeValues(r.values) };
  if (r.mixed.length) e.m = r.mixed;
  if (Object.keys(r.islands).length) e.i = r.islands;
  return e;
}

function decodeRow(e: unknown): ChartRow {
  if (!e || typeof e !== 'object') throw new Error('bad chart row');
  const { v, m = [], i = {} } = e as EncodedRow;
  const values = decodeValues(v);
  if (!Array.isArray(m) || !m.every(isClass)) throw new Error('bad mixed classes');
  if (!i || typeof i !== 'object') throw new Error('bad chart ranges');
  const islands: Record<number, ChartRanges> = {};
  for (const [hs, rs] of Object.entries(i)) {
    const h = Number(hs);
    const ok = isClass(h) && Array.isArray(rs) && rs.length > 0 && rs.every((x, k) => Array.isArray(x) && x.length === 2
      && isChartValue(x[0]) && isChartValue(x[1]) && x[0] > values[h] && x[0] <= x[1] && (k === 0 || x[0] > rs[k - 1][1]));
    if (!ok) throw new Error(`bad chart ranges for class ${hs}`);
    islands[h] = rs;
  }
  return { values, mixed: m, islands };
}

export function encodeChart(c: NashChart): EncodedChart {
  return { n: c.n, ante: { ...c.ante }, push: c.push.map(encodeRow), call: c.call.map((row) => row.map((r) => (r ? encodeRow(r) : null))) };
}

/** Decodes and validates a chart: throws on any malformed part (QA B-4 R-5). */
export function decodeChart(e: EncodedChart): NashChart {
  const n = e?.n;
  if (!Number.isInteger(n) || n < 2 || n > 9) throw new Error('bad chart table size');
  if (!e.ante || !['none', 'bb', 'classic'].includes(e.ante.type) || !(e.ante.amount >= 0)) throw new Error('bad chart ante');
  if (!Array.isArray(e.push) || e.push.length !== n - 1 || !Array.isArray(e.call) || e.call.length !== n - 1) throw new Error('bad chart row count');
  const call = e.call.map((row, k) => {
    if (!Array.isArray(row) || row.length !== n) throw new Error('bad chart row count');
    return row.map((r, j) => {
      if (j > k) return decodeRow(r);
      if (r !== null) throw new Error('bad chart row count');
      return null;
    });
  });
  return { n, ante: { type: e.ante.type, amount: e.ante.amount }, mode: 'chipEV', labels: positionLabels(n), push: e.push.map(decodeRow), call };
}

/** The method parameters a chart file must have been built with (else it is stale and rejected). */
const HEADER = { grid: { min: CHART_MIN, max: CHART_MAX, step: CHART_STEP }, eps: CHART_EPS, target: CHART_TARGET } as const;

export const encodeChartFile = (c: NashChart): ChartFile => ({ ...HEADER, chart: encodeChart(c) });

/** Decodes a chart file, checking that it was built with the current grid, band and target. */
export function decodeChartFile(f: ChartFile): NashChart {
  const g = f?.grid;
  if (!f || g?.min !== HEADER.grid.min || g.max !== HEADER.grid.max || g.step !== HEADER.grid.step || f.eps !== HEADER.eps || f.target !== HEADER.target) {
    throw new Error('chart file built with other parameters');
  }
  return decodeChart(f.chart);
}

/** File name (without .json) of a setup's chart under src/lib/nash-charts/. */
export const chartFileName = (s: ChartSetup): string => `nash-${s.n}-${s.ante.type}-${s.ante.amount}`;

/** The standard antes of the chart view. */
export const STANDARD_ANTES: Ante[] = [{ type: 'none', amount: 0 }, { type: 'bb', amount: 1 }, { type: 'classic', amount: 0.125 }];

/**
 * Setups shipped precomputed (qa/scripts/gen-nash-charts.ts → src/lib/nash-charts/*.json, one lazy chunk each): every
 * table size × standard ante, plus heads-up with a 10% ante. Only other ante amounts are computed on demand.
 */
export const SHIPPED_SETUPS: ChartSetup[] = [
  ...[9, 8, 7, 6, 2].flatMap((n) => STANDARD_ANTES.map((ante) => ({ n, ante: { ...ante } }))),
  { n: 2, ante: { type: 'classic', amount: 0.1 } },
];

/** chartKey of every shipped setup. */
export const SHIPPED_KEYS: ReadonlySet<string> = new Set(SHIPPED_SETUPS.map(chartKey));

export const isShipped = (s: ChartSetup): boolean => SHIPPED_KEYS.has(chartKey(s));

/**
 * Discrete colour scale of the chart view: one cobalt ramp, palest = short stacks only, darkest = played
 * without a gap up to a deep stack; it gets darker at every step, so it reads without colour vision (B-73). Upper bounds in bb; `ink`: dark text.
 */
export const CHART_BINS: { max: number; color: string; label: string; ink: boolean }[] = [
  { max: 3, color: '#CBDAF4', label: '1–3', ink: true },
  { max: 5, color: '#A9C0EC', label: '3.5–5', ink: true },
  { max: 8, color: '#86A4DF', label: '5.5–8', ink: true },
  { max: 12, color: '#6588D2', label: '8.5–12', ink: true },
  { max: 16, color: '#4668B8', label: '12.5–16', ink: false },
  { max: CHART_MAX, color: '#2F4C9C', label: `16.5–${CHART_MAX}`, ink: false },
  { max: CHART_PLUS, color: '#172B62', label: `${CHART_MAX}+`, ink: false },
];

/** Cell colour of a value: values above CHART_PLUS get the last bin, 0 / negative / NaN the empty cell (QA B-4 R-5). */
export const chartColor = (v: number): string => chartBin(v)?.color ?? 'var(--cell)';
/** The cell of a value takes dark text (an empty cell too). */
export const chartInk = (v: number): boolean => chartBin(v)?.ink ?? true;
const chartBin = (v: number) => (v > 0 ? CHART_BINS.find((b) => v <= b.max) ?? CHART_BINS[CHART_BINS.length - 1] : undefined);
