// Push/fold "Nash charts" (B-4): for a table setup, per position and hand class, the LARGEST uniform stack (bb) at which
// the hand is in the Nash shove range when the action folds to that position (opener chart), and the largest stack at
// which the BB calls a shove from a given opener (call chart).
//
// Method: the multiway push/fold game (pushfoldMulti.ts: one caller at most, chipEV) is solved at every stack of a
// uniform-stack grid (CHART_MIN..CHART_MAX bb, step CHART_STEP; every seat holds the same stack); per class the chart
// value is the largest grid stack where the solver's frequency is ≥ CHART_THRESHOLD.
// Monotonicity assumption: a hand that is a shove (call) at stack S is one at every smaller stack, so one number per
// hand describes the whole grid. This holds for almost every class; a few (mostly suited / connected hands near the
// boundary, and hands whose frequency is mixed close to 0.5) drop below the threshold at some smaller grid stack. Those
// classes are reported with their largest stack anyway and FLAGGED (`pushGaps` / `callGaps`), so the UI can say the
// chart is approximate for them. Values are grid stacks (multiples of 0.5bb); the value is CHART_PLUS ("20+") when the
// hand is played at every grid stack, 0 ("—") when at none.
//
// Only chipEV: an ICM / PKO chart depends on the payouts, field and bounties (one chart per tournament state, each ≈ 40
// ICM solves): the solver view covers those spots.
import { MultiGame, positionLabels, solveMultiPushFold, TieEquityMatrix } from './pushfoldMulti';
import { N_CLASSES } from './pushfold';
import type { AnteType } from './tournament';

export const CHART_MIN = 1;
export const CHART_MAX = 20;
export const CHART_STEP = 0.5;
/** Uniform stacks (bb) solved for a chart: 1, 1.5, ..., 20. */
export const CHART_GRID: number[] = Array.from({ length: (CHART_MAX - CHART_MIN) / CHART_STEP + 1 }, (_, i) => CHART_MIN + i * CHART_STEP);
/** "Played at every grid stack": shown as "20+". */
export const CHART_PLUS = CHART_MAX + CHART_STEP;
/** A class is in the range at a stack when the solver plays it with at least this frequency. */
export const CHART_THRESHOLD = 0.5;

export interface ChartSetup {
  /** Seats at the table (2..9). */
  n: number;
  ante: { type: AnteType; amount: number };
}

export interface NashChart extends ChartSetup {
  mode: 'chipEV';
  /** Position names in action order (the last one, BB, never opens). */
  labels: string[];
  /** push[k][class]: largest grid stack at which opener k (0 = first to act … n−2 = SB) shoves the class; 0 = none, CHART_PLUS = all. */
  push: number[][];
  /** call[k][class]: largest grid stack at which the BB calls opener k's shove (everyone in between folded). */
  call: number[][];
  /** Non-monotone classes per opener: below the reported value there is a grid stack where the class is NOT played. */
  pushGaps: number[][];
  callGaps: number[][];
}

/** Strategies of one solve that a chart reads: push[k][class] and the BB's call vs k, bbCall[k][class]. */
export interface ChartSolve {
  push: number[][];
  bbCall: number[][];
}

export const chartKey = (s: ChartSetup): string => `${s.n}|${s.ante.type}|${s.ante.amount}`;

/** The solver game of a chart at one uniform stack. */
export const chartGame = (s: ChartSetup, stack: number): MultiGame => ({
  stacks: Array<number>(s.n).fill(stack), ante: { ...s.ante }, mode: 'chipEV',
});

/**
 * One chart row from the frequencies of a class set at every grid stack (`freq[g][class]`, ascending `grid`): the
 * largest stack with freq ≥ threshold (0 if none, CHART_PLUS if the last grid stack), and the classes with a gap.
 */
export function chartRow(grid: number[], freq: ArrayLike<number>[]): { values: number[]; gaps: number[] } {
  const values = new Array<number>(N_CLASSES).fill(0);
  const gaps: number[] = [];
  for (let h = 0; h < N_CLASSES; h++) {
    let top = -1;
    for (let g = grid.length - 1; g >= 0; g--) if (freq[g][h] >= CHART_THRESHOLD) { top = g; break; }
    if (top < 0) continue;
    values[h] = top === grid.length - 1 ? CHART_PLUS : grid[top];
    for (let g = 0; g < top; g++) if (freq[g][h] < CHART_THRESHOLD) { gaps.push(h); break; }
  }
  return { values, gaps };
}

