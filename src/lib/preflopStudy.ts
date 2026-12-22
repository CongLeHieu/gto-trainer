// Preflop Study (Phase 3 batch 1a, docs/PREFLOP.md §4): the game of the tournament settings at a uniform stack, the
// node the user picked (RFI / facing an open raise / facing an open all-in) and the node report shown by the UI
// (PreflopStudy.tsx). Pure; runs on the main thread on a solved opener sub-game (preflop.ts, solved in the worker).
import { callProb, nodePositions, positionLabels, RARE_NODE, seatOrder, settingsHero, TieEquityMatrix, vsRange } from './chips';
import { fmtBb, signed } from './format';
import { HAND_CLASSES, rangeWeight } from './hands';
import { clamp, largestRemainder } from './num';
import { PfAction, PreflopGame, PreflopNodeSolution, PreflopOpenerResult, PREFLOP_TARGET } from './preflop';
import { PF_GRID } from './preflopGrid';
import type { PreflopGridNote, PreflopSource } from './preflopService';
import type { TournamentSettings } from './tournament';

const N = 169;
const COMBOS = HAND_CLASSES.map((h) => h.combos.length);

export type PreflopNodeKind = 'rfi' | 'vsRaise' | 'vsJam';

/**
 * What the user picked. Positions are counted from the BB (0 = BB, 1 = SB, 2 = BTN …) so they survive table changes;
 * heroFromBb null = the settings' hero seat; openerFromBb null = the default opener for the hero (the position just
 * before the hero; BB: the BTN).
 */
export interface PreflopChoice { stackBb: number; kind: PreflopNodeKind; heroFromBb: number | null; openerFromBb: number | null }

export interface PreflopNode { kind: PreflopNodeKind; hero: number; opener: number }

/** The node kinds and their labels, as shown by Preflop Study and the Ranges import (one wording, B-81). */
export const PF_NODE_LABELS: readonly (readonly [PreflopNodeKind, string])[] = [['rfi', 'Open (RFI)'], ['vsRaise', 'Gặp open raise'], ['vsJam', 'Gặp open shove']];

/** The model has no SB limp yet: shown by Preflop Study and the Ranges import when the settings let the SB limp (QA B-81 P-2). */
export const PF_SB_LIMP_NOTICE = 'SB chỉ raise trong đợt này (limp sẽ có sau).';

/** Uniform-stack range of the UI (the solver accepts 10–100). */
export const PF_MIN_STACK = 15;
export const PF_MAX_STACK = 60;
/** The quick stack buttons and the snapping slider: the grid stacks (QA P3-1b R-9: one list). */
export const PF_QUICK_STACKS: readonly number[] = PF_GRID.stacks;
/** The push/fold Study covers ≤ 20bb: below this the view links to it. */
export const PF_PUSHFOLD_MAX = 20;
/** A class is "mixed" when no action reaches this frequency. */
export const PF_PURE = 0.9;
/**
 * A shown facing node whose opener range is below this share of hands gets the "range rất hẹp" note (QA P3-1b P-5):
 * there the EVs move by up to ±0.4bb between two equally valid solves (grid vs fresh), the frequencies do not.
 */
export const PF_NARROW_RANGE = 0.03;

/** The solver game of the settings: table size, antes and open size; every seat holds `stackBb`. */
export function preflopGameFromSettings(s: TournamentSettings, stackBb: number): PreflopGame {
  return { n: s.tableSize, stackBb, ante: { ...s.ante }, openBb: s.open.openBb };
}

/** Position (action order) of the settings' hero seat at a table of n with the settings' button, else the BTN. */
export function settingsHeroPosition(s: TournamentSettings, n: number): number {
  const b = Number.isInteger(s.buttonSeat) && s.buttonSeat >= 1 && s.buttonSeat <= n ? s.buttonSeat - 1 : 0;
  return settingsHero(s, { seats: seatOrder(n, b).map((i) => i + 1) });
}

/** Default opener facing an open: the position just before the hero; the BB faces the BTN (n ≥ 3). */
export const defaultOpener = (n: number, hero: number): number => (hero === n - 1 && n >= 3 ? n - 3 : hero - 1);

/**
 * Default opener of a facing node kind: vs a raise `defaultOpener`; vs an all-in the BB faces the SB (the most studied
 * jam node, B-63), any other hero the position just before him (heads-up: position 0 either way).
 */
