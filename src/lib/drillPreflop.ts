// Preflop drill 15–60bb (B-45, docs/TRAINER.md §6): one decision at any node of the tournament preflop solver (RFI,
// facing an open raise / shove, facing a 3-bet / 3-bet shove / 4-bet / 4-bet shove / 5-bet shove), with every action
// the solver has there (Fold / Call / Raise / 3-bet / 4-bet / All-in), scored by EV loss against the solved node.
//
// Flow: drawNode (config + PRNG → a node; its opener names the sub-game) → the worker returns the opener sub-game (shipped
// grid or on-demand solve, chipEV; ICM on demand) → usableReport picks the first candidate node of that sub-game with a
// real decision → dealPreflop (hero cards; only hands the hero brings to the node, weighted toward close decisions) →
// the user answers → scorePreflop (EV loss, grade on the push/fold drill's scale).
//
// EVs are the solver's (chipEV bb; ICM: bb-equivalents, PREFLOP.md §9.5). The model is simplified (uniform stacks, one
// responder, only the BB flats, SB never limps, postflop by realization factors): the UI says so, never "exact GTO".
// Pure module (no UI imports).
import { positionLabels } from './chips';
import { DrillGrade, DrillStatRow, gradeOf, HARD_BB, pick, shuffle } from './drill';
import { HAND_CLASSES } from './hands';
import { PfAction, PreflopOpenerResult, PREFLOP_REACH_EPS } from './preflop';
import { PF_GRID } from './preflopGrid';
import {
  actionLabel, isOpenerHero, PreflopEquities, nodeSolution, PF_LATER_NODE_LABELS, PF_NODE_LABELS, PreflopNode, PreflopNodeKind, preflopReport, PreflopReport, PF_PURE,
  responderOf,
} from './preflopStudy';
import { Dealt } from './trainer';
import { fmtBb } from './format';

const N = 169;
const COMBOS = HAND_CLASSES.map((h) => h.combos.length);

/** Every node kind, in the order of the config checkboxes, with its label (Preflop Study's wording). */
export const PFD_KINDS: readonly (readonly [PreflopNodeKind, string])[] = [...PF_NODE_LABELS, ...PF_LATER_NODE_LABELS];
/** Stacks the drill deals: the shipped grid's (instant on the grid settings; solved on demand off it). */
export const PFD_STACKS: readonly number[] = PF_GRID.stacks;

export type PfdModel = 'chipEV' | 'icm';

export interface PfdConfig {
  kinds: PreflopNodeKind[];
  stacks: number[];
  model: PfdModel;
  /** Share of deals drawn from the close decisions (hardClassesPf); the rest follow the hands' natural frequency. */
  hardShare: number;
}

export const defaultPfdConfig = (): PfdConfig => ({ kinds: PFD_KINDS.map(([k]) => k), stacks: PFD_STACKS.slice(), model: 'chipEV', hardShare: 0.6 });

/** Vietnamese validation messages; empty = valid. */
export function pfdConfigErrors(c: PfdConfig): string[] {
  const err: string[] = [];
  if (!c.kinds.length || !c.kinds.every((k) => PFD_KINDS.some(([x]) => x === k))) err.push('Chọn ít nhất một loại tình huống');
  if (!c.stacks.length || !c.stacks.every((s) => PFD_STACKS.includes(s))) err.push('Chọn ít nhất một mức stack');
  if (c.model !== 'chipEV' && c.model !== 'icm') err.push('Mô hình EV không hợp lệ');
  if (!(c.hardShare >= 0 && c.hardShare <= 1)) err.push('Tỉ lệ tay khó phải từ 0 đến 100%');
  return err;
}

/** Validated config from storage (unknown values dropped; null when nothing usable is left). */
export function parsePfdConfig(x: unknown): PfdConfig | null {
  if (!x || typeof x !== 'object') return null;
  const o = x as Record<string, unknown>;
  const d = defaultPfdConfig();
  const kinds = Array.isArray(o.kinds) ? d.kinds.filter((k) => (o.kinds as unknown[]).includes(k)) : d.kinds;
  const stacks = Array.isArray(o.stacks) ? d.stacks.filter((s) => (o.stacks as unknown[]).includes(s)) : d.stacks;
  const c: PfdConfig = {
    kinds, stacks, model: o.model === 'icm' ? 'icm' : 'chipEV',
    hardShare: typeof o.hardShare === 'number' && o.hardShare >= 0 && o.hardShare <= 1 ? o.hardShare : d.hardShare,
  };
  return pfdConfigErrors(c).length ? null : c;
}

