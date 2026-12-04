// Preflop Study (Phase 3 batch 1a, docs/PREFLOP.md §4): the game of the tournament settings at a uniform stack, the
// node the user picked (RFI / facing an open raise / facing an open all-in) and the node report shown by the UI
// (PreflopStudy.tsx). Pure; runs on the main thread on a solved opener sub-game (preflop.ts, solved in the worker).
import { fmtBb } from './format';
import { HAND_CLASSES, rangeWeight } from './hands';
import type { PfAction, PreflopGame, PreflopNodeSolution, PreflopOpenerResult } from './preflop';
import { seatOrder, TieEquityMatrix } from './pushfoldMulti';
import { callProb, vsRange } from './study';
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

/** Uniform-stack range of the UI (the solver accepts 10–100). */
export const PF_MIN_STACK = 15;
export const PF_MAX_STACK = 60;
export const PF_QUICK_STACKS = [15, 20, 25, 30, 40, 50, 60];
/** The push/fold Study covers ≤ 20bb: below this the view links to it. */
export const PF_PUSHFOLD_MAX = 20;
/** A facing node is "rare" when the opener raises / jams less than this share of hands. */
export const PF_RARE = 0.001;
/** A class is "mixed" when no action reaches this frequency. */
export const PF_PURE = 0.9;

/** The solver game of the settings: table size, antes and open size; every seat holds `stackBb`. */
export function preflopGameFromSettings(s: TournamentSettings, stackBb: number): PreflopGame {
  return { n: s.tableSize, stackBb, ante: { ...s.ante }, openBb: s.open.openBb };
}

/** Position (action order) of the settings' hero seat at a table of n with the settings' button, else the BTN. */
export function settingsHeroPosition(s: TournamentSettings, n: number): number {
  const b = Number.isInteger(s.buttonSeat) && s.buttonSeat >= 1 && s.buttonSeat <= n ? s.buttonSeat - 1 : 0;
  const p = seatOrder(n, b).indexOf(s.heroSeat - 1);
  return p >= 0 ? p : Math.max(0, n - 3);
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

/** Default opener facing an open: the position just before the hero; the BB faces the BTN (n ≥ 3). */
export const defaultOpener = (n: number, hero: number): number => (hero === n - 1 && n >= 3 ? n - 3 : hero - 1);

/**
 * The node for a table of n: RFI hero ∈ UTG..SB (opener = hero); facing nodes hero ∈ first responder..BB and the
 * opener before the hero. `heroDefault` (position) is used when heroFromBb is null.
 */
export function preflopNode(n: number, c: Pick<PreflopChoice, 'kind' | 'heroFromBb' | 'openerFromBb'>, heroDefault: number): PreflopNode {
  const raw = c.heroFromBb === null ? heroDefault : n - 1 - c.heroFromBb;
  if (c.kind === 'rfi') {
    const hero = clamp(Math.round(raw), 0, n - 2);
    return { kind: 'rfi', hero, opener: hero };
  }
  const hero = clamp(Math.round(raw), 1, n - 1);
  const opener = c.openerFromBb === null ? defaultOpener(n, hero) : clamp(Math.round(n - 1 - c.openerFromBb), 0, hero - 1);
  return { kind: c.kind, hero, opener };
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
  /** Facing nodes: the opener raises (vsRaise) / jams (vsJam) less than PF_RARE of hands. */
  rare: boolean;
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
 * P(the responders strictly between the opener and the hero all fold | the opener holds h), per class, from their
 * strategies at the node kind (card removal opener ↔ each responder, as the solver).
 */
function foldThrough(m: TieEquityMatrix, res: PreflopOpenerResult, node: PreflopNode): Float64Array {
  const out = new Float64Array(N).fill(1);
  for (let d = node.opener + 1; d < node.hero; d++) {
    const s = (node.kind === 'vsRaise' ? res.vsRaise : res.vsJam)[d];
    if (!s) continue;
    for (let h = 0; h < N; h++) out[h] *= callProb(m, h, s.freq[0]);
  }
  return out;
}

/** The opener's range reaching the hero at a facing node: his raise / jam frequency × P(everyone between folds). */
export function openerRange(m: TieEquityMatrix | null, res: PreflopOpenerResult, node: PreflopNode): number[] {
  const a = res.open.actions.indexOf(node.kind === 'vsJam' ? 'allin' : 'raise');
  const f = a >= 0 ? res.open.freq[a] : new Float64Array(N);
  const through = m && node.hero > node.opener + 1 ? foldThrough(m, res, node) : null;
  return Array.from(f, (x, h) => x * (through ? through[h] : 1));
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
  const of = (kind: 'vsRaise' | 'vsJam') => Array.from({ length: res.n }, (_, j) => {
    const node: PreflopNode = { kind, hero: j, opener: res.k };
    return j > res.k && nodeSolution(res, node) ? equityVs(m, openerRange(m, res, node)) : null;
  });
  return { vsRaise: of('vsRaise'), vsJam: of('vsJam') };
}

/**
 * The node report of a solved sub-game. Equities vs the opener's range: from `m` when given, else from `eqs`
 * (preflopEquities sent by the worker); none without either.
 */
export function preflopReport(m: TieEquityMatrix | null, res: PreflopOpenerResult, node: PreflopNode, eqs?: PreflopEquities): PreflopReport {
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
    equityVsOpener = m ? equityVs(m, openerRange(m, res, node)) : (eqs?.[node.kind][node.hero] ?? null);
  }
  return {
    node, labels: res.labels, stackBb: res.stackBb, actions: sol.actions, sizes: sol.sizes, freq, evVsFold, best, summary, mixed,
    equityVsOpener, rare: node.kind !== 'rfi' && openerFreq < PF_RARE, openerFreq,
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

/** "BTN open (RFI) — 25bb — chipEV" / "BB vs BTN open 2bb — 25bb — chipEV" / "BB vs BTN all-in — 25bb — chipEV". */
export function nodeTitle(r: Pick<PreflopReport, 'node' | 'labels' | 'stackBb' | 'openSize'>): string {
  const { node, labels } = r;
  const tail = `— ${fmtBb(r.stackBb)}bb — chipEV`;
  if (node.kind === 'rfi') return `${labels[node.hero]} open (RFI) ${tail}`;
  const what = node.kind === 'vsRaise' ? `open ${fmtBb(r.openSize)}bb` : 'all-in';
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
 * An EV difference rounded as shown (2 decimals; −0.004 → 0, no −0): the sign and the colour follow the displayed value,
 * as study.ts `signed` (QA P3-1a T-4: "−0.00bb" in red read as a loss).
 */
export const shownEv = (x: number): number => +x.toFixed(2) || 0;

/** EV difference in bb with an explicit sign ("+0.52bb", "−1.20bb", "+0.00bb" for anything that rounds to 0). */
export const fmtEvBb = (x: number): string => {
  if (!Number.isFinite(x)) return '—';
  const r = shownEv(x);
  return `${r < 0 ? '−' : '+'}${Math.abs(r).toFixed(2)}bb`;
};
