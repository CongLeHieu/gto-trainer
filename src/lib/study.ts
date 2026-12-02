// Study view (B-5): one short-stack push/fold spot of the tournament settings, studied hand by hand.
//
// A spot = the solver game built from the tournament settings (gameFromSettings) + a node of that game:
//  - 'open': folded to the hero, who shoves or folds (hero = any seat but the BB);
//  - 'call': the opener shoved, everyone in between folded, the hero calls or folds (hero after the opener).
// The game is solved once by the multiway push/fold solver (all nodes at once) with action EVs (`evs`); this module
// extracts the node: frequency, EV of each action, EV difference, all-in equity vs the opponent's range, range
// summary, hand-class filters, "borderline" hands (smallest |EV difference|) and the difference between two solutions
// of the same spot (chipEV vs ICM, with vs without bounty). Bubble factors of the hero's confrontations come from
// icm.ts. Everything here is pure; the worker (worker.ts) runs `studyReport`, the UI (StudyTab.tsx) the rest.
import { HAND_CLASSES, HandClass } from './hands';
import { bubbleFactor, bubbleFactorMatrix, icm, matrixStateBudget, poolBuyIns, riskPremiumFromBf } from './icm';
import {
  effectiveChoice, gameFromSettings, MultiGame, MultiPushFoldResult, PfChoice, PfMode, SettingsGame, TieEquityMatrix,
} from './pushfoldMulti';
import { hasBounty, TournamentSettings } from './tournament';

const N = 169;
const COMBOS = HAND_CLASSES.map((h) => h.combos.length);

export type StudyAction = 'open' | 'call';

/** A node of the push/fold game: positions in action order (0 = first to act, n − 1 = BB). open: opener = hero. */
export interface StudyNode {
  action: StudyAction;
  hero: number;
  opener: number;
}

/** What the user picked; positions are counted from the BB (0 = BB, 1 = SB, 2 = BTN …) so they survive table changes. */
export interface StudyChoice extends PfChoice {
  action: StudyAction;
  /** null: the hero seat of the tournament settings. */
  heroFromBb: number | null;
  openerFromBb: number;
}

/** Side-by-side comparison: none, chipEV ↔ ICM, or with ↔ without the bounty (PKO / KO events). */
export type StudyCompare = 'none' | 'icm' | 'bounty';

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

/**
 * The node for a table of n seats: positions counted from the BB, clamped to a valid node (open: UTG..SB; call: the
 * hero after the opener, an opener before the hero). `heroDefault` (position index) is used when heroFromBb is null.
 */
export function studyNode(n: number, c: Pick<StudyChoice, 'action' | 'heroFromBb' | 'openerFromBb'>, heroDefault = n - 3): StudyNode {
  const heroRaw = c.heroFromBb === null ? heroDefault : n - 1 - c.heroFromBb;
  if (c.action === 'open') {
    const hero = clamp(Math.round(heroRaw), 0, n - 2);
    return { action: 'open', hero, opener: hero };
  }
  const hero = clamp(Math.round(heroRaw), 1, n - 1);
  return { action: 'call', hero, opener: clamp(Math.round(n - 1 - c.openerFromBb), 0, hero - 1) };
}

/** Vietnamese validation messages for a node of an n-seat game; empty = valid. */
export function studyNodeErrors(n: number, node: StudyNode): string[] {
  const ok = Number.isInteger(node.hero) && Number.isInteger(node.opener) && node.opener >= 0 && node.hero < n
    && (node.action === 'open' ? node.hero === node.opener && node.hero <= n - 2 : node.action === 'call' && node.opener < node.hero);
  return ok ? [] : ['Tình huống (vị trí hero / người shove) không hợp lệ'];
}

/** Position (action order) of the settings' hero seat, or the BTN when that seat is not at the table. */
export function settingsHero(s: TournamentSettings, sg: SettingsGame): number {
  const p = sg.seats.indexOf(s.heroSeat);
  const n = sg.seats.length;
  return p >= 0 ? p : Math.max(0, n - 3);
}

