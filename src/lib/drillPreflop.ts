// Preflop drill 15–60bb (B-45, docs/TRAINER.md §6): one decision at any node of the tournament preflop solver (RFI,
// facing an open raise / shove, facing a 3-bet / 3-bet shove / 4-bet / 4-bet shove / 5-bet shove, the nodes after an SB limp when the settings let him limp), with every action
// the solver has there (Fold / Call / Raise / 3-bet / 4-bet / All-in), scored by EV loss against the solved node.
//
// Flow: drawNode (config + PRNG → a node; its opener names the sub-game) → the worker returns the opener sub-game (shipped
// grid or on-demand solve, chipEV; ICM on demand) → usableReport picks the first candidate node of that sub-game with a
// real decision → dealPreflop (hero cards; only hands the hero brings to the node, weighted toward close decisions) →
// the user answers → scorePreflop (EV loss, grade on the push/fold drill's scale).
//
// EVs are the solver's (chipEV bb; ICM: bb-equivalents, PREFLOP.md §9.5). The model is simplified (uniform stacks, one
// responder, only the BB flats, postflop by realization factors): the UI says so, never "exact GTO".
// Pure module (no UI imports).
import { positionLabels, posts } from './chips';
import { DrillGrade, gradeOf, GRADE_LIMITS, MIXED_FREQ, pick, shuffle } from './drill';
import { HAND_CLASSES } from './hands';
import { EV_TIE_BB } from './study';
import { hasLimp, PfAction, PreflopGame, PreflopOpenerResult, PREFLOP_REACH_EPS, preflopSizes } from './preflop';
import { onPreflopGridFamily, PF_GRID } from './preflopGrid';
import {
  actionLabel, icmOffText, nodeTitle, isAfterRaise, isLimpKind, isOpenerHero, limpNode, PF_LIMP_NODE_LABELS, PreflopEquities, nodeSolution, PF_LATER_NODE_LABELS, PF_NODE_LABELS, PreflopNode, PreflopNodeKind, preflopReport, PreflopReport, PF_PURE,
  responderOf,
} from './preflopStudy';
import { Price, priceOf } from './pots';
import { Dealt } from './trainer';
import { fmtBb } from './format';
import { anteLabel, tableLabel } from './tournament';

const N = 169;
const COMBOS = HAND_CLASSES.map((h) => h.combos.length);

/** Every node kind, in the order of the config checkboxes, with its label (Preflop Study's wording). */
export const PFD_KINDS: readonly (readonly [PreflopNodeKind, string])[] = [...PF_NODE_LABELS, ...PF_LATER_NODE_LABELS, ...PF_LIMP_NODE_LABELS];
/** Stacks the drill deals: the shipped grid's (instant on the grid settings; solved on demand off it). */
export const PFD_STACKS: readonly number[] = PF_GRID.stacks;

export type PfdModel = 'chipEV' | 'icm';

export interface PfdConfig {
  kinds: PreflopNodeKind[];
  stacks: number[];
  model: PfdModel;
  /** Share of deals drawn from the close decisions (hardClassesPf); the rest follow the hands' natural frequency. */
  hardShare: number;
  /**
   * Set by a level (drillPreflopLevel.ts), never stored. `basic` (Cấp 1): without the nodes whose answers come from the
   * model's limits (blind-vs-blind pots). `natural`: kinds drawn by KIND_WEIGHT.
   */
  basic?: true;
  natural?: true;
}

export const defaultPfdConfig = (): PfdConfig => ({ kinds: PFD_KINDS.map(([k]) => k), stacks: PFD_STACKS.slice(), model: 'chipEV', hardShare: 0.6 });

/** The hard-share choices of the config select (QA B-45 T-2 / R-4: a stored value is snapped to one of them). */
export const PFD_HARD_SHARES: readonly number[] = [0, 0.6, 1];
const snapShare = (x: number): number => PFD_HARD_SHARES.reduce((a, b) => (Math.abs(b - x) < Math.abs(a - x) ? b : a));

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
    hardShare: typeof o.hardShare === 'number' && o.hardShare >= 0 && o.hardShare <= 1 ? snapShare(o.hardShare) : d.hardShare,
  };
  return pfdConfigErrors(c).length ? null : c;
}

/**
 * Every node of a kind at a table of n (action order): RFI hero UTG..SB; facing an open, every (opener, responder) pair;
 * after a raise, the same pairs with the hero being the opener (vs 3-bet / 3-bet shove / 5-bet shove) or the responder
 * (vs 4-bet / 4-bet shove). A limp kind has one node: SB vs BB.
 */