export const defaultOpenerOf = (n: number, kind: PreflopNodeKind, hero: number): number =>
  kind === 'vsJam' && hero === n - 1 ? n - 2 : defaultOpener(n, hero);

/** The hero position asked for (settings or the picked one), rounded into the table; may be one no node of this kind has. */
export const requestedHero = (n: number, c: Pick<PreflopChoice, 'heroFromBb'>, heroDefault: number): number =>
  clamp(Math.round(c.heroFromBb === null ? heroDefault : n - 1 - c.heroFromBb), 0, n - 1);

/**
 * The node for a table of n: RFI hero ∈ UTG..SB (opener = hero); facing nodes hero ∈ first responder..BB and the
 * opener before the hero. `heroDefault` (position) is used when heroFromBb is null. Facing an open, a hero at position
 * 0 (who never faces one: from the settings, or picked on the RFI node and carried over) becomes the BB (B-63), not
 * the rare "UTG+1 vs UTG".
 */
export function preflopNode(n: number, c: Pick<PreflopChoice, 'kind' | 'heroFromBb' | 'openerFromBb'>, heroDefault: number): PreflopNode {
  const raw = requestedHero(n, c, heroDefault);
  const hero = c.kind !== 'rfi' && raw === 0 ? n - 1 : raw;
  return { kind: c.kind, ...nodePositions(n, c.kind === 'rfi', hero, c.openerFromBb, (h) => defaultOpenerOf(n, c.kind, h)) };
}

/**
 * The note next to "Vị trí hero" when the node shows another hero (`shown`, the node's) than the one `asked`
 * (requestedHero): facing an open "UTG không gặp open → BB", on RFI "BB không open → SB" (FIX-1 T-7); else null.
 */
export function heroNote(n: number, kind: PreflopNodeKind, asked: number, shown: number): string | null {
  if (shown === asked) return null;
  const labels = positionLabels(n);
  return `${labels[asked]} ${kind === 'rfi' ? 'không open' : 'không gặp open'} → ${labels[shown]}`;
}

/**
 * The opener to keep when the hero changes on a facing node (QA P3-1a R-2): the picked opener stays while it still acts
 * before the new hero, so switching between responders of the same opener needs no new solve; else null (default).
 */
export function keepOpener(n: number, c: Pick<PreflopChoice, 'kind' | 'openerFromBb'>, heroFromBb: number): number | null {
  if (c.kind === 'rfi' || c.openerFromBb === null) return null;
  return n - 1 - c.openerFromBb < n - 1 - heroFromBb ? c.openerFromBb : null;
}

/** The solved node of a sub-game (null when the result does not have it). */
export function nodeSolution(res: PreflopOpenerResult, node: PreflopNode): PreflopNodeSolution | null {
  if (node.kind === 'rfi') return res.open;
  return (node.kind === 'vsRaise' ? res.vsRaise : res.vsJam)[node.hero] ?? null;
}

export interface PreflopActionSummary { action: PfAction; size: number; pct: number; combos: number }

export interface PreflopReport {
  node: PreflopNode;
  labels: string[];
  stackBb: number;
  actions: PfAction[];
  sizes: number[];
  /** Per action, 169: frequency rounded to 3 decimals (each row sums to 1). */
  freq: number[][];
  /** Per action, 169: EV − EV(fold) in bb (fold = 0). */
  evVsFold: number[][];
  /** Per class: index (in `actions`) of the action with the highest EV. */
  best: number[];
  /** Per action: % of the 1326 hands and combos (combos sum to 1326). */
  summary: PreflopActionSummary[];
  /** Classes with no action ≥ PF_PURE. */
  mixed: number;
  /** Facing nodes: all-in equity of each class vs the opener's range reaching the hero (card removal); NaN when none. */
  equityVsOpener: number[] | null;
  /** Facing nodes: the opener raises (vsRaise) / jams (vsJam) less than RARE_NODE of hands. */
  rare: boolean;
  /** Facing nodes (not rare): the opener's range is below PF_NARROW_RANGE of hands (EVs unstable, P-5). */
  narrow: boolean;
  /** Share of hands (0..1) the opener raises / jams (facing nodes; RFI: the hero's raise + all-in). */
  openerFreq: number;
  /** The opener's raise size (bb; NaN without a raise branch) and all-in (his live stack). */
  openSize: number;
  openerAllIn: number;
  exploitability: number;
  iterations: number;
  converged: boolean;
  target: number;
}