export interface StudyGames {
  /** The games to solve: one, or two for a comparison (A first: chipEV / with bounty). */
  games: SettingsGame[];
  /** Short label of each game ("chipEV", "ICM", "Có bounty" …). */
  labels: string[];
  node: StudyNode;
  /** The bounty comparison applies (PKO / KO event with bounty settings). */
  bountyEvent: boolean;
  errors: string[];
}

/** Short label of a game's EV model. */
export const modeLabel = (mode: PfMode, bounty: boolean) => `${mode === 'icm' ? 'ICM' : 'chipEV'}${bounty ? ' + bounty' : ''}`;

/**
 * The games of a study spot from the settings: the chosen game, or both sides of a comparison (chipEV ↔ ICM with the
 * chosen bounty setting; with ↔ without bounty in the chosen mode). Falls back to a single game when the bounty
 * comparison does not apply.
 */
export function studyGames(s: TournamentSettings, choice: StudyChoice, compare: StudyCompare): StudyGames {
  const c = effectiveChoice(s, choice);
  const bountyEvent = hasBounty(s.eventType) && !!s.bounty;
  const pf = (patch: Partial<PfChoice>): PfChoice => ({ mode: c.mode, stackSource: c.stackSource, uniformBb: c.uniformBb, pko: c.pko && bountyEvent, ...patch });
  let choices: PfChoice[];
  if (compare === 'icm') choices = [pf({ mode: 'chipEV' }), pf({ mode: 'icm' })];
  else if (compare === 'bounty' && bountyEvent) choices = [pf({ pko: true }), pf({ pko: false })];
  else choices = [pf({})];
  const games = choices.map((x) => gameFromSettings(s, x));
  const first = games[0];
  const node = studyNode(first.game.stacks.length, choice, settingsHero(s, first));
  const labels = games.map((g) => modeLabel(g.game.mode, !!g.game.bounty));
  const errors = [...new Set(games.flatMap((g) => g.errors))];
  errors.push(...studyNodeErrors(first.game.stacks.length, node));
  return { games, labels, node, bountyEvent, errors };
}

/**
 * The with ↔ without bounty comparison is offered: a PKO / KO event with bounty settings AND per-seat stacks actually
 * used. With uniform stacks everyone covers everyone and the bounty effect is grossly exaggerated (QA B-3 P-2, B-5 R-6).
 */
export function bountyCompareAvailable(s: TournamentSettings, choice: PfChoice): boolean {
  return hasBounty(s.eventType) && !!s.bounty && effectiveChoice(s, choice).stackSource === 'settings';
}

export interface ConfrontationBf {
  /** Opponent position. */
  vs: number;
  /** Bubble factor of the hero vs that opponent (all-in for the smaller stack, blinds / antes ignored). */
  bf: number;
  /** Risk premium: extra equity over 50% needed to break even with no dead money. */
  rp: number;
}