/**
 * Every node of a kind at a table of n (action order): RFI hero UTG..SB; facing an open, every (opener, responder) pair;
 * after a raise, the same pairs with the hero being the opener (vs 3-bet / 3-bet shove / 5-bet shove) or the responder
 * (vs 4-bet / 4-bet shove).
 */
export function nodesOfKind(n: number, kind: PreflopNodeKind): PreflopNode[] {
  if (kind === 'rfi') return Array.from({ length: n - 1 }, (_, k) => ({ kind, hero: k, opener: k }));
  const out: PreflopNode[] = [];
  for (let k = 0; k < n - 1; k++) {
    for (let j = k + 1; j < n; j++) out.push(isOpenerHero(kind) ? { kind, hero: k, opener: k, responder: j } : { kind, hero: j, opener: k });
  }
  return out;
}

/** A first node: kind uniform among the enabled ones, then a node of that kind uniform; its opener names the sub-game. */
export function drawNode(n: number, c: Pick<PfdConfig, 'kinds'>, rand: () => number): PreflopNode {
  return pick(nodesOfKind(n, pick(c.kinds, rand)), rand);
}

/** A stack uniform among the enabled ones. */
export const drawStack = (c: Pick<PfdConfig, 'stacks'>, rand: () => number): number => pick(c.stacks, rand);

/** The draw's node first, then the other enabled nodes of the same opener sub-game in random order (no new solve). */
export function candidateNodes(n: number, c: Pick<PfdConfig, 'kinds'>, first: PreflopNode, rand: () => number): PreflopNode[] {
  const rest = c.kinds.flatMap((k) => nodesOfKind(n, k)).filter((x) => x.opener === first.opener && !sameNode(x, first));
  return [first, ...shuffle(rest, rand)];
}

export const sameNode = (a: PreflopNode, b: PreflopNode): boolean =>
  a.kind === b.kind && a.hero === b.hero && a.opener === b.opener && responderOf(a) === responderOf(b);

/** |EV(best) − EV(second best)| up to this (bb) = a close decision (the push/fold drill's HARD_BB). */
export const PFD_HARD_BB = HARD_BB;

/** The hero brings class h to the node (own reach ≥ PREFLOP_REACH_EPS; first decisions: every class). */
export const reached = (r: Pick<PreflopReport, 'reach'>, h: number): boolean => r.reach === null || r.reach[h] >= PREFLOP_REACH_EPS;

/** EV(best) − EV(second best) of class h (linear top-2 scan; Infinity with one action). */
const gapToSecond = (r: Pick<PreflopReport, 'evVsFold'>, h: number): number => {
  let a = -Infinity, b = -Infinity;
  for (const e of r.evVsFold) {
    const v = e[h];
    if (v > a) { b = a; a = v; } else if (v > b) b = v;
  }
  return a - b;
};

/** Reached classes with a close decision: mixed (no action ≥ PF_PURE) or two actions within PFD_HARD_BB. */
export function hardClassesPf(r: Pick<PreflopReport, 'reach' | 'freq' | 'evVsFold'>): number[] {
  const out: number[] = [];
  for (let h = 0; h < N; h++) {
    if (!reached(r, h)) continue;
    if (r.freq.every((f) => f[h] < PF_PURE) || gapToSecond(r, h) < PFD_HARD_BB) out.push(h);
  }
  return out;
}

/** The hands' natural weight at the node: combos × own reach (0 for a class the hero never brings here). */
const naturalWeight = (r: Pick<PreflopReport, 'reach'>, h: number): number => (reached(r, h) ? COMBOS[h] * (r.reach ? r.reach[h] : 1) : 0);

/**
 * The node report and its close-decision classes when the node is worth drilling: the sub-game has it with a choice,
 * the villain's range is not rare, and some class the hero brings has a close decision. Else null (next candidate).
 */
export function usableReport(res: PreflopOpenerResult, node: PreflopNode, eqs?: PreflopEquities): { r: PreflopReport; hard: number[] } | null {
  const sol = nodeSolution(res, node);
  if (!sol || sol.actions.length < 2) return null;
  const r = preflopReport(res, node, eqs);
  if (r.rare) return null;
  const hard = hardClassesPf(r);
  return hard.length ? { r, hard } : null;
}

/** Draws a class by weight (weights ≥ 0, not all 0). */
function drawClass(classes: readonly number[], weight: (h: number) => number, rand: () => number): number {
  let total = 0;
  for (const h of classes) total += weight(h);
  let x = rand() * total;
  for (const h of classes) {
    x -= weight(h);
    if (x < 0) return h;
  }
  return classes[classes.length - 1];
}

const ALL = Array.from({ length: N }, (_, h) => h);