/** Rounds a strategy row (per action) to 3 decimals keeping the sum at 1: the largest entry absorbs the rounding. */
function roundRow(vals: number[]): number[] {
  const r = vals.map((v) => Math.round(v * 1000) / 1000);
  const top = r.indexOf(Math.max(...r));
  r[top] = Math.round((r[top] + 1 - r.reduce((a, b) => a + b, 0)) * 1000) / 1000;
  return r;
}

/**
 * The opener's range reaching each responder seat j at a facing node kind (index = seat; null for j ≤ the opener): his
 * raise / jam frequency × P(the responders between him and j all fold | he holds h), from their strategies at that node
 * kind (card removal opener ↔ each responder, as the solver). The fold-through product is built seat by seat.
 */
export function openerRanges(m: TieEquityMatrix, res: PreflopOpenerResult, kind: 'vsRaise' | 'vsJam'): (number[] | null)[] {
  const a = res.open.actions.indexOf(kind === 'vsJam' ? 'allin' : 'raise');
  const f = a >= 0 ? res.open.freq[a] : new Float64Array(N);
  const through = new Float64Array(N).fill(1);
  return Array.from({ length: res.n }, (_, j) => {
    if (j <= res.k) return null;
    const range = Array.from(f, (x, h) => x * through[h]);
    const s = res[kind][j];
    if (s && j < res.n - 1) for (let h = 0; h < N; h++) through[h] *= callProb(m, h, s.freq[0]);
    return range;
  });
}

/** All-in equity of each class vs a range (weight per class), card removal included; NaN when the range is empty. */
const equityVs = (m: TieEquityMatrix, range: ArrayLike<number>): number[] => Array.from({ length: N }, (_, h) => vsRange(m, h, range)[1]);

/** Equity of every responder's classes vs the opener's range reaching him, per facing node kind (index = responder seat). */
export interface PreflopEquities { vsRaise: (number[] | null)[]; vsJam: (number[] | null)[] }

/**
 * The facing nodes' equities of a solved sub-game: computed once in the worker (which holds the matrix) and sent with
 * the result, so the page does not load the equity matrix.
 */
export function preflopEquities(m: TieEquityMatrix, res: PreflopOpenerResult): PreflopEquities {
  const of = (kind: 'vsRaise' | 'vsJam') => openerRanges(m, res, kind).map((range, j) => (range && res[kind][j] ? equityVs(m, range) : null));
  return { vsRaise: of('vsRaise'), vsJam: of('vsJam') };
}

/** The node report of a solved sub-game; equities vs the opener's range from `eqs` (preflopEquities, sent by the worker). */
export function preflopReport(res: PreflopOpenerResult, node: PreflopNode, eqs?: PreflopEquities): PreflopReport {
  const sol = nodeSolution(res, node);
  if (!sol) throw new Error('Tình huống không có trong lời giải');
  const nA = sol.actions.length;
  const freq: number[][] = Array.from({ length: nA }, () => new Array<number>(N));
  for (let h = 0; h < N; h++) {
    const row = roundRow(sol.freq.map((f) => f[h]));
    for (let a = 0; a < nA; a++) freq[a][h] = row[a];
  }
  const fold = sol.actions.indexOf('fold');
  const evVsFold = sol.ev.map((e) => Array.from(e, (v, h) => v - sol.ev[fold][h]));
  const best = Array.from({ length: N }, (_, h) => {
    let b = 0;
    for (let a = 1; a < nA; a++) if (sol.ev[a][h] > sol.ev[b][h] + 1e-12) b = a;
    return b;
  });
  const summary = sol.actions.map((action, a) => {
    let combos = 0;
    for (let h = 0; h < N; h++) combos += COMBOS[h] * freq[a][h];
    return { action, size: sol.sizes[a], pct: (combos / 1326) * 100, combos };
  });
  let mixed = 0;
  for (let h = 0; h < N; h++) if (freq.every((f) => f[h] < PF_PURE)) mixed++;
  let equityVsOpener: number[] | null = null;
  let openerFreq: number;
  if (node.kind === 'rfi') {
    openerFreq = 1 - rangeWeight(res.open.freq[res.open.actions.indexOf('fold')]);
  } else {
    const a = res.open.actions.indexOf(node.kind === 'vsJam' ? 'allin' : 'raise');
    openerFreq = a >= 0 ? rangeWeight(res.open.freq[a]) : 0;
    equityVsOpener = eqs?.[node.kind][node.hero] ?? null;
  }
  return {
    node, labels: res.labels, stackBb: res.stackBb, actions: sol.actions, sizes: sol.sizes, freq, evVsFold, best, summary, mixed,
    equityVsOpener, rare: node.kind !== 'rfi' && openerFreq < RARE_NODE, narrow: node.kind !== 'rfi' && openerFreq >= RARE_NODE && openerFreq < PF_NARROW_RANGE, openerFreq,
    openSize: res.open.sizes[res.open.actions.indexOf('raise')] ?? NaN, openerAllIn: res.open.sizes[res.open.actions.indexOf('allin')],
    exploitability: res.exploitability, iterations: res.iterations, converged: res.converged, target: res.target,
  };
}