export interface StudyReport {
  node: StudyNode;
  mode: PfMode;
  bounty: boolean;
  labels: string[];
  stacks: number[];
  /** The hero has no decision (all-in on his blind / covered): forced call. */
  forced: boolean;
  /** Per class: frequency of the action (shove / call), EV of the action and of the fold (payoff units). */
  freq: number[];
  evAction: number[];
  evFold: number[];
  /** EV(action) − EV(fold) in bb (ICM: bb-equivalent at the table's average chip value). NaN when forced. */
  diffBb: number[];
  /**
   * All-in equity when the hand goes all-in: call node vs the opener's range at this node; open node: vs the callers'
   * ranges, weighted by who calls (NaN when nobody calls that hand).
   */
  equity: number[];
  /** Open node: probability that the shove is called, per class (null at call nodes). */
  pCalled: number[] | null;
  /**
   * The opponent range shown with the node: call node: the opener's range AT THIS NODE (shoves, and every player in
   * between folded: weight per class = P(shoves h and the others fold | h)); open node: the BB's call range.
   */
  villain: number;
  villainRange: number[];
  /** Open node: every responder's call range facing the hero's shove (everyone between folded), in order; else []. */
  responders: { pos: number; range: number[] }[];
  /** Payoff units per bb at this table (1 in chipEV). */
  chipValue: number;
  /** Probability that the action reaches this node (before the hero's cards are known). */
  reach: number;
  /**
   * Call node: probability that the opener shoves and everyone in between folds, given that the action folded to the
   * opener (unrounded solver strategies); 1 at open nodes. Below RARE_NODE the hero's strategy there is not trained by
   * the solver (nobody gets there at equilibrium): `rare`, not a strategy to study (QA B-5 R-1 / P-2).
   */
  nodeReach: number;
  rare: boolean;
  /**
   * Call node: equity the call needs to break even vs folding, from the stacks after the all-in (fold value averaged
   * over the hero's hands; ties counted as half a win): chipEV = pot odds, ICM = with the $ values. NaN at open nodes
   * and for forced callers (QA B-5 P-3).
   */
  breakEven: number;
  /** ICM: marginal $ value of one of the hero's own chips (payoff units per bb, ∂$EV_hero / ∂stack); 1 in chipEV. */
  heroChipValue: number;
  /** Exploitability of the opener's sub-game (bb or bb-equivalent) and whether the solve reached its target. */
  exploitability: number;
  converged: boolean;
  iterations: number;
  icmApprox: boolean;
  /** ICM: bubble factors of the hero's possible confrontations (open: vs every responder; call: vs the opener). */
  bf: ConfrontationBf[];
}

/** Row sums Σ_x w(h, x) per class (combo-pair weights of the matrix), cached per matrix. */
const rowCache = new WeakMap<TieEquityMatrix, Float64Array>();

/** Below this probability (given the action folded to the opener) a call node counts as not reached at equilibrium. */
export const RARE_NODE = 0.001;
/** |EV(action) − EV(fold)| below this (bb; ICM bb-equivalent) = "≈ hoà EV": the solver's mix there is noise (P-1). */
export const EV_TIE_BB = 0.05;
/** Borderline list: only hands with |EV(action) − EV(fold)| up to this (bb; ICM bb-equivalent) (P-5). */
export const BORDERLINE_BB = 0.25;
/** Exploitability target of the Study solves (bb per opening seat): 10× the solver default, like the Nash charts. */
export const STUDY_TARGET = 0.0002;
export const STUDY_MAX_ITERATIONS = 3000;
/** Solver options of a Study solve (the worker's 'study' request): action EVs, the Study target. */
export const STUDY_SOLVE = { evs: true, target: STUDY_TARGET, maxIterations: STUDY_MAX_ITERATIONS } as const;
function rowWeights(m: TieEquityMatrix): Float64Array {
  let r = rowCache.get(m);
  if (!r) {
    r = new Float64Array(N);
    for (let h = 0; h < N; h++) for (let x = 0; x < N; x++) r[h] += m.w[h * N + x];
    rowCache.set(m, r);
  }
  return r;
}

/**
 * Hand h against a range (weight per class), card removal included: [P(range holds a hand | h) — the share of the
 * possible opponent hands in the range —, h's all-in equity vs those hands (NaN when none)].
 */
export function vsRange(m: TieEquityMatrix, h: number, range: ArrayLike<number>): [number, number] {
  let a = 0, e = 0;
  const row = h * N;
  for (let x = 0; x < N; x++) {
    const r = range[x];
    if (!(r > 0)) continue;
    const w = m.w[row + x] * r;
    a += w;
    e += w * m.eq[row + x];
  }
  return [a / rowWeights(m)[h], a > 0 ? e / a : NaN];
}