/** Builds a chart from one solve per grid stack (`solves[g]` solved at `grid[g]`, ascending). */
export function chartFromSolves(setup: ChartSetup, grid: number[], solves: ChartSolve[]): NashChart {
  const openers = setup.n - 1;
  const push: number[][] = [];
  const call: number[][] = [];
  const pushGaps: number[][] = [];
  const callGaps: number[][] = [];
  for (let k = 0; k < openers; k++) {
    const p = chartRow(grid, solves.map((s) => s.push[k]));
    const c = chartRow(grid, solves.map((s) => s.bbCall[k]));
    push.push(p.values); pushGaps.push(p.gaps);
    call.push(c.values); callGaps.push(c.gaps);
  }
  return { n: setup.n, ante: { ...setup.ante }, mode: 'chipEV', labels: positionLabels(setup.n), push, call, pushGaps, callGaps };
}

export interface BuildChartOptions {
  grid?: number[];
  /** Called after each grid stack: done = 1..grid.length. */
  onProgress?: (done: number, total: number) => void;
  /** Exploitability target per opening seat (bb) passed to the solver (default: the solver's). */
  target?: number;
}

/** Solves the setup at every grid stack (chipEV, uniform stacks) and builds its chart. Deterministic. */
export function buildNashChart(m: TieEquityMatrix, setup: ChartSetup, opts: BuildChartOptions = {}): NashChart {
  const grid = opts.grid ?? CHART_GRID;
  const solves: ChartSolve[] = grid.map((stack, g) => {
    const r = solveMultiPushFold(m, chartGame(setup, stack), { target: opts.target });
    opts.onProgress?.(g + 1, grid.length);
    return { push: r.push, bbCall: r.call.slice(0, setup.n - 1).map((c) => c[setup.n - 1]) };
  });
  return chartFromSolves(setup, grid, solves);
}

/** Display text of a chart value: "—" (none), "20+" (all), else the stack ("12.5"). */
export function formatChartValue(v: number): string {
  if (!(v > 0)) return '—';
  if (v >= CHART_PLUS) return `${CHART_MAX}+`;
  return String(v);
}

// ---- Compact JSON (the shipped charts): one character per class and position, value = alphabet[v / CHART_STEP]. ------

const ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

export interface EncodedChart extends ChartSetup {
  /** One 169-character string per opener. */
  push: string[];
  call: string[];
  pushGaps: number[][];
  callGaps: number[][];
}

export interface ChartFile {
  /** Grid and threshold the charts were built with, and the solver's exploitability target (bb). */
  grid: { min: number; max: number; step: number };
  threshold: number;
  target: number;
  charts: Record<string, EncodedChart>;
}

const encodeRow = (row: number[]): string => row.map((v) => {
  const i = Math.round(v / CHART_STEP);
  if (!(i >= 0 && i < ALPHABET.length)) throw new Error(`chart value out of range: ${v}`);
  return ALPHABET[i];
}).join('');

const decodeRow = (s: string): number[] => {
  if (s.length !== N_CLASSES) throw new Error('chart row must have 169 values');
  return Array.from(s, (ch) => {
    const i = ALPHABET.indexOf(ch);
    if (i < 0) throw new Error(`bad chart character ${ch}`);
    return i * CHART_STEP;
  });
};

export function encodeChart(c: NashChart): EncodedChart {
  return { n: c.n, ante: { ...c.ante }, push: c.push.map(encodeRow), call: c.call.map(encodeRow), pushGaps: c.pushGaps, callGaps: c.callGaps };
}

export function decodeChart(e: EncodedChart): NashChart {
  return {
    n: e.n, ante: { ...e.ante }, mode: 'chipEV', labels: positionLabels(e.n), push: e.push.map(decodeRow), call: e.call.map(decodeRow),
    pushGaps: e.pushGaps, callGaps: e.callGaps,
  };
}

/** Setups shipped precomputed (qa/scripts/gen-nash-charts.ts → nash-charts.json). */
export const SHIPPED_SETUPS: ChartSetup[] = [9, 8].flatMap((n) => [
  { n, ante: { type: 'none' as const, amount: 0 } },
  { n, ante: { type: 'bb' as const, amount: 1 } },
  { n, ante: { type: 'classic' as const, amount: 0.125 } },
]);

export const isShipped = (s: ChartSetup): boolean => SHIPPED_SETUPS.some((x) => chartKey(x) === chartKey(s));