// ---------------------------------------------------------------------------------------------
// Texts (Vietnamese UI, English poker terms)
// ---------------------------------------------------------------------------------------------

/** Action name at a node: the hero's raise is "Raise" first in, "3-bet" facing an open; with its size when given. */
export function actionLabel(kind: PreflopNodeKind, a: PfAction, size?: number): string {
  const name = a === 'fold' ? 'Fold' : a === 'call' ? 'Call' : a === 'allin' ? 'All-in' : kind === 'rfi' ? 'Raise' : '3-bet';
  return size !== undefined && size > 0 && (a === 'raise' || a === 'allin') ? `${name} ${fmtBb(size)}bb` : name;
}

/** "BTN open (RFI) — 25bb — chipEV" / "BB vs BTN open 2bb — 25bb — chipEV" / "BB vs BTN shove — 25bb — chipEV". */
export function nodeTitle(r: Pick<PreflopReport, 'node' | 'labels' | 'stackBb' | 'openSize'>): string {
  const { node, labels } = r;
  const tail = `— ${fmtBb(r.stackBb)}bb — chipEV`;
  if (node.kind === 'rfi') return `${labels[node.hero]} open (RFI) ${tail}`;
  const what = node.kind === 'vsRaise' ? `open ${fmtBb(r.openSize)}bb` : 'shove';
  return `${labels[node.hero]} vs ${labels[node.opener]} ${what} ${tail}`;
}

const pct1 = (x: number) => `${x.toFixed(1)}%`;

/**
 * Range summary: RFI "Raise 18.6% (247/1326 combo) · All-in 0.8% · Fold 80.6%"; facing "Defend 42.1% = Call 30.2% ·
 * 3-bet 8.1% · All-in 3.8% · Fold 57.9%"; then "hỗn hợp: N loại tay" (hand classes of 169).
 */
export function summaryText(r: Pick<PreflopReport, 'node' | 'summary' | 'mixed'>): string {
  const kind = r.node.kind;
  const fold = r.summary.find((s) => s.action === 'fold')!;
  const plays = r.summary.filter((s) => s.action !== 'fold');
  const parts = plays.map((s, i) => `${actionLabel(kind, s.action)} ${pct1(s.pct)}${kind === 'rfi' && i === 0 ? ` (${s.combos.toFixed(0)}/1326 combo)` : ''}`);
  const head = kind === 'rfi' ? parts.join(' · ') : `Defend ${pct1(100 - fold.pct)} = ${parts.join(' · ')}`;
  return `${head} · Fold ${pct1(fold.pct)} · hỗn hợp: ${r.mixed} loại tay`;
}

/**
 * Whole percentages of a strategy row (frequencies summing to 1) that sum to exactly 100 (QA P3-1b P-7: the grid's
 * 0.5% steps rounded one by one gave "Fold 100%, Raise 1%"): largest remainder, ties to the smaller frequency, so a
 * 99.5 / 0.5 row reads 99 / 1.
 */
export function pctRow(f: readonly number[]): number[] {
  const tot = f.reduce((a, b) => a + b, 0);
  const raw = f.map((x) => (tot > 0 ? (x / tot) * 100 : 0));
  // Remainders compared at 1e-6: float noise (0.145 × 100 = 14.4999…) must not break a .5 / .5 tie.
  return largestRemainder(raw, tot > 0 ? 100 : 0, (a, b) => raw[a] - raw[b] || a - b, { eps: 1e-9, remScale: 1e6 });
}

/** The note of a narrow facing node (PF_NARROW_RANGE): "Range của BTN rất hẹp (1.2% tay) — …". */
export const narrowRangeText = (opener: string, openerFreq: number): string =>
  `Range của ${opener} rất hẹp (${(openerFreq * 100).toFixed(1)}% tay) — EV ở đây nhạy với làm tròn / hội tụ (±0.4bb); xem tần suất hơn là EV.`;