/**
 * Bubble factors of the hero's confrontations at the node (ICM games only; else []). `matrix`: the game's
 * bubbleFactorMatrix (same per-evaluation budget, same values), read instead of one bubbleFactor call per opponent.
 */
export function confrontationBfs(g: MultiGame, node: StudyNode, matrix?: number[][] | null): ConfrontationBf[] {
  if (g.mode !== 'icm' || !g.payouts) return [];
  const n = g.stacks.length;
  const vs = node.action === 'open' ? Array.from({ length: n - 1 - node.hero }, (_, i) => node.hero + 1 + i) : [node.opener];
  const budget = matrixStateBudget(n);
  return vs.map((j) => {
    let bf = NaN;
    if (matrix) bf = matrix[node.hero]?.[j] ?? NaN;
    else {
      try {
        bf = bubbleFactor(g.stacks, g.payouts!, node.hero, j, g.field, { stateBudget: budget });
      } catch { /* invalid ICM input: reported as NaN */ }
    }
    return { vs: j, bf, rp: riskPremiumFromBf(bf) };
  });
}

/**
 * Per solve (the worker caches solves, so per game): the bubble-factor matrix and the hero chip values, computed once
 * and read by every node report (QA B-5 F-1: one bubbleFactor call per opponent per node cost 35-80 ms per report).
 */
interface IcmExtras { bf: number[][] | null; chip: Map<number, number> }
const icmExtras = new WeakMap<MultiPushFoldResult, IcmExtras>();
function extrasOf(g: MultiGame, res: MultiPushFoldResult): IcmExtras {
  let x = icmExtras.get(res);
  if (!x) {
    let bf: number[][] | null = null;
    if (g.mode === 'icm' && g.payouts) {
      try {
        bf = bubbleFactorMatrix(g.stacks, g.payouts, g.field, { stateBudget: matrixStateBudget(g.stacks.length) }).bf;
      } catch { /* invalid ICM input: NaN bubble factors */ }
    }
    icmExtras.set(res, (x = { bf, chip: new Map() }));
  }
  return x;
}

/**
 * ICM: marginal value of one of the hero's own chips (prize-pool share per bb): central difference of his $EV for
 * ± 1bb (at most half his stack), the other stacks fixed. 1 in chipEV; NaN on invalid ICM input (P-4).
 */
export function heroChipValue(g: MultiGame, hero: number): number {
  if (g.mode !== 'icm' || !g.payouts) return 1;
  const d = Math.min(1, g.stacks[hero] / 2);
  const opts = { stateBudget: matrixStateBudget(g.stacks.length) };
  const at = (delta: number) => {
    const s = g.stacks.slice();
    s[hero] += delta;
    return icm(s, g.payouts!, g.field, opts).equity[hero];
  };
  try {
    const v = (at(d) - at(-d)) / (2 * d);
    return v > 0 ? v : NaN;
  } catch {
    return NaN;
  }
}

const round3 = (x: number) => Math.round(x * 1000) / 1000;

/**
 * The node's report from a solve with `evs` (solveMultiPushFold(..., { evs: true })) of game `g`. Throws on a solve
 * without EVs or an invalid node.
 */