/**
 * Hero cards: with probability `share` a close-decision class (by its natural weight), else a class by its natural
 * weight (the hands the hero really holds at the node); then one of its combos in random order.
 */
export function dealPreflop(
  r: Pick<PreflopReport, 'reach' | 'freq' | 'evVsFold'>, share: number, rand: () => number = Math.random, hard: readonly number[] = hardClassesPf(r),
): Dealt {
  const useHard = hard.length > 0 && rand() < share;
  const cls = drawClass(useHard ? hard : ALL, (h) => naturalWeight(r, h), rand);
  const combos = HAND_CLASSES[cls].combos;
  const [a, b] = combos[(rand() * combos.length) | 0];
  return { cards: rand() < 0.5 ? [a, b] : [b, a], cls, hard: useHard };
}

export interface PfdScore {
  /** Index (in the report's actions) of the chosen and of the best action. */
  chosen: number;
  best: number;
  /** Per action: EV minus EV(fold) for the dealt class (bb), and the solver's frequency. */
  ev: number[];
  freq: number[];
  lossBb: number;
  /** |EV(best) − EV(worst)|: what the worst answer would lose. */
  stakeBb: number;
  grade: DrillGrade;
}

/** Scores action `chosen` for class `cls` (grades as the push/fold drill: EV loss, a mixed action ≥ 25% is Correct up to 0.3bb). */
export function scorePreflop(r: Pick<PreflopReport, 'evVsFold' | 'freq' | 'best'>, cls: number, chosen: number): PfdScore {
  const ev = r.evVsFold.map((e) => e[cls]);
  const freq = r.freq.map((f) => f[cls]);
  if (!(chosen >= 0 && chosen < ev.length) || !ev.every(Number.isFinite)) throw new Error('Tình huống không có EV cho tay này');
  const best = r.best[cls];
  const lossBb = Math.max(0, ev[best] - ev[chosen]);
  const stakeBb = Math.max(0, ev[best] - Math.min(...ev));
  return { chosen, best, ev, freq, lossBb, stakeBb, grade: gradeOf(lossBb, freq[chosen]) };
}

// ---------------------------------------------------------------------------------------------
// The story of the hand (sizes, seat states, prompt)
// ---------------------------------------------------------------------------------------------

export interface PfdSizes { open: number; threeBet: number; fourBet: number; openerAllIn: number; responderAllIn: number }

const sizeOf = (s: { actions: PfAction[]; sizes: number[] } | null | undefined, a: PfAction): number => {
  const i = s ? s.actions.indexOf(a) : -1;
  return i >= 0 ? s!.sizes[i] : NaN;
};

/** The bet sizes on the way to the node (bb to; NaN where the sub-game has none). */
export function pfdSizes(res: PreflopOpenerResult, node: PreflopNode): PfdSizes {
  const j = responderOf(node);
  return {
    open: sizeOf(res.open, 'raise'), threeBet: sizeOf(res.vsRaise[j], 'raise'), fourBet: sizeOf(res.vs3bet[j], 'raise'),
    openerAllIn: sizeOf(res.open, 'allin'), responderAllIn: sizeOf(res.vsRaise[j], 'allin'),
  };
}

const bb = (x: number) => `${fmtBb(x)}bb`;

/** A seat's state before the hero acts: its style and its text ('bạn', 'open 2bb', '3-bet 6bb', 'shove', 'fold', 'chờ'). */
export type SeatCls = 'hero' | 'fold' | 'wait' | 'shove' | 'raise';
export interface SeatState { cls: SeatCls; text: string }
const seatState = (text: string): SeatState => ({
  text, cls: text === 'bạn' ? 'hero' : text === 'fold' ? 'fold' : text === 'chờ' ? 'wait' : text === 'shove' ? 'shove' : 'raise',
});

/** What each seat did before the hero acts (action order). */
export function seatStates(n: number, node: PreflopNode, z: PfdSizes): SeatState[] {
  return seatTexts(n, node, z).map(seatState);
}

function seatTexts(n: number, node: PreflopNode, z: PfdSizes): string[] {
  const k = node.opener, j = responderOf(node), kind = node.kind;
  const opened = kind === 'vsJam' ? 'shove' : `open ${bb(z.open)}`;
  return Array.from({ length: n }, (_, p) => {
    if (p === node.hero) return 'bạn';
    if (kind === 'rfi') return p < k ? 'fold' : 'chờ';
    if (p === k) {
      if (kind === 'vs4bet') return `4-bet ${bb(z.fourBet)}`;
      if (kind === 'vs4betJam') return 'shove';
      return opened;
    }
    if (p === j) {
      if (kind === 'vs3bet') return `3-bet ${bb(z.threeBet)}`;
      return 'shove'; // vs3betJam, vs5bet
    }
    if (p < k) return 'fold';
    // Between the opener and the responder: folded; after the responder: folded once he raised (one-responder model),
    // still to act when the hero is the responder facing the open.
    if (p < j) return 'fold';
    return kind === 'vsRaise' || kind === 'vsJam' ? 'chờ' : 'fold';
  });
}