/**
 * An EV difference rounded as shown (2 decimals; −0.004 → 0, no −0): the sign and the colour follow the displayed value,
 * as study.ts `signed` (QA P3-1a T-4: "−0.00bb" in red read as a loss).
 */
export const shownEv = (x: number): number => +x.toFixed(2) || 0;

/** EV difference in bb with an explicit sign ("+0.52bb", "−1.20bb", "+0.00bb" for anything that rounds to 0). */
export const fmtEvBb = (x: number): string => (Number.isFinite(x) ? `${signed(x, 2, { forceSign: true })}bb` : '—');

// ---------------------------------------------------------------------------------------------
// Shipped grid vs on-demand solve (B-43, docs/PREFLOP.md §8.5)
// ---------------------------------------------------------------------------------------------

/** Badge `.pf-source`: where the chart on screen comes from (neither is "more exact": same solver, same model). */
export const PF_SOURCE: Record<PreflopSource, { label: string; tip: string }> = {
  grid: {
    label: 'Dữ liệu tính sẵn',
    tip: 'Giải trước bằng cùng solver và cùng mô hình xấp xỉ (exploitability ≤ 0.002 bb sau khi làm tròn), tần suất làm tròn 0.5%. Nhanh hơn; độ chính xác ngang giải trực tiếp.',
  },
  solve: { label: 'Giải trực tiếp', tip: 'Giải ngay trên máy bạn cho thiết lập / stack này.' },
};

/** Settings off the grid: every stack is solved when chosen. */
export const PF_OFF_GRID_NOTICE = 'Thiết lập này không có dữ liệu tính sẵn (có sẵn: open 2 / 2.2 / 2.5bb; BB ante 1bb, ante cổ điển 12.5% hoặc không ante; stack 15/20/25/30/40/50/60bb) — mỗi stack được giải khi chọn (vài giây).';

/** A grid setting that had to be solved on demand (gridNote of the worker's answer). */
export function gridNoteText(note: PreflopGridNote): string {
  return note === 'fetch'
    ? 'Không tải được dữ liệu tính sẵn (mạng?) — đã giải trực tiếp.'
    : 'Dữ liệu tính sẵn không đọc được hoặc không khớp phiên bản solver — đã giải trực tiếp.';
}

/**
 * Footer of a grid answer: the decoded profile's exploitability and the build's iterations; "chưa đạt mục tiêu" when
 * it is above the on-demand target (the loader does not serve such a file, R-1; kept honest if one ever shows).
 */
export function gridFooterText(exploitability: number, opener: string, iterations: number, converged = true): string {
  return `Dữ liệu tính sẵn · exploitability ${exploitability.toFixed(4)} bb / khi fold tới ${opener} (sau làm tròn) · giải trước ${iterations} vòng lặp`
    + (converged ? '' : ` — chưa đạt mục tiêu ${PREFLOP_TARGET} bb`);
}

/** The "Stack khác" input: a whole stack in the UI range that is not a grid stack (those are on the slider); else null. */
export function otherStack(input: string): number | null {
  const s = Number(input);
  return input.trim() !== '' && Number.isInteger(s) && s >= PF_MIN_STACK && s <= PF_MAX_STACK && !PF_QUICK_STACKS.includes(s) ? s : null;
}

/**
 * Why the "Stack khác" input cannot be solved (QA P3-1b R-7), or null (empty input, or a valid stack): a grid stack
 * has its quick button; anything else is outside the whole 15–60bb stacks.
 */
export function otherStackHint(input: string): string | null {
  if (input.trim() === '' || otherStack(input) !== null) return null;
  const s = Number(input);
  return PF_QUICK_STACKS.includes(s)
    ? `${s}bb có dữ liệu tính sẵn — chọn nút ${s}.`
    : `Nhập stack nguyên từ ${PF_MIN_STACK} đến ${PF_MAX_STACK}bb.`;
}

/** Index of the grid stack nearest to `stackBb` (the snapping slider's thumb; ties to the smaller stack). */
export function nearestGridStack(stackBb: number): number {
  let b = 0;
  PF_QUICK_STACKS.forEach((s, i) => { if (Math.abs(s - stackBb) < Math.abs(PF_QUICK_STACKS[b] - stackBb)) b = i; });
  return b;
}