export function studyReport(m: TieEquityMatrix, g: MultiGame, res: MultiPushFoldResult, node: StudyNode): StudyReport {
  const n = res.n;
  const errs = studyNodeErrors(n, node);
  if (errs.length) throw new Error(errs[0]);
  if (!res.evs) throw new Error('Thiếu EV của lời giải');
  const { hero, opener: k } = node;
  const ev = res.evs;
  const extras = extrasOf(g, res);
  const chipValue = ev.chipValue;
  const freq = new Array<number>(N);
  const evAction = new Array<number>(N);
  const evFold = new Array<number>(N);
  const equity = new Array<number>(N);
  let pCalled: number[] | null = null;
  let forced = false;
  let reach = res.reach[k];
  let nodeReach = 1;
  let breakEven = NaN;
  let villainRange: number[];
  let responders: StudyReport['responders'] = [];
  // A responder's call range (forced callers: every hand).
  const callRange = (j: number) => (res.forced[k][j] ? new Array<number>(N).fill(1) : res.call[k][j]);
  if (node.action === 'open') {
    pCalled = new Array<number>(N);
    const ranges = Array.from({ length: n - 1 - k }, (_, i) => callRange(k + 1 + i));
    for (let h = 0; h < N; h++) {
      freq[h] = res.push[k][h];
      evAction[h] = ev.push[k][h];
      evFold[h] = ev.pushFold[k];
      // The responders in order: each calls with its range given h (card removal vs h only, as in the solver).
      let r = 1, called = 0, eq = 0;
      for (const range of ranges) {
        const [a, e] = vsRange(m, h, range);
        if (a > 0) eq += r * a * e;
        called += r * a;
        r *= 1 - a;
      }
      pCalled[h] = called;
      equity[h] = called > 0 ? eq / called : NaN;
    }
    villainRange = callRange(n - 1).slice();
    responders = ranges.map((range, i) => ({ pos: k + 1 + i, range: range.slice() }));
  } else {
    forced = !!res.forced[k][hero];
    // The opener's range at this node: shoves, and every responder between the opener and the hero folded (depends on
    // the opener's hand, as in the solver). From the unrounded strategies: a published call of 1.000 can be 0.9996.
    const rawCall = (j: number) => (res.forced[k][j] ? new Array<number>(N).fill(1) : ev.callRaw[k][j]);
    const between = Array.from({ length: hero - k - 1 }, (_, i) => rawCall(k + 1 + i));
    const atNode = ev.pushRaw[k].map((p, h) => between.reduce((acc, range) => acc * (1 - vsRange(m, h, range)[0]), p));
    nodeReach = 0;
    for (let h = 0; h < N; h++) nodeReach += (COMBOS[h] / 1326) * atNode[h];
    // Shown and used for the equities at the published precision (3 decimals, as the strategies).
    villainRange = atNode.map(round3);
    let pNode = 0;
    for (let h = 0; h < N; h++) pNode += (COMBOS[h] / 1326) * villainRange[h];
    reach *= pNode;
    let foldSum = 0, foldW = 0;
    for (let x = 0; x < N; x++) {
      freq[x] = forced ? 1 : res.call[k][hero][x];
      evAction[x] = ev.call[k][hero][x];
      evFold[x] = ev.callFold[k][hero][x];
      equity[x] = vsRange(m, x, villainRange)[1];
      if (Number.isFinite(evFold[x])) { foldSum += COMBOS[x] * evFold[x]; foldW += COMBOS[x]; }
    }
    const [uWin, uLose] = ev.outcome[k][hero];
    if (!forced && foldW > 0 && uWin > uLose) breakEven = clamp((foldSum / foldW - uLose) / (uWin - uLose), 0, 1);
  }
  const diffBb = evAction.map((a, h) => (forced ? NaN : (a - evFold[h]) / chipValue));
  const villain = node.action === 'open' ? n - 1 : k;
  let heroChip = 1;
  if (g.mode === 'icm') {
    heroChip = extras.chip.get(hero) ?? heroChipValue(g, hero);
    extras.chip.set(hero, heroChip);
  }
  return {
    node, mode: res.mode, bounty: !!g.bounty, labels: res.labels, stacks: g.stacks.slice(), forced, freq, evAction, evFold, diffBb,
    equity, pCalled, villain, villainRange, responders, chipValue, reach, nodeReach, rare: nodeReach < RARE_NODE, breakEven,
    heroChipValue: heroChip, exploitability: res.exploitabilityBySeat[k], converged: res.converged, iterations: res.iterations[k],
    icmApprox: res.icmApprox, bf: confrontationBfs(g, node, extras.bf),
  };
}