/** The prompt: what happened so far and the question (Vietnamese; positions by label). */
export function pfdPrompt(n: number, node: PreflopNode, z: PfdSizes, stackBb: number): string {
  const L = positionLabels(n);
  const k = node.opener, j = responderOf(node);
  const before = (who: number) => (who === 0 ? '' : 'mọi người trước fold, ');
  const between = j > k + 1 ? ', những người giữa fold' : '';
  switch (node.kind) {
    case 'rfi': return `${node.hero === 0 ? 'Bạn hành động đầu tiên' : 'Mọi người fold tới bạn'} ở ${L[k]} (${bb(stackBb)}). Bạn làm gì?`;
    case 'vsRaise': return `${capital(before(k))}${L[k]} open ${bb(z.open)}${between}. Bạn ở ${L[j]} (${bb(stackBb)}): bạn làm gì?`;
    case 'vsJam': return `${capital(before(k))}${L[k]} shove ${bb(z.openerAllIn)}${between}. Bạn ở ${L[j]} (${bb(stackBb)}): call hay fold?`;
    case 'vs3bet': return `Bạn open ${bb(z.open)} ở ${L[k]}, ${L[j]} 3-bet lên ${bb(z.threeBet)}, những người khác fold. Bạn làm gì?`;
    case 'vs3betJam': return `Bạn open ${bb(z.open)} ở ${L[k]}, ${L[j]} shove ${bb(z.responderAllIn)}, những người khác fold. Call hay fold?`;
    case 'vs5bet': return `Bạn open ${bb(z.open)} ở ${L[k]}, ${L[j]} 3-bet ${bb(z.threeBet)}, bạn 4-bet ${bb(z.fourBet)}, ${L[j]} shove. Call hay fold?`;
    case 'vs4bet': return `${L[k]} open ${bb(z.open)}, bạn 3-bet lên ${bb(z.threeBet)} ở ${L[j]}, ${L[k]} 4-bet lên ${bb(z.fourBet)}. Bạn làm gì?`;
    case 'vs4betJam': return `${L[k]} open ${bb(z.open)}, bạn 3-bet lên ${bb(z.threeBet)} ở ${L[j]}, ${L[k]} shove ${bb(z.openerAllIn)}. Call hay fold?`;
  }
}

const capital = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** Button labels of the node's actions: "Fold", "Call", "Raise 2bb", "3-bet 6bb", "4-bet 15bb", "All-in 40bb". */
export const actionLabels = (r: Pick<PreflopReport, 'node' | 'actions' | 'sizes'>): string[] =>
  r.actions.map((a, i) => actionLabel(r.node.kind, a, r.sizes[i]));

/** Keyboard key of an action: F fold, C call, R raise / 3-bet / 4-bet, A all-in. */
export const ACTION_KEYS: Record<PfAction, string> = { fold: 'F', call: 'C', raise: 'R', allin: 'A' };

/**
 * Model notes of a node (honest labels): a non-BB responder cannot flat the open; the SB never limps; after a raise by
 * a non-BB 3-bettor his range is wider than real (no flats; PREFLOP.md §9.3).
 */
export function pfdNotes(n: number, node: PreflopNode, actions: readonly PfAction[]): string[] {
  const out: string[] = [];
  const L = positionLabels(n);
  if ((node.kind === 'vsRaise') && !actions.includes('call')) out.push(`Mô hình: chỉ BB được call open; ${L[node.hero]} chỉ fold, 3-bet hoặc all-in.`);
  if (node.kind === 'rfi' && n >= 3 && node.hero === n - 2) out.push('SB chỉ raise hoặc fold trong mô hình này (chưa có limp).');
  const j = responderOf(node);
  if (node.kind !== 'rfi' && node.kind !== 'vsRaise' && node.kind !== 'vsJam' && j !== n - 1) {
    out.push(`Mô hình không cho ${L[j]} flat call open, nên range 3-bet của ${L[j]} rộng hơn thực tế.`);
  }
  return out;
}

/** One answered hand of the session (the fields drillStats reads, plus what the session list shows). */
export interface PfdRecord extends DrillStatRow {
  kind: PreflopNodeKind;
  title: string;
  hand: string;
  action: string;
  best: string;
  grade: DrillGrade;
  spot: { hard: boolean };
}