export function nodesOfKind(n: number, kind: PreflopNodeKind): PreflopNode[] {
  if (kind === 'rfi') return Array.from({ length: n - 1 }, (_, k) => ({ kind, hero: k, opener: k }));
  if (isLimpKind(kind)) return [limpNode(n, kind)];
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

/**
 * The node exists in the solver's tree of `game` (PREFLOP.md §9.1): vs 3-bet and vs 4-bet shove need the responder's
 * 3-bet to size, vs 4-bet and vs 5-bet shove the opener's 4-bet to size (deep stacks only); the limp kinds the SB's limp (settings). The other kinds always
 * exist; whether a node is worth drilling is known only from its solution (usableReport).
 */
export function nodeInTree(game: PreflopGame, node: PreflopNode, sizes = preflopSizes(game, node.opener)): boolean {
  const j = responderOf(node);
  if (isLimpKind(node.kind)) return hasLimp(game, node.opener) && (node.kind === 'vsLimp' || node.kind === 'vsLimpJam' || sizes.iso !== null);
  if (node.kind === 'vs3bet' || node.kind === 'vs4betJam') return sizes.threeBet[j] !== null;
  if (node.kind === 'vs4bet' || node.kind === 'vs5bet') return sizes.fourBet[j] !== null;
  return true;
}

/** A drawable (stack, node) pair; `key` names it in the set of pairs found not worth drilling. */
export interface PfdUnit { stackBb: number; node: PreflopNode; key: string }

/**
 * A node a beginner can take at face value: facing an open only the BB (no other seat can flat in the model), and no pot
 * opened by the SB (limp, raise and shove are close for most of his hands; heads-up every pot is one, so they stay; QA
 * B-45b P-2). The nodes after a limp are only dealt when asked for.
 */
const basicNode = (n: number, node: PreflopNode): boolean => n === 2 || node.opener !== n - 2 || isLimpKind(node.kind);

/**
 * The node offers what a player has at a real table (realism review P-4). Against an open the model lets only the BB flat,
 * so any other seat would be taught to 3-bet 77 or AQs that he can just call, and the ranges after such a 3-bet are off
 * too: only the BB answers an open. Facing an all-in every seat has his two real options.
 */
export const realOptions = (n: number, node: PreflopNode): boolean => node.kind === 'rfi' || node.kind === 'vsJam' || responderOf(node) === n - 1;

/** Every (enabled stack, enabled node) pair in the tree of the settings' game at that stack (QA B-45 R-1 / P-3). */
/**
 * Deepest stack (bb) at which an all-in of each kind is dealt. Deeper, the model jams hands nobody jams for 40–50bb, and the
 * drill would teach to call them off light (realism review 2, D-4: KQo "best: call" for 46bb more).
 */
export const JAM_DEALT_MAX: Partial<Record<PreflopNodeKind, number>> = { vsJam: 25, vs3betJam: 30, vs4betJam: 30, vsLimpJam: 25, vsLimpRaise: 25 };

export function pfdUnits(n: number, c: Pick<PfdConfig, 'kinds' | 'stacks' | 'basic'>, gameAt: (stackBb: number) => PreflopGame): PfdUnit[] {
  const out: PfdUnit[] = [];
  for (const stackBb of c.stacks) {
    const game = gameAt(stackBb);
    const sizes = Array.from({ length: n - 1 }, (_, k) => preflopSizes(game, k));
    for (const kind of c.kinds) {
      if (stackBb > (JAM_DEALT_MAX[kind] ?? Infinity)) continue;
      for (const node of nodesOfKind(n, kind)) {
        if (!realOptions(n, node) || (c.basic && !basicNode(n, node))) continue;
        if (nodeInTree(game, node, sizes[node.opener])) out.push({ stackBb, node, key: `${stackBb}:${kind}:${node.opener}:${responderOf(node)}` });
      }
    }
  }
  return out;
}

/**
 * Enabled kinds with no node in the tree at any enabled stack (a 4-bet to size exists only deep), with the smallest grid
 * stack where the kind exists at these settings (null: none). The UI warns, and blocks Start when every kind is missing.
 * The limp kinds are only reported when nothing else is enabled: with an SB who never limps they are simply not there.
 */
export function pfdMissingKinds(n: number, c: Pick<PfdConfig, 'kinds' | 'stacks'>, gameAt: (stackBb: number) => PreflopGame): { label: string; from: number | null }[] {
  const have = new Set(pfdUnits(n, c, gameAt).map((u) => u.node.kind));
  const quiet = have.size > 0 && !gameAt(c.stacks[0]).sbLimp;
  return c.kinds.filter((k) => !have.has(k) && !(quiet && isLimpKind(k))).map((k) => ({
    label: PFD_KINDS.find(([x]) => x === k)![1],
    from: PFD_STACKS.find((s) => pfdUnits(n, { kinds: [k], stacks: [s] }, gameAt).length > 0) ?? null,
  }));
}

/** The warning of a missing kind: "Gặp 4-bet: không có ở các mức stack đã chọn (có từ 50bb)". */
export const missingKindText = (m: { label: string; from: number | null }): string =>
  `${m.label}: không có ở các mức stack đã chọn với thiết lập này${m.from !== null ? ` (có từ ${m.from}bb)` : ''}.`;

/** How often a level deals each kind, relative to the others (QA B-45b P-4: a rough order of how often they come up). */
const KIND_WEIGHT: Record<PreflopNodeKind, number> = { rfi: 4, vsRaise: 4, vsJam: 1, vs3bet: 2, vs3betJam: 2, vs4bet: 1, vs4betJam: 1, vs5bet: 1, vsLimp: 2, vsIso: 1, vsLimpJam: 1, vsLimpRaise: 1 };

/**
 * A draw among the pairs not known to be dead: the kind uniform (`natural`: by KIND_WEIGHT) among the kinds that still
 * have one, then a pair of that kind uniform. null when every pair is dead (the config cannot deal: PFD_NO_SPOT, no retry).
 */
export function drawUnit(units: readonly PfdUnit[], dead: ReadonlySet<string>, rand: () => number, natural = false): PfdUnit | null {
  const alive = units.filter((u) => !dead.has(u.key));
  if (!alive.length) return null;
  const kinds = [...new Set(alive.map((u) => u.node.kind))];
  const kind = pick(natural ? kinds.flatMap((k) => Array<PreflopNodeKind>(KIND_WEIGHT[k]).fill(k)) : kinds, rand);
  return pick(alive.filter((u) => u.node.kind === kind), rand);
}

/**
 * The drawn pair, then the other live pairs of its sub-game (same stack and opener: no new request) of the same kind,
 * then — with `others` (after a few misses, to bound the requests) — of the other kinds.
 */
export function subgameCandidates(units: readonly PfdUnit[], dead: ReadonlySet<string>, u: PfdUnit, others: boolean, rand: () => number): PfdUnit[] {
  const same = units.filter((x) => x !== u && !dead.has(x.key) && x.stackBb === u.stackBb && x.node.opener === u.node.opener);
  return [u, ...shuffle(same.filter((x) => x.node.kind === u.node.kind), rand), ...(others ? shuffle(same.filter((x) => x.node.kind !== u.node.kind), rand) : [])];
}

/**
 * Why ICM is off in the drill (null: on). Drill stacks are always grid stacks, so off the settings' reason (no payouts…)
 * the cause is the settings being off the precomputed grid family: names the table / open size / ante that are not
 * precomputed (QA B-45 T-1; Study's icmOffText names the stack instead, which is never the cause here).
 */
export function pfdIcmOffText(reason: string | null, g: PreflopGame): string | null {
  if (reason !== null || onPreflopGridFamily(g)) return icmOffText(reason, true);
  const why: string[] = [];
  if (!PF_GRID.tables.includes(g.n)) why.push(`bàn ${tableLabel(g.n)}`);
  if (!PF_GRID.opens.includes(g.openBb)) why.push(`open ${fmtBb(g.openBb)}bb (tính sẵn: ${PF_GRID.opens.join(', ')}bb)`);
  if (!PF_GRID.antes.some((a) => a.type === g.ante.type && a.amount === g.ante.amount)) {
    why.push(`${anteLabel(g.ante)} (tính sẵn: ${PF_GRID.antes.map((a) => anteLabel(a)).join(', ')})`);
  }
  return icmOffText(`ICM chỉ có với thiết lập giải tính sẵn — ${why.length ? `${why.join(', ')} chưa được tính sẵn` : 'thiết lập này chưa được tính sẵn'}. Đổi trong Thiết lập giải để dùng ICM.`, true);
}

/** A config problem (no "Thử lại": the same config fails the same way). */
export class PfdConfigError extends Error {}

export const PFD_NO_SPOT = 'Không còn tình huống nào có quyết định thật với cấu hình này ở thiết lập giải hiện tại — chọn thêm loại tình huống hoặc mức stack.';

/**
 * |EV(best) − EV(second best)| below this (bb) = a close decision (QA B-45 P-2). Lower than the push/fold drill's
 * HARD_BB (0.5bb, built for jam / fold): a min-raise risks ~2bb, so 0.5bb would count almost every RFI fold as close.
 */
export const PFD_HARD_BB = 0.15;

/** The hero brings class h to the node (own reach ≥ PREFLOP_REACH_EPS; first decisions: every class). */
export const reached = (r: Pick<PreflopReport, 'reach'>, h: number): boolean => r.reach === null || r.reach[h] >= PREFLOP_REACH_EPS;

/** The solver's own mix may lose at most this (bb) on average against its best action (D-11: 66 vs a 3-bet lost 0.14bb). */
const UNSTABLE_BB = 0.1;

/**
 * Class h has stable EVs for grading (QA B-45 P-1): no action the solver plays ≥ MIXED_FREQ loses GRADE_LIMITS.inaccuracy
 * or more against the best. On thin nodes / low-reach classes the CFR average is not at equilibrium per class (the
 * solver's own main action can "lose" several bb), so such classes are not dealt.
 */
export function stableClass(r: Pick<PreflopReport, 'freq' | 'evVsFold'>, h: number): boolean {
  let top = -Infinity;
  for (const e of r.evVsFold) top = Math.max(top, e[h]);
  return r.freq.every((f, i) => f[h] < MIXED_FREQ || top - r.evVsFold[i][h] < GRADE_LIMITS.inaccuracy)
    && r.freq.reduce((a, f, i) => a + f[h] * (top - r.evVsFold[i][h]), 0) < UNSTABLE_BB;
}

/** What `dealable` reads of a report; the optional part only matters in a limp spot (without it no hand is left out there). */
type DealReport = Pick<PreflopReport, 'reach' | 'freq' | 'evVsFold'> & Partial<Pick<PreflopReport, 'node' | 'actions' | 'stackBb' | 'best' | 'labels'>>;

/** From this stack the model's all-ins with SPECULATIVE hands in a limp spot are not drilled. */
export const PFD_LIMP_JAM_BB = 25;
/** Small pairs (22–66) and suited hands without an ace or a king: the realization model undervalues them after the flop. */
const SPECULATIVE = HAND_CLASSES.map((c) => (c.type === 'pair' ? c.hi <= 4 : c.type === 'suited' && c.hi <= 10)); // ranks 0 = 2 … 12 = A

/**
 * Hands of the SB's limp-or-raise decision and of the BB behind his limp whose answer would teach something the model
 * does not know (QA B-46 P-1 / P-2): a deep all-in with a speculative hand (an artefact of the realization model), and
 * behind the limp a tie (check and raise within EV_TIE_BB: 72o "raises" for +0.02bb).
 */
function limpArtefact(r: DealReport, h: number): boolean {
  if (!r.node || !r.actions || !r.best || r.stackBb === undefined) return false;
  const behind = r.node.kind === 'vsLimp';
  if (!behind && !(r.node.kind === 'rfi' && r.actions.includes('call'))) return false;
  return (r.stackBb >= PFD_LIMP_JAM_BB && SPECULATIVE[h] && r.actions[r.best[h]] === 'allin') || (behind && Math.abs(Math.max(...r.evVsFold.slice(1).map((e) => e[h])) - r.evVsFold[0][h]) < EV_TIE_BB); // [0]: the check
}

/** Bands (bb) inside which the model's fold is not certain enough to grade a hand real players do play. */
export const PFD_BLUR = { open: 0.35, deepOpen: 0.6, bbCall: 0.2, bbCallOffsuitLate: 0.1, huLimp: 0.25 } as const;
/** From this stack the model gives the BB's calls too little (deep stacks win more after the flop than it assumes). */
export const PFD_BB_CALL_FROM = 20;
/** From this stack weak offsuit opens (K8o, A2o) are the ones the model overrates against suited connectors. */
export const PFD_WEAK_OPEN_FROM = 25;
/** Offsuit, not connected and with a low kicker: K9o–K2o, Q8o–, J7o–, A8o– … (ranks 0 = 2 … 12 = A). */
const WEAK_OFFSUIT = HAND_CLASSES.map((c) => c.type === 'offsuit' && c.lo <= (c.hi === 11 ? 7 : 6) && c.hi - c.lo > 2);
/**
 * Suited hands players open that the model folds, by seat counted from the BB (2 = BTN; the SB as the BTN), each seat with
 * those of the earlier ones. A list, not a margin: the model's error is largest on 76s and smallest on J2s (critic P-1).
 */
const OPEN_SUITED: Set<string>[] = (() => {
  const add = [
    'Q4s Q3s Q2s J6s J5s J4s T6s 95s 85s 74s 64s 53s 43s', // BTN
    'Q7s Q6s Q5s J7s T7s 96s 75s 54s', // CO
    'Q8s J8s T8s 97s 86s 65s', 'Q8s J8s T8s 97s 86s 65s', // HJ, LJ
    'QTs Q9s JTs J9s T9s 98s 87s 76s', // earlier
  ];
  return add.map((_, i) => new Set(add.slice(i).join(' ').split(' ')));
})();
const seatFromBb = (r: DealReport, p: number): number => (r.labels ? r.labels.length : 8) - 1 - p;
/** Hands that go all-in over a raise at any depth here. */
const JAM_HANDS = new Set(['AA', 'KK', 'QQ', 'AKs', 'AKo', 'A5s', 'A4s', 'A3s', 'A2s']);
const BIG_PAIRS = new Set(['AA', 'KK', 'QQ']);
/** Raise or all-in with the same hand in a 3-bet or 4-bet pot: closer than this is the model's own error. */
const AGGRESSIVE_TIE_BB = 0.15;

/** Actions besides the best one that the model cannot call worse (they cost nothing), and whether the hand is still worth dealing. */
export interface Doubt { ok: PfAction[]; deal: boolean }
const NO_DOUBT: Doubt = { ok: [], deal: true };

/**
 * Where the model's error is larger than the difference it would grade (qa/reports/realism-1, realism-2/critic.md): it gives
 * suited connectors and called pots too little, weak offsuit hands too much, and lets everyone jam too wide.
 */
export function modelDoubt(r: DealReport, h: number): Doubt {
  if (!r.node || !r.actions || !r.best || r.stackBb === undefined) return NO_DOUBT;
  const { kind } = r.node, bb = r.stackBb, c = HAND_CLASSES[h], best = r.actions[r.best[h]];
  const loss = (a: PfAction) => { const i = r.actions!.indexOf(a); return i < 0 ? Infinity : r.evVsFold[r.best![h]][h] - r.evVsFold[i][h]; };
  const doubt = (ok: PfAction, deal = false): Doubt => ({ ok: [ok], deal });
  if (kind === 'rfi') {
    const seat = seatFromBb(r, r.node.hero);
    if (best === 'raise') {
      const weak = WEAK_OFFSUIT[h] || (c.label === 'A9o' && seat >= 5);
      return bb >= PFD_WEAK_OPEN_FROM && weak && loss('fold') < PFD_BLUR.open ? doubt('fold') : NO_DOUBT;
    }
    if (best !== 'fold') return NO_DOUBT;
    if (OPEN_SUITED[Math.min(4, Math.max(0, seat - 2))].has(c.label) && loss('raise') < (bb >= PFD_WEAK_OPEN_FROM ? PFD_BLUR.deepOpen : PFD_BLUR.open)) return doubt('raise');
    return loss('call') < PFD_BLUR.huLimp ? doubt('call') : NO_DOUBT;
  }
  if (kind === 'vsRaise') {
    const late = c.type === 'offsuit' && seatFromBb(r, r.node.opener) <= 3;
    if (best === 'fold') return bb >= PFD_BB_CALL_FROM && loss('call') < (late ? PFD_BLUR.bbCallOffsuitLate : PFD_BLUR.bbCall) ? doubt('call') : NO_DOUBT;
    // The BB jams 20–30bb with hands that also play well as a call.
    if (best === 'allin' && bb >= 20 && bb <= 30 && loss('call') < loss('fold') && loss('call') < GRADE_LIMITS.inaccuracy) return doubt('call', !SPECULATIVE[h]);
    return NO_DOUBT;
  }
  if (kind === 'vs3betJam') return bb >= 25 && best === 'call' && loss('fold') < 1 ? doubt('fold') : NO_DOUBT;
  if ((kind === 'vs3bet' || kind === 'vsIso') && best === 'allin' && bb >= 30 && !JAM_HANDS.has(c.label)) return { ok: ['call', 'fold'], deal: false };
  if (kind === 'vs3bet' || kind === 'vs4bet') {
    const ok: PfAction[] = [];
    if (kind === 'vs3bet' && bb >= 40 && BIG_PAIRS.has(c.label) && (best === 'raise' || best === 'allin')) ok.push('call');
    const other = best === 'raise' ? 'allin' : best === 'allin' ? 'raise' : null;
    if (other && loss(other) < AGGRESSIVE_TIE_BB) ok.push(other);
    return { ok, deal: true };
  }
  return NO_DOUBT;
}

/** The drill deals class h at the node: the hero brings it there, its EVs are stable and the answer is no artefact of the model. */
export const dealable = (r: DealReport, h: number): boolean => reached(r, h) && stableClass(r, h) && !limpArtefact(r, h) && modelDoubt(r, h).deal;

/** EV(best) − EV(second best) of class h (linear top-2 scan; Infinity with one action). */
const gapToSecond = (r: Pick<PreflopReport, 'evVsFold'>, h: number): number => {
  let a = -Infinity, b = -Infinity;
  for (const e of r.evVsFold) {
    const v = e[h];
    if (v > a) { b = a; a = v; } else if (v > b) b = v;
  }
  return a - b;
};

/** Dealable classes with a close decision: mixed (no action ≥ PF_PURE) or two actions within PFD_HARD_BB. */
export function hardClassesPf(r: DealReport): number[] {
  const out: number[] = [];
  for (let h = 0; h < N; h++) {
    if (!dealable(r, h)) continue;
    if (r.freq.every((f) => f[h] < PF_PURE) || gapToSecond(r, h) < PFD_HARD_BB) out.push(h);
  }
  return out;
}

/** The hands' natural weight at the node: combos × own reach (0 for a class the drill does not deal, `dealable`). */
const naturalWeight = (r: DealReport, h: number): number => (dealable(r, h) ? COMBOS[h] * (r.reach ? r.reach[h] : 1) : 0);

/**
 * The node report and its close-decision classes when the node is worth drilling: the sub-game has it with a choice,
 * the villain's range is neither rare nor narrow (narrow: EVs unstable, QA B-45 P-1 — those nodes stay in Study), and
 * some dealable class has a close decision. Else null (next candidate).
 */
export function usableReport(res: PreflopOpenerResult, node: PreflopNode, eqs?: PreflopEquities): { r: PreflopReport; hard: number[] } | null {
  const sol = nodeSolution(res, node);
  if (!sol || sol.actions.length < 2) return null;
  const r = preflopReport(res, node, eqs);
  if (r.rare || r.narrow) return null;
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
  return dealClass(r, useHard ? hard : ALL, useHard, rand);
}

/** A hand of one of `classes` (by natural weight), a random combo in random order; `hard`: how it is recorded. */
export function dealClass(r: Pick<PreflopReport, 'reach' | 'freq' | 'evVsFold'>, classes: readonly number[], hard: boolean, rand: () => number = Math.random): Dealt {
  const cls = drawClass(classes, (h) => naturalWeight(r, h), rand);
  const combos = HAND_CLASSES[cls].combos;
  const [a, b] = combos[(rand() * combos.length) | 0];
  return { cards: rand() < 0.5 ? [a, b] : [b, a], cls, hard };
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
  /** The grade is softened because the model values this call or limp too low (CALL_LOW_NOTE). */
  callLow?: true;
  /** The model cannot tell this action from its best one (BLUR_NOTE). */
  blur?: true;
  /**
   * Index of the highest-EV action when it is not `best` (the tie rule of preflopReport: within BEST_TIE_BB / 0.1 /
   * 0.2bb the more played or smaller play is named best; U-2). The loss stays measured against `best`.
   */
  top?: number;
  /** `best` was named by the deep-stack rule over a tied all-in (preflopReport `bestDeep`): the note gives the stack risk as the reason. */
  deep?: true;
}

/** An EV gap below this shows as 0.00bb: no top-EV note, and a choice that close to the named best is as good as it (B-94). */
export const TOP_NOTE_BB = 0.005;
/** An EV as the action table prints it (fmtEvBb, 2 decimals): the verdict compares what the player reads (CLR-1 T-3 / R-3b). */
export const shownEvBb = (x: number): number => +x.toFixed(2) || 0;
/** Gap between two EVs as the table shows them (≥ 0; 0 when both print the same number). */
const shownGap = (hi: number, lo: number): number => Math.max(0, +(shownEvBb(hi) - shownEvBb(lo)).toFixed(2));

/** The largest loss a capped call or limp shows ("EV mất 0.29bb"); the verdict gives the model's real gap beside it. */
export const CALL_LOW_CAP_BB = GRADE_LIMITS.inaccuracy - 0.01;

/** The most a call or limp that sees a flop can cost when only a raise beats it (just under an Inaccuracy's limit). */
const CALL_LOW_CAP = CALL_LOW_CAP_BB;
export const CALL_LOW_NOTE = 'Theo mô hình thì raise tốt hơn, nhưng mô hình tính thấp giá trị của việc vào flop bằng tay mạnh. Ngoài đời call kiểu này là cách chơi bình thường, nên phần mất chỉ tính tối đa mức Hơi lệch: số "EV mất" ở trên là mức giới hạn, không phải chênh lệch EV của mô hình.';
export const BLUR_NOTE = 'Ở tay này mô hình chưa đủ chính xác để nói lựa chọn nào hơn (nó đánh giá thấp tay đồng chất nối và việc call để xem flop), nên cả hai đều được tính là ổn.';

/** Nodes where a call closes the hand with an all-in: no flop play is missing from its EV. */
const ALL_IN_KINDS: readonly PreflopNodeKind[] = ['vsJam', 'vs3betJam', 'vs4betJam', 'vs5bet', 'vsLimpJam', 'vsLimpRaise'];

/**
 * EV loss of each action for class h. A call (check, limp) that sees a flop and beats folding, where a raise or an
 * all-in is best: the model values the called pot as if no more money went in, so flatting AA in the BB "loses" 6.57bb
 * (realism review X-1). Slow-playing a big hand is a small mistake at a real table: the loss is capped (`low`). An action
 * the model cannot call worse than its best one (modelDoubt) costs nothing (`ok`).
 */
export function pfLosses(r: Pick<PreflopReport, 'evVsFold' | 'best'> & Partial<Pick<PreflopReport, 'node' | 'actions' | 'stackBb' | 'labels'>>, h: number): { loss: number[]; low: number; ok: number[] } {
  const b = r.best[h], top = r.evVsFold[b][h];
  const loss = r.evVsFold.map((e) => Math.max(0, top - e[h]));
  const ok = modelDoubt({ ...r, reach: null, freq: [] }, h).ok.map((a) => r.actions!.indexOf(a)).filter((i) => i >= 0);
  for (const i of ok) loss[i] = 0;
  const i = r.actions && r.node && !ALL_IN_KINDS.includes(r.node.kind) ? r.actions.indexOf('call') : -1;
  const f = r.actions?.indexOf('fold') ?? -1;
  if (i < 0 || (r.actions![b] !== 'raise' && r.actions![b] !== 'allin') || !(loss[i] > CALL_LOW_CAP) || (f >= 0 && !(r.evVsFold[i][h] > r.evVsFold[f][h]))) return { loss, low: -1, ok };
  loss[i] = CALL_LOW_CAP;
  return { loss, low: i, ok };
}

/**
 * Scores action `chosen` for class `cls` (grades as the push/fold drill: EV loss, a mixed action ≥ 25% is Correct up to
 * 0.3bb). Safety net of QA B-45 P-1: an action the solver plays ≥ MIXED_FREQ is never worse than Inaccuracy (such
 * classes are not dealt — `stableClass` — so this only guards a report that skipped the deal filter).
 */
export function scorePreflop(r: Pick<PreflopReport, 'evVsFold' | 'freq' | 'best'> & Partial<Pick<PreflopReport, 'node' | 'actions' | 'stackBb' | 'labels' | 'bestDeep'>>, cls: number, chosen: number): PfdScore {
  const ev = r.evVsFold.map((e) => e[cls]);
  const freq = r.freq.map((f) => f[cls]);
  if (!(chosen >= 0 && chosen < ev.length) || !ev.every(Number.isFinite)) throw new Error('Tình huống không có EV cho tay này');
  const best = r.best[cls];
  const { loss, low, ok } = pfLosses(r, cls);
  // As good as the named best when the table prints it no lower, or within TOP_NOTE_BB: no "EV mất 0.01bb" beside
  // two equal numbers (CLR-1 R-3b).
  const lossBb = chosen !== best && (ev[best] - ev[chosen] < TOP_NOTE_BB || shownEvBb(ev[chosen]) >= shownEvBb(ev[best])) ? 0 : loss[chosen];
  const stakeBb = Math.max(0, ev[best] - Math.min(...ev));
  const g = ok.includes(chosen) ? 'correct' : gradeOf(lossBb, freq[chosen]);
  const grade = freq[chosen] >= MIXED_FREQ && (g === 'mistake' || g === 'blunder') ? 'inaccuracy' : g;
  const top = ev.reduce((t, e, i) => (e > ev[t] ? i : t), best);
  return {
    chosen, best, ev, freq, lossBb, stakeBb, grade, ...(low === chosen ? { callLow: true as const } : {}), ...(ok.includes(chosen) ? { blur: true as const } : {}),
    ...(ev[top] - ev[best] >= TOP_NOTE_BB || shownEvBb(ev[top]) > shownEvBb(ev[best]) ? { top, ...(r.bestDeep?.[cls] ? { deep: true as const } : {}) } : {}),
  };
}

/**
 * The chosen action is as good as the named best: it is the top EV of the table, or within TOP_NOTE_BB of best. The
 * verdict then names it best (no "tốt nhất là Y — EV mất 0.00bb") and marks it ✓ beside the named best (B-94).
 */
export const pfdEven = (s: Pick<PfdScore, 'chosen' | 'best' | 'ev' | 'top'>): boolean =>
  s.chosen !== s.best && (s.chosen === s.top || s.ev[s.best] - s.ev[s.chosen] < TOP_NOTE_BB || shownEvBb(s.ev[s.chosen]) >= shownEvBb(s.ev[s.best]));

/**
 * Verdict tail when the named best is not the top EV of the table (U-2, B-94): " (EV của All-in cao hơn 0.02bb; solver
 * chơi Call thường hơn, mô hình coi hai lựa chọn là ngang nhau)". The stack risk is named only when the deep-stack rule
 * picked best (`deep`, with the action list): at 15–25bb a jam is the standard play. A player who chose the top action
 * gets the "best" wording (see pfdEven), never a loss. '' when best = top EV (gaps under TOP_NOTE_BB are no top).
 */
export function pfdTopNote(s: Pick<PfdScore, 'chosen' | 'best' | 'ev' | 'top' | 'deep'>, labels: readonly string[], actions?: readonly PfAction[]): string {
  const b = labels[s.best];
  if (s.chosen !== s.top && pfdEven(s)) return ` (ngang ${b}: EV chênh dưới 0.01bb)`;
  if (s.top === undefined) return '';
  // The gap as the table shows it; a raw gap ≥ TOP_NOTE_BB that prints as two equal numbers reads "chưa tới 0.01bb".
  const g = shownGap(s.ev[s.top], s.ev[s.best]), d = g > 0 ? `${g.toFixed(2)}bb` : 'chưa tới 0.01bb', deep = !!s.deep && actions?.[s.top] === 'allin';
  if (s.chosen === s.top) return ` (EV cao nhất bảng, hơn ${b} ${d}; mô hình coi hai lựa chọn là ngang nhau${deep ? ` và ở độ sâu này dạy ${b}` : `, solver chơi ${b} thường hơn`})`;
  return ` (EV của ${labels[s.top]} cao hơn ${d}${deep ? ' nhưng phải đặt cả stack; ở độ sâu này mô hình dạy cách chơi nhỏ hơn' : `; solver chơi ${b} thường hơn`}, mô hình coi hai lựa chọn là ngang nhau${s.chosen !== s.best ? `, EV mất tính so với ${b}` : ''})`;
}

/** The node's title without its stack / model tail: "BB vs UTG 4-bet 17.5bb" (the session table shows those apart, U-6). */
export const spotName = (r: Parameters<typeof nodeTitle>[0]): string => nodeTitle(r).replace(/ — [^—]+ — chipEV$/, '');

// ---------------------------------------------------------------------------------------------
// The story of the hand (sizes, seat states, prompt)
// ---------------------------------------------------------------------------------------------

export interface PfdSizes { iso?: number; open: number; threeBet: number; fourBet: number; openerAllIn: number; responderAllIn: number }

const sizeOf = (s: { actions: PfAction[]; sizes: number[] } | null | undefined, a: PfAction): number => {
  const i = s ? s.actions.indexOf(a) : -1;
  return i >= 0 ? s!.sizes[i] : NaN;
};

/** The bet sizes on the way to the node (bb to; NaN where the sub-game has none). */
export function pfdSizes(res: PreflopOpenerResult, node: PreflopNode): PfdSizes {
  const j = responderOf(node);
  return {
    ...(isLimpKind(node.kind) ? { iso: sizeOf(res.vsLimp[j], 'raise') } : {}),
    open: sizeOf(res.open, 'raise'), threeBet: sizeOf(res.vsRaise[j], 'raise'), fourBet: sizeOf(res.vs3bet[j], 'raise'),
    openerAllIn: sizeOf(res.open, 'allin'), responderAllIn: sizeOf(res.vsRaise[j], 'allin'),
  };
}

/** Pot and price for the hero at the node, from the chips every seat has in front of him. `sizes`: the sub-game's sizes. */
export function pfdPrice(game: PreflopGame, node: PreflopNode, z: PfdSizes): Price {
  const { blind, ante, live } = posts({ stacks: new Array<number>(game.n).fill(game.stackBb), ante: game.ante });
  const bet = blind.slice(), k = node.opener, j = responderOf(node);
  const put = (opener: number, responder = bet[j]) => { bet[j] = responder; bet[k] = opener; };
  switch (node.kind) {
    case 'rfi': break;
    case 'vsRaise': put(z.open); break;
    case 'vsJam': put(z.openerAllIn); break;
    case 'vs3bet': put(z.open, z.threeBet); break;
    case 'vs3betJam': put(z.open, z.responderAllIn); break;
    case 'vs4bet': put(z.fourBet, z.threeBet); break;
    case 'vs4betJam': put(z.openerAllIn, z.threeBet); break;
    case 'vs5bet': put(z.fourBet, z.responderAllIn); break;
    case 'vsLimp': put(1); break;
    case 'vsIso': put(1, z.iso!); break;
    case 'vsLimpJam': put(1, z.responderAllIn); break;
    case 'vsLimpRaise': put(z.openerAllIn, z.iso!); break;
  }
  return priceOf(bet, ante.reduce((a, x) => a + x, 0), node.hero, live[node.hero]);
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
    if (isLimpKind(kind)) return p < k ? 'fold' : kind === 'vsLimp' ? 'limp' : kind === 'vsIso' ? `raise ${bb(z.iso!)}` : 'shove';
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
  const others = n > 2 ? ', những người khác fold' : ''; // HU: nobody else (QA B-45 P-5)
  switch (node.kind) {
    case 'rfi': return `${node.hero === 0 ? 'Bạn hành động đầu tiên' : 'Mọi người fold tới bạn'} ở ${L[k]} (${bb(stackBb)}). Bạn làm gì?`;
    case 'vsRaise': return `${capital(before(k))}${L[k]} open ${bb(z.open)}${between}. Bạn ở ${L[j]} (${bb(stackBb)}): bạn làm gì?`;
    case 'vsJam': return `${capital(before(k))}${L[k]} shove ${bb(z.openerAllIn)}${between}. Bạn ở ${L[j]} (${bb(stackBb)}): call hay fold?`;
    case 'vs3bet': return `Bạn open ${bb(z.open)} ở ${L[k]}, ${L[j]} 3-bet lên ${bb(z.threeBet)}${others}. Bạn làm gì?`;
    case 'vs3betJam': return `Bạn open ${bb(z.open)} ở ${L[k]}, ${L[j]} shove ${bb(z.responderAllIn)}${others}. Call hay fold?`;
    case 'vs5bet': return `Bạn open ${bb(z.open)} ở ${L[k]}, ${L[j]} 3-bet ${bb(z.threeBet)}, bạn 4-bet ${bb(z.fourBet)}, ${L[j]} shove. Call hay fold?`;
    case 'vs4bet': return `${L[k]} open ${bb(z.open)}, bạn 3-bet lên ${bb(z.threeBet)} ở ${L[j]}, ${L[k]} 4-bet lên ${bb(z.fourBet)}. Bạn làm gì?`;
    case 'vs4betJam': return `${L[k]} open ${bb(z.open)}, bạn 3-bet lên ${bb(z.threeBet)} ở ${L[j]}, ${L[k]} shove ${bb(z.openerAllIn)}. Call hay fold?`;
    case 'vsLimp': return `${capital(before(k))}${L[k]} limp. Bạn ở ${L[j]} (${bb(stackBb)}): bạn làm gì?`;
    case 'vsIso': return `Bạn limp ở ${L[k]} (${bb(stackBb)}), ${L[j]} raise lên ${bb(z.iso!)}. Bạn làm gì?`;
    case 'vsLimpJam': return `Bạn limp ở ${L[k]} (${bb(stackBb)}), ${L[j]} shove ${bb(z.responderAllIn)}. Call hay fold?`;
    case 'vsLimpRaise': return `${L[k]} limp, bạn raise lên ${bb(z.iso!)} ở ${L[j]}, ${L[k]} shove ${bb(z.openerAllIn)}. Call hay fold?`;
  }
}

const capital = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** Button labels of the node's actions: "Fold", "Call", "Raise 2bb", "3-bet 6bb", "4-bet 15bb", "All-in 40bb". */
export const actionLabels = (r: Pick<PreflopReport, 'node' | 'actions' | 'sizes'>): string[] =>
  r.actions.map((a, i) => actionLabel(r.node.kind, a, r.sizes[i]));

/** Keyboard key of an action: F fold, C call / check / limp, R raise / 3-bet / 4-bet, A all-in. */
export const ACTION_KEYS: Record<PfAction, string> = { fold: 'F', call: 'C', raise: 'R', allin: 'A' };

/** "fold, 3-bet hoặc all-in": the node's actions in words (the raise named as on its button). */
function actionWords(kind: PreflopNodeKind, actions: readonly PfAction[]): string {
  const w = actions.map((a) => (a === 'raise' ? (kind === 'vsRaise' ? '3-bet' : 'raise') : a === 'allin' ? 'all-in' : a));
  return w.length > 1 ? `${w.slice(0, -1).join(', ')} hoặc ${w[w.length - 1]}` : w.join('');
}

/**
 * Model notes of a node (honest labels; QA B-45 P-5): a non-BB responder cannot flat the open; the SB / HU button does not
 * limp with these settings (`sbLimp` false); the seats behind a vs-open hero are assumed to fold; after a raise by a non-BB 3-bettor his range is wider
 * than real (no flats; PREFLOP.md §9.3). Action lists come from the node's actual actions.
 */
export function pfdNotes(n: number, node: PreflopNode, actions: readonly PfAction[], sbLimp = false): string[] {
  const out: string[] = [];
  const L = positionLabels(n);
  if (node.kind === 'vsRaise' && !actions.includes('call')) out.push(`Bàn thật bạn còn được call open ở ${L[node.hero]} (77, AQs, KQs thường call). Mô hình chỉ cho BB call, ở đây chỉ có ${actionWords(node.kind, actions)}.`);
  if (node.kind === 'vsRaise' && actions.includes('call') && !actions.includes('raise')) out.push('Bàn thật bạn còn 3-bet nhỏ được; ở stack này lời giải chỉ có 3-bet all-in.');
  if (node.kind === 'rfi' && node.hero < n - 2) out.push(`Bàn thật bạn còn limp được; lời giải chỉ có ${actionWords(node.kind, actions)}.`);
  if (node.kind === 'vsRaise' && node.hero < n - 1) out.push('Người sau bạn được giả định fold (không cold 4-bet / squeeze).');
  if (node.kind === 'rfi' && node.hero === n - 2) {
    out.push(sbLimp ? 'Limp và raise của nhiều tay gần bằng EV: tần suất chỉ là một trong các cách chơi tốt.'
      : `${L[node.hero]} không limp theo thiết lập giải này: chỉ ${actionWords(node.kind, actions)}.`);
  }
  if ((node.kind === 'vsRaise' || node.kind === 'vsJam') && node.opener === n - 2 && n > 2 && !sbLimp) out.push('SB không limp theo thiết lập giải này, nên range open của SB rộng hơn khi SB có limp.');
  if (node.kind === 'vsLimp') out.push('Sau limp, mô hình cho BB all-in quá nhiều (đôi nhỏ, tay đồng chất nối, cả đôi lớn như AA); thực tế thường check hoặc raise nhỏ. Nhiều tay check và raise gần bằng EV.');
  const j = responderOf(node);
  if (isAfterRaise(node.kind) && j !== n - 1) {
    out.push(node.hero === j
      ? `Mô hình không cho bạn (${L[j]}) flat call open, nên range 3-bet của bạn rộng hơn thực tế, và range 4-bet của ${L[node.opener]} cũng lệch theo.`
      : `Mô hình không cho ${L[j]} flat call open, nên range 3-bet của ${L[j]} rộng hơn thực tế.`);
  }
  return out;
}