// ---------------------------------------------------------------------------------------------
// Units, summaries, filters, borderline hands, comparisons (main thread)
// ---------------------------------------------------------------------------------------------

/** Prize pool in buy-ins that the ICM payoffs refer to (PKO / KO payouts are shares of the non-bounty pool). */
export const poolInBuyIns = (s: TournamentSettings): number =>
  poolBuyIns(s.fieldSize, hasBounty(s.eventType) && s.bounty ? s.bounty.share : 0);

const signed = (x: number, d: number) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x).toFixed(d)}`;

/**
 * An EV for display. chipEV: net bb vs the hero's stack before the hand ("+1.25bb"). ICM: $EV as % of the prize pool
 * and in buy-ins ("12.345% pool = 0.987 buy-in"). `pool`: poolInBuyIns(settings).
 */
export function formatEv(r: Pick<StudyReport, 'mode' | 'stacks' | 'node'>, ev: number, pool: number): string {
  if (!Number.isFinite(ev)) return '—';
  if (r.mode === 'chipEV') return `${signed(ev - r.stacks[r.node.hero], 2)}bb`;
  return `${(ev * 100).toFixed(3)}% pool = ${(ev * pool).toFixed(3)} buy-in`;
}

/**
 * An EV difference (action − fold) for display: bb; ICM also % pool and buy-ins, then "≈ bb" at the table's average
 * chip value and, when `heroChipValue` is given, in the hero's own chips (his marginal chip value, P-4).
 */
export function formatDiff(r: Pick<StudyReport, 'mode' | 'chipValue'> & { heroChipValue?: number }, diffBb: number, pool: number): string {
  if (!Number.isFinite(diffBb)) return '—';
  if (r.mode === 'chipEV') return `${signed(diffBb, 2)}bb`;
  const share = diffBb * r.chipValue;
  const head = `${signed(share * 100, 4)}% pool = ${signed(share * pool, 4)} buy-in`;
  const hc = r.heroChipValue;
  if (hc === undefined || !(hc > 0)) return `${head} (≈ ${signed(diffBb, 2)}bb)`;
  return `${head} (≈ ${signed(diffBb, 2)}bb chip TB bàn; ≈ ${signed(share / hc, 2)}bb chip hero)`;
}

export interface RangeSummary {
  /** % of all 1326 hands played (shove / call), combos played (fractional with mixes). */
  pct: number;
  combos: number;
  /** Classes always played (≥ 99.5%), mixed (between 0.5% and 99.5%), never played. */
  pure: number;
  mixed: number;
  never: number;
  /** Average gain per hand dealt of the strategy vs always folding (bb; combos-weighted, no card removal). */
  evVsFold: number;
}

export const PURE = 0.995;
export const NEVER = 0.005;

export function rangeSummary(r: Pick<StudyReport, 'freq' | 'diffBb'>): RangeSummary {
  let combos = 0, pure = 0, mixed = 0, never = 0, gain = 0;
  for (let h = 0; h < N; h++) {
    const f = r.freq[h];
    combos += f * COMBOS[h];
    if (f >= PURE) pure++;
    else if (f > NEVER) mixed++;
    else never++;
    if (Number.isFinite(r.diffBb[h])) gain += COMBOS[h] * f * r.diffBb[h];
  }
  return { pct: (combos / 1326) * 100, combos, pure, mixed, never, evVsFold: gain / 1326 };
}

export type HandFilter = 'all' | 'pairs' | 'suited' | 'offsuit' | 'broadway' | 'ax';

export const HAND_FILTERS: [HandFilter, string][] = [
  ['all', 'Tất cả'], ['pairs', 'Đôi (pairs)'], ['suited', 'Suited'], ['offsuit', 'Offsuit'], ['broadway', 'Broadway'], ['ax', 'Ax'],
];

/** Rank index of a ten (ranks 0..12 = 2..A). */
const TEN = 8;
const ACE = 12;

/** Hand-class filters: broadway = two different cards T–A; Ax = an ace with a different card (not AA). */
export function matchesFilter(h: HandClass, f: HandFilter): boolean {
  switch (f) {
    case 'pairs': return h.type === 'pair';
    case 'suited': return h.type === 'suited';
    case 'offsuit': return h.type === 'offsuit';
    case 'broadway': return h.type !== 'pair' && h.lo >= TEN;
    case 'ax': return h.type !== 'pair' && h.hi === ACE;
    default: return true;
  }
}

/** The classes of a filter (indices). */
export const filterClasses = (f: HandFilter): number[] => HAND_CLASSES.filter((h) => matchesFilter(h, f)).map((h) => h.index);

/**
 * "Borderline" hands: the classes closest to indifference (smallest |EV(action) − EV(fold)|), within the filter and
 * with |difference| ≤ `maxAbs` (the UI passes BORDERLINE_BB: far-from-the-line hands are not borderline, P-5), closest
 * first. Forced spots have none.
 */
export function borderline(r: Pick<StudyReport, 'diffBb'>, limit = 12, f: HandFilter = 'all', maxAbs = Infinity): number[] {
  return filterClasses(f)
    .filter((h) => Number.isFinite(r.diffBb[h]) && Math.abs(r.diffBb[h]) <= maxAbs)
    .sort((a, b) => Math.abs(r.diffBb[a]) - Math.abs(r.diffBb[b]) || a - b)
    .slice(0, limit);
}

/**
 * How a class is shown (P-1): by the sign of its EV difference — 'play' (shove / call), 'fold', or 'tie' when
 * |difference| < EV_TIE_BB ("≈ hoà EV": the solver's mixing frequency there is mostly convergence noise). Without an EV
 * difference (forced call; ranges): by frequency (mixed = 'tie').
 */
export type EvBand = 'play' | 'tie' | 'fold';
export function evBand(freq: number, diffBb: number): EvBand {
  if (Number.isFinite(diffBb)) return diffBb >= EV_TIE_BB ? 'play' : diffBb <= -EV_TIE_BB ? 'fold' : 'tie';
  return freq >= PURE ? 'play' : freq <= NEVER ? 'fold' : 'tie';
}

/** Classes per display band (see evBand). */
export function evBandCounts(r: Pick<StudyReport, 'freq' | 'diffBb'>): Record<EvBand, number> {
  const c: Record<EvBand, number> = { play: 0, tie: 0, fold: 0 };
  for (let h = 0; h < N; h++) c[evBand(r.freq[h], r.diffBb[h])]++;
  return c;
}

/** The action taken most of the time: true = shove / call (frequency ≥ 50%). */
export const plays = (f: number) => f >= 0.5;

export interface StrategyDiff {
  /** Per class: frequency in B − frequency in A. */
  delta: number[];
  /** Classes whose main action changes: played in A only, played in B only. */
  onlyA: number[];
  onlyB: number[];
  /** Range % in A and in B. */
  pctA: number;
  pctB: number;
}

/** Difference of two strategies of the same node (A = chipEV / with bounty, B = ICM / without bounty). */
export function strategyDiff(a: ArrayLike<number>, b: ArrayLike<number>): StrategyDiff {
  const delta: number[] = [];
  const onlyA: number[] = [];
  const onlyB: number[] = [];
  let ca = 0, cb = 0;
  for (let h = 0; h < N; h++) {
    delta.push(b[h] - a[h]);
    if (plays(a[h]) && !plays(b[h])) onlyA.push(h);
    if (!plays(a[h]) && plays(b[h])) onlyB.push(h);
    ca += a[h] * COMBOS[h];
    cb += b[h] * COMBOS[h];
  }
  return { delta, onlyA, onlyB, pctA: (ca / 1326) * 100, pctB: (cb / 1326) * 100 };
}
