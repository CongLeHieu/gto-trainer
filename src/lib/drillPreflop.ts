// Preflop drill 15–60bb (B-45, docs/TRAINER.md §6): one decision at any node of the tournament preflop solver (RFI,
// facing an open raise / shove, facing a 3-bet / 3-bet shove / 4-bet / 4-bet shove / 5-bet shove, the nodes after a cold call, and after an SB limp when the settings let him limp), with every action
// the solver has there (Fold / Call / Raise / 3-bet / 4-bet / All-in), scored by EV loss against the solved node.
//
// Flow: drawNode (config + PRNG → a node; its opener names the sub-game) → the worker returns the opener sub-game (shipped
// grid or on-demand solve, chipEV; ICM on demand) → usableReport picks the first candidate node of that sub-game with a
// real decision → dealPreflop (hero cards; only hands the hero brings to the node, weighted toward close decisions) →
// the user answers → scorePreflop (EV loss, grade on the push/fold drill's scale).
//
// EVs are the solver's (chipEV bb; ICM: bb-equivalents, PREFLOP.md §9.5). The model is simplified (uniform stacks, one
// cold caller plus the BB, called pots valued by a fit to solved flops): the UI says so, never "exact GTO".
// Pure module (no UI imports).
import { positionLabels, posts } from './chips';
import { DrillGrade, gradeOf, GRADE_LIMITS, MIXED_FREQ, pick, shuffle } from './drill';
import { HAND_CLASSES } from './hands';
import { hasLimp, PfAction, PreflopGame, PreflopOpenerResult, PREFLOP_REACH_EPS, preflopSizes } from './preflop';
import { onPreflopGridFamily, PF_GRID } from './preflopGrid';
import {
  actionLabel, callNode, icmOffText, nodeTitle, isCallKind, isCallVsJam, isLimpKind, isOpenerHero, limpNode, PreflopEquities, nodeSolution, PF_NODE_GROUPS, PreflopNode, PreflopNodeKind, preflopReport, PreflopReport, PF_PURE, actionSize, DEEP_JAM_BB, VERY_DEEP_JAM_BB, raisesLittle, shortBehind, SMALL_4BET_NOTE, LIMP_RAISE_NOTE,
  responderOf,
} from './preflopStudy';
import { Price, priceOf } from './pots';
import { Dealt } from './trainer';
import { fmtBb } from './format';
import { anteLabel, tableLabel } from './tournament';

const N = 169;
const COMBOS = HAND_CLASSES.map((h) => h.combos.length);

/** Every node kind the drill deals (`realOptions`), in the order of the config checkboxes, with its label (Preflop Study's wording). */
export const PFD_KINDS: readonly (readonly [PreflopNodeKind, string])[] = PF_NODE_GROUPS.flatMap(([, list]) => list).filter(([k]) => k !== 'cold3bet');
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
  /** The resteal exercise (resteal.ts), never stored: only nodes where the solution re-shoves, hands from around that range. */
  resteal?: true;
  /** The exercise "Stack lệch" (unevenStacks.ts), never stored: a table with its own stacks for every hand. */
  uneven?: true;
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
 * (vs 4-bet / 4-bet shove). A limp kind has one node: SB vs BB. After a cold call: every opener, caller and seat behind.
 */
