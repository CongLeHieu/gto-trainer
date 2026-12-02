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
import { bubbleFactor, matrixStateBudget, poolBuyIns, riskPremiumFromBf } from './icm';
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
  /** The opponent range shown with the node: call node: the opener's shoving range; open node: the BB's call range. */
  villain: number;
  villainRange: number[];
  /** Payoff units per bb at this table (1 in chipEV). */
  chipValue: number;
  /** Probability that the action reaches this node (before the hero's cards are known). */
  reach: number;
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

/** Bubble factors of the hero's confrontations at the node (ICM games only; else []). */
export function confrontationBfs(g: MultiGame, node: StudyNode): ConfrontationBf[] {
  if (g.mode !== 'icm' || !g.payouts) return [];
  const n = g.stacks.length;
  const vs = node.action === 'open' ? Array.from({ length: n - 1 - node.hero }, (_, i) => node.hero + 1 + i) : [node.opener];
  const budget = matrixStateBudget(n);
  return vs.map((j) => {
    let bf = NaN;
    try {
      bf = bubbleFactor(g.stacks, g.payouts!, node.hero, j, g.field, { stateBudget: budget });
    } catch { /* invalid ICM input: reported as NaN */ }
    return { vs: j, bf, rp: riskPremiumFromBf(bf) };
  });
}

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
  const chipValue = ev.chipValue;
  const freq = new Array<number>(N);
  const evAction = new Array<number>(N);
  const evFold = new Array<number>(N);
  const equity = new Array<number>(N);
  let pCalled: number[] | null = null;
  let forced = false;
  let reach = res.reach[k];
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
  } else {
    forced = !!res.forced[k][hero];
    // The opener's range at this node: shoves, and every responder between the opener and the hero folded (depends on
    // the opener's hand, as in the solver).
    const between = Array.from({ length: hero - k - 1 }, (_, i) => callRange(k + 1 + i));
    const atNode = res.push[k].map((p, h) => between.reduce((acc, range) => acc * (1 - vsRange(m, h, range)[0]), p));
    let pNode = 0;
    for (let h = 0; h < N; h++) pNode += (COMBOS[h] / 1326) * atNode[h];
    reach *= pNode;
    for (let x = 0; x < N; x++) {
      freq[x] = forced ? 1 : res.call[k][hero][x];
      evAction[x] = ev.call[k][hero][x];
      evFold[x] = ev.callFold[k][hero][x];
      equity[x] = vsRange(m, x, atNode)[1];
    }
  }
  const diffBb = evAction.map((a, h) => (forced ? NaN : (a - evFold[h]) / chipValue));
  const villain = node.action === 'open' ? n - 1 : k;
  const villainRange = node.action === 'open' ? callRange(n - 1).slice() : res.push[k].slice();
  return {
    node, mode: res.mode, bounty: !!g.bounty, labels: res.labels, stacks: g.stacks.slice(), forced, freq, evAction, evFold, diffBb,
    equity, pCalled, villain, villainRange, chipValue, reach, exploitability: res.exploitabilityBySeat[k], converged: res.converged,
    iterations: res.iterations[k], icmApprox: res.icmApprox, bf: confrontationBfs(g, node),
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

/** An EV difference (action − fold) for display: bb; ICM also % pool and buy-ins. */
export function formatDiff(r: Pick<StudyReport, 'mode' | 'chipValue'>, diffBb: number, pool: number): string {
  if (!Number.isFinite(diffBb)) return '—';
  if (r.mode === 'chipEV') return `${signed(diffBb, 2)}bb`;
  const share = diffBb * r.chipValue;
  return `${signed(share * 100, 4)}% pool = ${signed(share * pool, 4)} buy-in (≈ ${signed(diffBb, 2)}bb)`;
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
 * "Borderline" hands: the classes closest to indifference (smallest |EV(action) − EV(fold)|), within the filter,
 * closest first. Forced spots have none.
 */
export function borderline(r: Pick<StudyReport, 'diffBb'>, limit = 12, f: HandFilter = 'all'): number[] {
  return filterClasses(f)
    .filter((h) => Number.isFinite(r.diffBb[h]))
    .sort((a, b) => Math.abs(r.diffBb[a]) - Math.abs(r.diffBb[b]) || a - b)
    .slice(0, limit);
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