export function nodesOfKind(n: number, kind: PreflopNodeKind): PreflopNode[] {
  if (kind === 'rfi') return Array.from({ length: n - 1 }, (_, k) => ({ kind, hero: k, opener: k }));
  if (isLimpKind(kind)) return [limpNode(n, kind)];
  const out: PreflopNode[] = [];
  if (isCallKind(kind)) {
    for (let k = 0; k < n - 2; k++) for (let c = k + 1; c < n - 1; c++) for (let i = c + 1; i < n; i++) out.push(callNode(kind, k, c, i));
    return out;
  }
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
  a.kind === b.kind && a.hero === b.hero && a.opener === b.opener && a.caller === b.caller && responderOf(a) === responderOf(b);

/**
 * The node exists in the solver's tree of `game` (PREFLOP.md §9.1): vs 3-bet and vs 4-bet shove need the responder's
 * 3-bet to size, vs 4-bet and vs 5-bet shove the opener's 4-bet to size (deep stacks only), the lines after a squeeze to size that size; the limp kinds the SB's limp (settings). The other kinds always
 * exist; whether a node is worth drilling is known only from its solution (usableReport).
 */
export function nodeInTree(game: PreflopGame, node: PreflopNode, sizes = preflopSizes(game, node.opener)): boolean {
  const j = responderOf(node);
  if (isLimpKind(node.kind)) return hasLimp(game, node.opener) && (node.kind === 'vsLimp' || node.kind === 'vsLimpJam' || sizes.iso !== null);
  if (node.kind === 'cold3bet') return sizes.threeBet[node.caller!] !== null;
  if (isCallKind(node.kind)) return ['vsCall', 'vsSqueezeJam', 'callVsSqueezeJam', 'coldJam'].includes(node.kind) || sizes.squeeze[node.caller!][j] !== null;
  if (node.kind === 'vs3bet' || node.kind === 'vs4betJam') return sizes.threeBet[j] !== null;
  if (node.kind === 'vs4bet' || node.kind === 'vs5bet') return sizes.fourBet[j] !== null;
  return true;
}

/** A drawable (stack, node) pair; `key` names it in the set of pairs found not worth drilling. */
export interface PfdUnit { stackBb: number; node: PreflopNode; key: string; /** Uneven stacks: the hero's own. */ heroBb?: number }

/**
 * A node a beginner can take at face value: no pot opened by the SB (limp, raise and shove are close for most of his
 * hands; heads-up every pot is one, so they stay; QA B-45b P-2). The nodes after a limp are only dealt when asked for.
 */
const basicNode = (n: number, node: PreflopNode): boolean => n === 2 || node.opener !== n - 2 || isLimpKind(node.kind);

/**
 * The node offers what a player has at a real table (realism review P-4). Behind an open and a call the model lets only the
 * BB call too, so any other seat there would be taught to fold or squeeze the hands he can just call with; behind an open
 * and a 3-bet to size nobody can call or 4-bet to size.
 */
export const realOptions = (n: number, node: PreflopNode): boolean => node.kind !== 'cold3bet' && (node.kind !== 'vsCall' || node.hero === n - 1);

/**
 * Deepest stack (bb) at which an all-in of each kind is dealt. Deeper, the model jams hands nobody jams for 40–50bb, and the
 * drill would teach to call them off light (realism review 2, D-4: KQo "best: call" for 46bb more).
 */
export const JAM_DEALT_MAX: Partial<Record<PreflopNodeKind, number>> = { vsJam: 25, vs3betJam: 30, vs4betJam: 40, vsLimpJam: 25, vsLimpRaise: 25, vsSqueezeJam: 30, callVsSqueezeJam: 30, squeezeVsJam: 40, squeezeVsCallJam: 40, coldJam: 30 };

/** Every (enabled stack, enabled node) pair in the tree of the settings' game at that stack (QA B-45 R-1 / P-3). */
export function pfdUnits(n: number, c: Pick<PfdConfig, 'kinds' | 'stacks' | 'basic'>, gameAt: (stackBb: number) => PreflopGame): PfdUnit[] {
  const out: PfdUnit[] = [];
  for (const stackBb of c.stacks) {
    const game = gameAt(stackBb);
    const sizes = Array.from({ length: n - 1 }, (_, k) => preflopSizes(game, k));
    for (const kind of c.kinds) {
      if (stackBb > (JAM_DEALT_MAX[kind] ?? Infinity)) continue;
      for (const node of nodesOfKind(n, kind)) {
        if (!realOptions(n, node) || (c.basic && !basicNode(n, node))) continue;
        if (nodeInTree(game, node, sizes[node.opener])) out.push({ stackBb, node, key: `${stackBb}:${kind}:${node.opener}:${isCallKind(kind) ? `${node.caller}:` : ''}${responderOf(node)}` });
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
const KIND_WEIGHT: Record<PreflopNodeKind, number> = {
  rfi: 16, vsRaise: 16, vsJam: 3, vs3bet: 4, vs3betJam: 4, vs4bet: 2, vs4betJam: 2, vs5bet: 2, vsLimp: 4, vsIso: 2, vsLimpJam: 2, vsLimpRaise: 2,
  vsCall: 4, cold3bet: 1, coldJam: 2, vsSqueeze: 2, vsSqueezeJam: 1, callVsSqueeze: 1, callVsSqueezeJam: 1, squeezeVsJam: 1, squeezeVsCallJam: 1,
};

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
export const PFD_HARD_BB = 0.25;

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

/** What `dealable` reads of a report; without the optional part no hand is held back as doubtful. */
type DealReport = Pick<PreflopReport, 'reach' | 'freq' | 'evVsFold'> & Partial<Pick<PreflopReport, 'node' | 'actions' | 'stackBb' | 'best' | 'summary' | 'labels' | 'equityVsOpener' | 'stacks'>>;

/**
 * Two actions closer than this (bb) are the same to the model: its values of a called pot are measured with our postflop
 * solver and are off by up to 0.05–0.1bb for a single hand (docs/PREFLOP.md §2.1). Where a call ends the betting there is
 * no such value, and every difference counts.
 */
export const PFD_BLUR_BB = 0.1;
/** Folding to a 3-bet all-in from 25bb: the model's jamming range is wider than a real one, so a call worth less than this is no lesson. */
const JAM_CALL_BLUR_BB = 0.5;
/** A small raise that (almost) nobody makes at the node was only tried against opponents tuned to never seeing it: its EV is a rougher guess. */
const UNPLAYED_RAISE_BB = 0.3;
/** Small pairs (22–66) and suited hands without an ace or a king. */
const SPECULATIVE = HAND_CLASSES.map((c) => (c.type === 'pair' ? c.hi <= 4 : c.type === 'suited' && c.hi <= 10)); // ranks 0 = 2 … 12 = A
/** Hands real players do put all-in over a 3-bet at any depth here. */
const JAM_HANDS = new Set('AA KK QQ JJ TT 99 88 AKs AQs AJs A5s A4s A3s A2s KQs AKo AQo'.split(' '));

/** Hands every strong player raises again, or slow-plays now and then: which of the two is better is below the model's precision. */
const PREMIUM = new Set('AA KK QQ AKs AKo'.split(' '));
/** Hands no one folds to a 3-bet from a normal range; giving up any other is never a big mistake (KJo is worth 1.3bb more than KTo to the model). */
const CONTINUE = new Set('AA KK QQ JJ TT 99 AKs AQs AJs KQs AKo AQo'.split(' '));
/** Deepest stack at which an all-in over a 3-bet is a normal play with PREMIUM, and over an open. */
const PREMIUM_4BET_JAM_BB = 40, PREMIUM_3BET_JAM_BB = 20;
/** Folding to an open a hand that would win less than this (bb) by playing on is at most an Inaccuracy: K9s on the BTN against UTG, A9o in the SB, J2o in the BB; and in the SB at 15bb a hand to go all-in with. */
const CLOSE_CALL_BB = 0.65, SB_JAM_BB = 0.6;

/**
 * Hands strong players 3-bet small for value over any open, as well as calling with them. Whether the model likes the raise or the
 * call swings by up to 0.8bb between neighbouring seats and stacks (KQs in the HJ against the LJ), so up to that it costs nothing,
 * and as a squeeze over a call an Inaccuracy at most further behind, as long as it beats folding (AJs: 0.79bb in one seat, 0.81 in the next).
 * The hands of THREE_BET_MIX, which are 3-bet less often, cost an Inaccuracy at most up to there (realism 5, P-1, R-4).
 */
const THREE_BET = new Set('JJ TT AQs AJs KQs'.split(' ')), THREE_BET_MIX = new Set('AQo ATs KJs'.split(' '));
const THREE_BET_BB = 0.8;
/** Hands that call an all-in over an open and a call against any range people do it with. */
const SQUEEZE_CALLS = new Set('AA KK QQ JJ TT AKs AKo'.split(' '));
/** Hands that also call one over a late open, which people squeeze wide, or for 20bb. */
const SQUEEZE_CALLS_WIDE = new Set([...SQUEEZE_CALLS, 'AQs', '99']);
/** From this stack the model re-shoves over an open and a call (T9s, 44 for 30bb) wider than people do: folding a hand like AJs is right against a normal range (realism 5, P-2, R-2). */
const WIDE_SQUEEZE_JAM_BB = 25;
/** The hands a fold to an all-in over the open and a call is a real mistake with; null: with every hand (short stacks, 20bb over a late open). */
function squeezeCalls(stackBb: number, late: boolean): ReadonlySet<string> | null {
  if (stackBb >= WIDE_SQUEEZE_JAM_BB) return late ? SQUEEZE_CALLS_WIDE : SQUEEZE_CALLS;
  return stackBb >= DEEP_JAM_BB && !late ? SQUEEZE_CALLS_WIDE : null;
}

/** A flat with AK or QQ is the equal of raising again only this close (bb); further behind it is a slow play that costs something. */
const PREMIUM_FLAT_BB = 1;
/** Offsuit rags: from 25bb the model 3-bets some of them (43o in the SB) or gains by never folding them against a raise of the SB; nobody should learn that. */
const RAGS = HAND_CLASSES.map((c) => c.type === 'offsuit' && (c.hi <= 5 || ['72o', '73o', '82o', '83o'].includes(c.label)));
/** The suited aces every solution bluffs with. */
const WHEEL_ACES = new Set('A5s A4s A3s A2s'.split(' '));
/** Deep in the BB against a raise of the SB a hand with less equity than this may be folded: the solution folds 0–9 % there, too few. */
const WEAK_EQUITY = 0.42;

/**
 * Actions besides the best one that the model cannot call worse (they cost nothing), actions that cost an Inaccuracy at most, and
 * whether the hand is still worth dealing.
 */
export interface Doubt { ok: PfAction[]; soft: PfAction[]; deal: boolean }
/** Behind a limp checking is free: a bluff raise that gains less than the error of a limped pot's value (a tenth of the pot) is no reason to fault a check. */
const FREE_CHECK_BB = 0.3;
/**
 * From 20bb a call that trails an all-in over the open by less than this is as good: the all-in's EV is exact, but a call with a hand
 * the solution always shoves is valued up to 0.1 of the pot too low (docs/PREFLOP.md §2.1): A8o, A5s in the BB at 25bb.
 */
const CALL_OR_JAM_BB = 0.55;
/** See the open with a short stack behind in modelDoubt. */
const SHORT_BEHIND_BB = 0.5;
/** See the short blinds in modelDoubt. */
const SB_FLAT_BB = 0.25, BB_DEFEND_BB = 0.5;
const NO_DOUBT: Doubt = { ok: [], soft: [], deal: true };

/** Where the model's error is larger than the difference it would grade. */
export function modelDoubt(r: DealReport, h: number): Doubt {
  if (!r.node || !r.actions || !r.best || r.stackBb === undefined) return NO_DOUBT;
  const { kind, hero } = r.node, best = r.actions[r.best[h]], label = HAND_CLASSES[h].label, premium = PREMIUM.has(label);
  const gap = (a: PfAction) => { const i = r.actions!.indexOf(a); return i < 0 ? Infinity : r.evVsFold[r.best![h]][h] - r.evVsFold[i][h]; };
  const within = (bb: number) => r.actions!.filter((_, i) => i !== r.best![h] && r.evVsFold[r.best![h]][h] - r.evVsFold[i][h] < bb);
  if (kind === 'vs3betJam') return { ok: r.stackBb >= 25 && best === 'call' ? within(JAM_CALL_BLUR_BB) : [], soft: [], deal: true };
  const n = r.labels?.length ?? 0;
  if ((kind === 'vsSqueezeJam' || kind === 'callVsSqueezeJam' || kind === 'coldJam') && best === 'call') {
    const calls = squeezeCalls(r.stackBb, r.node.opener >= n - 4); // CO, BTN
    if (calls && !calls.has(label)) return { ok: [], soft: ['fold'], deal: true };
  }
  if (isCallVsJam(kind)) return NO_DOUBT;
  // Before the pot is raised twice, deep: real tables 3-bet small where the model never does (KK in the BB against UTG) or jams (AA there at 40bb).
  const first3bet = kind === 'vsRaise' || kind === 'vsCall';
  const unplayed = first3bet && r.stackBb >= DEEP_JAM_BB && (raisesLittle(r) || (best === 'allin' && r.stackBb >= VERY_DEEP_JAM_BB));
  const over3bet = kind === 'vs3bet' || kind === 'vsIso';
  const early = kind === 'rfi' || kind === 'vsRaise' || kind === 'vsLimp';
  if (best === 'allin' && r.stackBb >= VERY_DEEP_JAM_BB && ((over3bet && !JAM_HANDS.has(label)) || (early && SPECULATIVE[h]))) {
    return { ok: within(JAM_CALL_BLUR_BB), soft: [], deal: false };
  }
  const deep = r.stackBb >= 40, bbVsSb = kind === 'vsRaise' && n > 2 && hero === n - 1 && r.node.opener === n - 2;
  if (r.stackBb >= 25 && kind === 'vsRaise' && n > 2 && RAGS[h] && (hero !== n - 1 || bbVsSb)) return { ok: within(PFD_BLUR_BB), soft: ['fold'], deal: false };
  const ok = new Set(within(PFD_BLUR_BB)), soft: PfAction[] = [];
  // Short blinds facing an open (GTO Wizard, QA realism-8 P-3 / P-4): the model calls too much from the SB and too little from the BB.
  if (kind === 'vsRaise' && n > 2) {
    if (hero === n - 2 && r.stackBb <= 25 && best === 'call' && gap('fold') < SB_FLAT_BB) ok.add('fold');
    if (hero === n - 1 && r.stackBb <= 15 && best === 'fold' && !RAGS[h] && gap('call') < BB_DEFEND_BB) ok.add('call');
  }
  // With a caller in front the BB gets 6 to 1 and closes the betting: at a real table every hand with some play sees that flop (realism 10).
  if (kind === 'vsCall' && hero === n - 1 && r.stackBb <= 15 && best === 'fold' && !RAGS[h] && gap('call') < BB_DEFEND_BB) ok.add('call');
  const allow = (on: boolean, ...as: PfAction[]) => { if (on) for (const a of as) if (a !== best && r.actions!.includes(a)) ok.add(a); };
  /** The options that win more than folding (a call with AK or QQ: and do not trail far). */
  const pays = (...as: PfAction[]) => as.filter((a) => gap(a) < gap('fold') && !(a === 'call' && r.stackBb! <= 30 && label !== 'AA' && label !== 'KK' && gap(a) >= PREMIUM_FLAT_BB));
  // Not for a hand the solution folds: K5o in the SB is no 3-bet because nobody 3-bets there.
  allow(unplayed && best !== 'fold' && gap('raise') < UNPLAYED_RAISE_BB, 'raise');
  if (first3bet && r.stackBb >= 25 && gap('raise') < gap('fold')) {
    const close = gap('raise') < THREE_BET_BB;
    allow(close && THREE_BET.has(label), 'raise');
    if ((kind === 'vsCall' && THREE_BET.has(label)) || (close && THREE_BET_MIX.has(label))) soft.push('raise');
  }
  // The model's early callers slow-play aces, so the caller still to act (up to the HJ) looks stronger than he is (99 UTG against a squeeze, P-4).
  if (kind === 'vsSqueeze' && deep && r.node.caller! <= n - 5 && gap('call') < CLOSE_CALL_BB) soft.push('call');
  allow(kind === 'vsLimp' && !premium && gap('call') < FREE_CHECK_BB, 'call');
  allow(first3bet && best === 'allin' && r.stackBb >= 20 && gap('call') < CALL_OR_JAM_BB && gap('call') < gap('fold'), 'call');
  if (premium) {
    allow(first3bet, 'raise');
    allow(first3bet && r.stackBb <= PREMIUM_3BET_JAM_BB, 'allin');
    const jam = r.stackBb <= PREMIUM_4BET_JAM_BB;
    if (kind === 'vs3bet') allow(label !== 'QQ' || jam, ...pays('raise', 'call', ...(jam ? ['allin' as const] : [])));
    // No small 4-bet in the solution: the hand that would make it may go all-in.
    allow(kind === 'vsSqueeze' || kind === 'callVsSqueeze', ...pays('allin', 'call'));
  }
  // Over a limp the model's BB raises trash, so the SB's fold looks worse than it is (T9o at 20bb).
  if ((kind === 'vs3bet' || kind === 'vsIso') && !CONTINUE.has(label)) soft.push('fold');
  if (first3bet && ((best !== 'allin' && gap('fold') < CLOSE_CALL_BB) || (hero === n - 2 && r.stackBb <= 15 && gap('fold') < SB_JAM_BB))) soft.push('fold');
  // The SB limps most hands, and from 25bb the model shoves small pairs first in: raising them instead is a normal play.
  if (kind === 'rfi' && (best === 'call' || (best === 'allin' && r.stackBb >= 25))) soft.push(...pays('raise'));
  // A short stack behind (own stacks): with one open size and no betting beside his all-in the shove is a shade better than the raise people make.
  allow(!!r.stacks && kind === 'rfi' && best === 'allin' && r.stackBb >= 15 && gap('raise') < SHORT_BEHIND_BB && gap('raise') < gap('fold'), 'raise');
  if (kind === 'rfi' && r.stackBb >= 25 && best === 'allin' && label.length === 2) soft.push('raise');
  if (deep && bbVsSb && (r.equityVsOpener?.[h] ?? 1) < WEAK_EQUITY) soft.push('fold');
  if (deep && (kind === 'vsRaise' || kind === 'vs3bet') && WHEEL_ACES.has(label)) soft.push('raise');
  // Deeper than 40bb QQ against a 3-bet: a 4-bet from the later seats is a normal play.
  if (kind === 'vs3bet' && label === 'QQ' && !(r.stackBb <= PREMIUM_4BET_JAM_BB) && hero >= n - 6) soft.push('raise');
  // The other way round nobody shoves a deep stack because of the short one.
  if (kind === 'rfi' && best !== 'allin' && shortBehind(r.stacks, r.node, r.stackBb)) ok.delete('allin');
  return { ok: [...ok], soft: soft.filter((a) => !ok.has(a)), deal: true };
}

/** The drill deals class h at the node: the hero brings it there, its EVs are stable and the answer is no artefact of the model. */
export const dealable = (r: DealReport, h: number): boolean => reached(r, h) && stableClass(r, h) && modelDoubt(r, h).deal;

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

/** The hero comes to a dealt node with at least this share of the 1326 hands: thinner ranges are leftovers of the solver (55 that 3-bet small, then calls 40bb). */
export const PFD_MIN_REACH = 0.01;

/**
 * A pot 3-bet small is dealt when the 3-bettor has at least this share of the hands: against a 1–3 % range the opener's answers are
 * tuned to a player who hardly exists (AK "loses" 1.3bb by 4-betting at 40bb), and nobody 3-bets that tightly.
 */
export const PFD_MIN_3BET = 0.04;
/** Short stacks 3-bet small rarely and with strong hands, as at a real table: there a smaller range is a normal one. */
const SHORT_MIN_3BET = 0.015;
export const min3bet = (stackBb: number) => (stackBb <= 25 ? SHORT_MIN_3BET : PFD_MIN_3BET);
const SQUEEZED = new Set<PreflopNodeKind>(['vsSqueeze', 'callVsSqueeze', 'vsSqueezeJam', 'callVsSqueezeJam']);
const after3bet = (k: PreflopNodeKind) => k === 'vs3bet' || k === 'vs4bet' || k === 'vs4betJam';

/**
 * The node report and its close-decision classes when the node is worth drilling: the sub-game has it with a choice,
 * the villain's range is neither rare nor narrow (narrow: EVs unstable, QA B-45 P-1 — those nodes stay in Study), the hero's is no leftover, and
 * some dealable class has a close decision. Else null (next candidate).
 */
export function usableReport(res: PreflopOpenerResult, node: PreflopNode, eqs?: PreflopEquities): { r: PreflopReport; hard: number[] } | null {
  const sol = nodeSolution(res, node);
  if (!sol || sol.actions.length < 2) return null;
  const r = preflopReport(res, node, eqs);
  if (r.rare || r.narrow || r.reachFreq < PFD_MIN_REACH) return null;
  // The 3-bettor's range: the villain's facing a 3-bet, the hero's own facing the answer to it.
  if (after3bet(node.kind) && (node.kind === 'vs3bet' ? r.openerFreq : r.reachFreq) < min3bet(r.stackBb)) return null;
  if (isCallKind(node.kind) && SQUEEZED.has(node.kind) && r.openerFreq < SHORT_MIN_3BET) return null;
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
  /** What each action loses, softened as `lossBb` is (pfLosses). */
  losses: number[];
  /** |EV(best) − EV(worst)|: what the worst answer would lose. */
  stakeBb: number;
  grade: DrillGrade;
  /** The grade is softened because the model values this call or limp too low (CALL_LOW_NOTE). */
  callLow?: true;
  /** The grade is softened because the model's error is large here (SOFT_NOTE). */
  soft?: true;
  /** … because what a bounty adds there is an estimate (unevenStacks.ts softBounty). */
  bounty?: true;
  /** The model cannot tell this action from its best one (okNote). */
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
export const CALL_LOW_NOTE = 'Theo mô hình thì raise hoặc all-in tốt hơn. Mô hình tính giá trị của call hơi thấp và ngoài đời call ở đây vẫn hay gặp, nên phần mất chỉ tính tối đa mức Hơi lệch: số "EV mất" ở trên là mức giới hạn, không phải chênh lệch EV của mô hình.';
export const SOFT_NOTE = 'Mô hình chấm lựa chọn khác tốt hơn, nhưng ở loại tình huống này sai số của nó lớn, nên phần mất chỉ tính tối đa mức Hơi lệch.';
/** The same for a bounty the solution does not fully count. */
export const BOUNTY_SOFT_NOTE = 'Phần bounty ăn được sau flop là ước tính nên khoảng cách này chưa chắc chắn: chỉ tính tối đa mức Hơi lệch.';
const BLUR_NOTE = 'Ở tay này các lựa chọn gần như ngang nhau, chênh lệch nhỏ hơn sai số của mô hình, nên đều được tính là ổn.';
const STANDARD_NOTE = 'Mô hình thấy lựa chọn khác hơn hẳn, một phần vì đối thủ trong mô hình phản ứng khác người thật. Ngoài đời đây là cách chơi chuẩn với tay này, nên vẫn được tính là ổn.';
/** Why an action that is not the best costs nothing; `gapBb` = how far it trails in the model. */
export const okNote = (gapBb: number): string => (gapBb < CALL_OR_JAM_BB ? BLUR_NOTE : STANDARD_NOTE);

/**
 * EV loss of each action for class h. A call (check, limp) that sees a flop and beats folding, where a raise or an
 * all-in is best: the model gives a slow-played monster too little (AA in the BB at 40bb "loses" 1.6bb), while slow-playing
 * a big hand is a small mistake at a real table: the loss is capped (`low`). An action
 * the model cannot call worse than its best one (modelDoubt) costs nothing (`ok`); some others cost no more than that cap (`soft`).
 */
export function pfLosses(r: Pick<PreflopReport, 'evVsFold' | 'best'> & Partial<Pick<PreflopReport, 'node' | 'actions' | 'stackBb' | 'summary' | 'labels' | 'equityVsOpener'>>, h: number): { loss: number[]; low: number; ok: number[]; soft: number[] } {
  const b = r.best[h], top = r.evVsFold[b][h];
  const loss = r.evVsFold.map((e) => Math.max(0, top - e[h]));
  const doubt = modelDoubt({ ...r, reach: null, freq: [] }, h), index = (as: PfAction[]) => as.map((a) => r.actions!.indexOf(a)).filter((i) => i >= 0);
  const ok = index(doubt.ok), soft = index(doubt.soft).filter((i) => loss[i] > CALL_LOW_CAP);
  for (const i of ok) loss[i] = 0;
  for (const i of soft) loss[i] = CALL_LOW_CAP;
  const i = r.actions && r.node && !isCallVsJam(r.node.kind) ? r.actions.indexOf('call') : -1;
  const f = r.actions?.indexOf('fold') ?? -1;
  if (i < 0 || (r.actions![b] !== 'raise' && r.actions![b] !== 'allin') || !(loss[i] > CALL_LOW_CAP) || (f >= 0 && !(r.evVsFold[i][h] > r.evVsFold[f][h]))) return { loss, low: -1, ok, soft };
  loss[i] = CALL_LOW_CAP;
  return { loss, low: i, ok, soft };
}

/**
 * Scores action `chosen` for class `cls` (grades as the push/fold drill: EV loss, a mixed action ≥ 25% is Correct up to
 * 0.3bb). Safety net of QA B-45 P-1: an action the solver plays ≥ MIXED_FREQ is never worse than Inaccuracy (such
 * classes are not dealt — `stableClass` — so this only guards a report that skipped the deal filter).
 */
export function scorePreflop(r: Pick<PreflopReport, 'evVsFold' | 'freq' | 'best'> & Partial<Pick<PreflopReport, 'node' | 'actions' | 'stackBb' | 'summary' | 'labels' | 'equityVsOpener' | 'bestDeep'>>, cls: number, chosen: number): PfdScore {
  const ev = r.evVsFold.map((e) => e[cls]);
  const freq = r.freq.map((f) => f[cls]);
  if (!(chosen >= 0 && chosen < ev.length) || !ev.every(Number.isFinite)) throw new Error('Tình huống không có EV cho tay này');
  const best = r.best[cls];
  const { loss, low, ok, soft } = pfLosses(r, cls);
  // As good as the named best when the table prints it no lower, or within TOP_NOTE_BB: no "EV mất 0.01bb" beside
  // two equal numbers (CLR-1 R-3b).
  const lossBb = chosen !== best && (ev[best] - ev[chosen] < TOP_NOTE_BB || shownEvBb(ev[chosen]) >= shownEvBb(ev[best])) ? 0 : loss[chosen];
  const stakeBb = Math.max(0, ev[best] - Math.min(...ev));
  const g = ok.includes(chosen) ? 'correct' : gradeOf(lossBb, freq[chosen]);
  const grade = freq[chosen] >= MIXED_FREQ && (g === 'mistake' || g === 'blunder') ? 'inaccuracy' : g;
  const top = ev.reduce((t, e, i) => (e > ev[t] ? i : t), best);
  return {
    chosen, best, ev, freq, lossBb, losses: loss, stakeBb, grade, ...(low === chosen ? { callLow: true as const } : {}), ...(soft.includes(chosen) ? { soft: true as const } : {}), ...(ok.includes(chosen) ? { blur: true as const } : {}),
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

export interface PfdSizes { iso?: number; /** The raise over an open and a call. */ squeeze?: number; open: number; threeBet: number; fourBet: number; openerAllIn: number; responderAllIn: number }

/** The bet sizes on the way to the node (bb to; NaN where the sub-game has none). */
export function pfdSizes(res: PreflopOpenerResult, node: PreflopNode): PfdSizes {
  const j = responderOf(node), cold = node.kind === 'coldJam' || node.kind === 'cold3bet';
  return {
    ...(isCallKind(node.kind) && !cold ? { squeeze: actionSize(res.calls.vsCall[node.caller!][j], 'raise') } : {}),
    ...(isLimpKind(node.kind) ? { iso: actionSize(res.vsLimp[j], 'raise') } : {}),
    open: actionSize(res.open, 'raise'), threeBet: actionSize(res.vsRaise[cold ? node.caller! : j], 'raise'), fourBet: actionSize(res.vs3bet[j], 'raise'),
    openerAllIn: actionSize(res.open, 'allin'), responderAllIn: actionSize(cold ? res.vsRaise[node.caller!] : isCallKind(node.kind) ? res.calls.vsCall[node.caller!][j] : res.vsRaise[j], 'allin'),
  };
}

/** Pot and price for the hero at the node, from the chips every seat has in front of him. `sizes`: the sub-game's sizes. */
export function pfdPrice(game: PreflopGame, node: PreflopNode, z: PfdSizes): Price & { bets: number[]; antes: number; total: number } {
  const { blind, ante, live } = posts({ stacks: game.stacks?.slice() ?? new Array<number>(game.n).fill(game.stackBb), ante: game.ante });
  const bet = blind.slice(), k = node.opener, j = responderOf(node);
  const put = (opener: number, responder = bet[j]) => { bet[j] = responder; bet[k] = opener; };
  if (node.caller !== undefined) bet[node.caller] = node.kind === 'cold3bet' ? z.threeBet : node.kind === 'coldJam' ? live[node.caller] : z.open;
  switch (node.kind) {
    case 'rfi': break;
    case 'vsRaise': case 'vsCall': case 'cold3bet': case 'coldJam': put(z.open); break;
    case 'vsSqueeze': case 'callVsSqueeze': put(z.open, z.squeeze!); break;
    case 'vsSqueezeJam': case 'callVsSqueezeJam': put(z.open, z.responderAllIn); break;
    case 'squeezeVsJam': put(z.openerAllIn, z.squeeze!); break;
    case 'squeezeVsCallJam': put(z.open, z.squeeze!); bet[node.caller!] = live[node.caller!]; break;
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
  const antes = ante.reduce((a, x) => a + x, 0);
  return { ...priceOf(bet, antes, node.hero, live[node.hero]), bets: bet, antes, total: antes + bet.reduce((a, x) => a + x, 0) };
}

const bb = (x: number) => `${fmtBb(x)}bb`;

/** A seat's state before the hero acts: its style and its text ('bạn: open 2bb', '3-bet 6bb', 'shove', 'fold', 'call 2bb, fold', 'chờ'). */
export type SeatCls = 'hero' | 'fold' | 'out' | 'wait' | 'shove' | 'raise';
export interface SeatState { cls: SeatCls; text: string }
const seatState = (text: string): SeatState => ({
  text, cls: text.startsWith('bạn') ? 'hero' : text === 'fold' ? 'fold' : text.endsWith(', fold') ? 'out' : text === 'chờ' ? 'wait' : text === 'shove' ? 'shove' : 'raise',
});

/** What each seat did before the hero acts (action order). */
export function seatStates(n: number, node: PreflopNode, z: PfdSizes): SeatState[] {
  return seatTexts(n, node, z).map(seatState);
}

/** What the hero has already done in this hand (his chips are in the pot). */
function heroDid(kind: PreflopNodeKind, z: PfdSizes): string | null {
  switch (kind) {
    case 'vs3bet': case 'vs3betJam': case 'vsSqueeze': case 'vsSqueezeJam': return `open ${bb(z.open)}`;
    case 'callVsSqueeze': case 'callVsSqueezeJam': return `call ${bb(z.open)}`;
    case 'squeezeVsJam': case 'squeezeVsCallJam': return `squeeze ${bb(z.squeeze!)}`;
    case 'vs4bet': case 'vs4betJam': return `3-bet ${bb(z.threeBet)}`;
    case 'vs5bet': return `4-bet ${bb(z.fourBet)}`;
    case 'vsIso': case 'vsLimpJam': return 'limp';
    case 'vsLimpRaise': return `raise ${bb(z.iso!)}`;
    default: return null;
  }
}

function seatTexts(n: number, node: PreflopNode, z: PfdSizes): string[] {
  const k = node.opener, j = responderOf(node), kind = node.kind, c = node.caller;
  const opened = kind === 'vsJam' ? 'shove' : `open ${bb(z.open)}`;
  return Array.from({ length: n }, (_, p) => {
    if (p === node.hero) { const did = heroDid(kind, z); return did ? `bạn: ${did}` : 'bạn'; }
    if (kind === 'rfi') return p < k ? 'fold' : 'chờ';
    if (isLimpKind(kind)) return p < k ? 'fold' : kind === 'vsLimp' ? 'limp' : kind === 'vsIso' ? `raise ${bb(z.iso!)}` : 'shove';
    if (isCallKind(kind)) {
      if (p === k) return kind === 'squeezeVsJam' ? 'shove' : kind === 'squeezeVsCallJam' || node.hero === c ? `${opened}, fold` : opened;
      if (p === c) return kind === 'cold3bet' ? `3-bet ${bb(z.threeBet)}` : kind === 'coldJam' || kind === 'squeezeVsCallJam' ? 'shove' : kind === 'squeezeVsJam' ? `call ${bb(z.open)}, fold` : `call ${bb(z.open)}`;
      if (p === j) return kind === 'vsSqueeze' || kind === 'callVsSqueeze' ? `squeeze ${bb(z.squeeze!)}` : 'shove';
      return (kind === 'vsCall' || kind === 'cold3bet' || kind === 'coldJam') && p > j ? 'chờ' : 'fold';
    }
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

/** The prompt: what happened so far and the question (Vietnamese; positions by label). `stackBb`: the hero's; `reshove`: he may also go all-in over an all-in. */
export function pfdPrompt(n: number, node: PreflopNode, z: PfdSizes, stackBb: number, reshove = false): string {
  const L = positionLabels(n);
  const k = node.opener, j = responderOf(node);
  const before = (who: number) => (who === 0 ? '' : 'mọi người trước fold, ');
  const between = j > k + 1 ? ', những người giữa fold' : '';
  const others = n > 2 ? ', những người khác fold' : ''; // HU: nobody else (QA B-45 P-5)
  const c = node.caller === undefined ? '' : L[node.caller];
  switch (node.kind) {
    case 'vsCall': return `${capital(before(k))}${L[k]} open ${bb(z.open)}, ${c} call. Bạn ở ${L[j]} (${bb(stackBb)}): bạn làm gì?`;
    case 'cold3bet': return `${capital(before(k))}${L[k]} open ${bb(z.open)}, ${c} 3-bet lên ${bb(z.threeBet)}. Bạn ở ${L[j]} (${bb(stackBb)}): bạn làm gì?`;
    case 'coldJam': return `${capital(before(k))}${L[k]} open ${bb(z.open)}, ${c} shove ${bb(z.responderAllIn)}. Bạn ở ${L[j]} (${bb(stackBb)}), ${L[k]} còn ở sau bạn: call hay fold?`;
    case 'vsSqueeze': return `Bạn open ${bb(z.open)} ở ${L[k]}, ${c} call, ${L[j]} squeeze lên ${bb(z.squeeze!)}. ${c} còn ở sau bạn. Bạn làm gì?`;
    case 'vsSqueezeJam': return `Bạn open ${bb(z.open)} ở ${L[k]}, ${c} call, ${L[j]} shove ${bb(z.responderAllIn)}. ${c} còn ở sau bạn. Call hay fold?`;
    case 'callVsSqueeze': return `${L[k]} open ${bb(z.open)}, bạn call ở ${c}, ${L[j]} squeeze lên ${bb(z.squeeze!)}, ${L[k]} fold. Bạn làm gì?`;
    case 'callVsSqueezeJam': return `${L[k]} open ${bb(z.open)}, bạn call ở ${c}, ${L[j]} shove ${bb(z.responderAllIn)}, ${L[k]} fold. Call hay fold?`;
    case 'squeezeVsJam': return `${L[k]} open ${bb(z.open)}, ${c} call, bạn squeeze lên ${bb(z.squeeze!)} ở ${L[j]}, ${L[k]} shove ${bb(z.openerAllIn)}, ${c} fold. Call hay fold?`;
    case 'squeezeVsCallJam': return `${L[k]} open ${bb(z.open)}, ${c} call, bạn squeeze lên ${bb(z.squeeze!)} ở ${L[j]}, ${L[k]} fold, ${c} shove. Call hay fold?`;
    case 'rfi': return `${node.hero === 0 ? 'Bạn hành động đầu tiên' : 'Mọi người fold tới bạn'} ở ${L[k]} (${bb(stackBb)}). Bạn làm gì?`;
    case 'vsRaise': return `${capital(before(k))}${L[k]} open ${bb(z.open)}${between}. Bạn ở ${L[j]} (${bb(stackBb)}): bạn làm gì?`;
    case 'vsJam': return `${capital(before(k))}${L[k]} shove ${bb(z.openerAllIn)}${between}. Bạn ở ${L[j]} (${bb(stackBb)}): ${reshove ? 'bạn làm gì' : 'call hay fold'}?`;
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
  const w = actions.map((a) => (a === 'raise' ? (kind === 'vsRaise' ? '3-bet' : kind === 'vsCall' ? 'squeeze' : 'raise') : a === 'allin' ? 'all-in' : a));
  return w.length > 1 ? `${w.slice(0, -1).join(', ')} hoặc ${w[w.length - 1]}` : w.join('');
}

/**
 * Model notes of a node (honest labels; QA B-45 P-5): what a real table offers and the solution lacks, and what it assumes
 * of the players left in the hand. Action lists come from the node's actual actions.
 */
export function pfdNotes(n: number, node: PreflopNode, actions: readonly PfAction[], stackBb: number, sbLimp = false): string[] {
  const out: string[] = [];
  const L = positionLabels(n);
  if (node.kind === 'vsRaise' && !actions.includes('raise')) out.push('Bàn thật bạn còn 3-bet nhỏ được; ở stack này lời giải chỉ có 3-bet all-in.');
  if (node.kind === 'vsCall' && !actions.includes('raise')) out.push('Bàn thật bạn còn squeeze nhỏ được; ở stack này lời giải chỉ có squeeze all-in.');
  if ((node.kind === 'vsSqueeze' || node.kind === 'callVsSqueeze') && stackBb >= 50) out.push(SMALL_4BET_NOTE);
  if (node.kind === 'vs3bet' && stackBb >= 15 && !actions.includes('raise')) out.push(SMALL_4BET_NOTE);
  if (node.kind === 'vsJam' && actions.includes('allin')) out.push('Bàn thật bạn còn raise nhỏ hơn được; lời giải chỉ có call hoặc all-in.');
  if (node.kind === 'vsIso' && !actions.includes('raise')) out.push(LIMP_RAISE_NOTE);
  if (node.kind === 'rfi' && !actions.includes('raise')) out.push('Bàn thật bạn còn raise nhỏ được; ở stack này lời giải không có cỡ đó.');
  if (node.kind === 'rfi' && node.hero < n - 2) out.push(`Bàn thật bạn còn limp được; lời giải chỉ có ${actionWords(node.kind, actions)}.`);
  if (node.kind === 'vsRaise' && node.hero < n - 1) {
    out.push(`Nếu bạn call, người sau còn squeeze được. ${actions.includes('raise') ? 'Nếu bạn 3-bet nhỏ, lời giải chỉ cho họ all-in hoặc fold; bàn thật họ còn call hoặc 4-bet nhỏ được.' : 'Nếu bạn all-in, họ còn call được.'}`);
  }
  if (node.kind === 'rfi' && node.hero === n - 2) {
    if (!sbLimp || actions.includes('raise')) out.push(sbLimp ? 'Limp và raise của nhiều tay gần bằng EV: tần suất chỉ là một trong các cách chơi tốt.'
      : `${L[node.hero]} không limp theo thiết lập giải này: chỉ ${actionWords(node.kind, actions)}.`);
  }
  if ((node.kind === 'vsRaise' || node.kind === 'vsJam') && node.opener === n - 2 && n > 2 && !sbLimp) out.push('SB không limp theo thiết lập giải này, nên range open của SB rộng hơn khi SB có limp.');
  return out;
}
