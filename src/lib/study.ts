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
import { manyCallers, shortStrategy } from './manyCallers';
import { callProb, nodePositions, RARE_NODE, settingsHero, vsRange } from './chips';
import { HAND_CLASSES, HandClass, rangePercent, rangeWeight } from './hands';
import { bubbleFactorMatrix, icmFinalEquity, poolBuyIns, riskPremiumFromBf } from './icm';
import {
  CHART_MAX_ITERATIONS, CHART_TARGET, drillSolvePlan, effectiveChoice, gameFromSettings, matrixTables, MultiGame, MultiPushFoldResult, PfChoice,
  PfMode, positionLabels, round3, SettingsGame, TieEquityMatrix,
} from './pushfoldMulti';
import { fmtBb, signed } from './format';
import { clamp } from './num';
import type { CachedSolve } from './solveCache';
import { allSeated, hasBounty, TournamentSettings } from './tournament';

const N = 169;
/** Every hand (a forced caller's range): shared, read-only — copy before handing it out. */
const ALL: readonly number[] = new Array<number>(N).fill(1);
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

/** Side-by-side comparison: none, chipEV ↔ ICM, ICM ↔ ICM + FGS, or with ↔ without the bounty (PKO / KO events). */
export type StudyCompare = 'none' | 'icm' | 'fgs' | 'bounty';

/**
 * The node for a table of n seats: positions counted from the BB, clamped to a valid node (open: UTG..SB; call: the
 * hero after the opener, an opener before the hero). `heroDefault` (position index) is used when heroFromBb is null.
 */
export function studyNode(n: number, c: Pick<StudyChoice, 'action' | 'heroFromBb' | 'openerFromBb'>, heroDefault = n - 3): StudyNode {
  const open = c.action === 'open';
  return { action: open ? 'open' : 'call', ...nodePositions(n, open, c.heroFromBb === null ? heroDefault : n - 1 - c.heroFromBb, c.openerFromBb) };
}

/** Vietnamese validation messages for a node of an n-seat game; empty = valid. */
export function studyNodeErrors(n: number, node: StudyNode): string[] {
  const ok = Number.isInteger(node.hero) && Number.isInteger(node.opener) && node.opener >= 0 && node.hero < n
    && (node.action === 'open' ? node.hero === node.opener && node.hero <= n - 2 : node.action === 'call' && node.opener < node.hero);
  return ok ? [] : ['Tình huống (vị trí hero / người shove) không hợp lệ'];
}

// Position of the settings' hero seat (lib/chips.ts, shared with the preflop Study); re-exported.
export { settingsHero };

export interface StudyGames {
  /** The games to solve: one, or two for a comparison (A first: chipEV / with bounty). */
  games: SettingsGame[];
  /** Short label of each game ("chipEV", "ICM", "Có bounty" …). */
  labels: string[];
  node: StudyNode;
  /** The choice actually solved (effectiveChoice: what the controls show and edit, QA B-5 T-1). */
  choice: StudyChoice;
  /** The comparison actually solved: 'bounty' falls back to 'none' when bountyCompareAvailable is false. */
  compare: StudyCompare;
  /** PKO / KO event with bounty settings (the bounty checkbox / comparison are shown). */
  bountyEvent: boolean;
  /** The with ↔ without bounty comparison can be chosen (bountyCompareAvailable). */
  bountyCompare: boolean;
  errors: string[];
}

/** Short label of a game's EV model. */
const modeLabel = (g: MultiGame) => `${g.mode === 'icm' ? 'ICM' : 'chipEV'}${g.mode === 'icm' && g.fgs ? ` + FGS ${g.fgs} ván` : ''}${g.bounty ? ' + bounty' : ''}`;

/**
 * The games of a study spot from the settings: the chosen game, or both sides of a comparison (chipEV ↔ ICM with the
 * chosen bounty setting; ICM ↔ ICM + FGS, at least 1 hand; with ↔ without bounty in the chosen mode). Falls back to a single game when the bounty
 * comparison does not apply.
 */
export function studyGames(s: TournamentSettings, choice: StudyChoice, compare: StudyCompare): StudyGames {
  const c = effectiveChoice(s, choice);
  const bountyEvent = hasBounty(s.eventType) && !!s.bounty;
  const bountyCompare = bountyCompareAvailable(s, choice);
  const cmp = (compare === 'bounty' && !bountyCompare) || ((compare === 'icm' || compare === 'fgs') && allSeated(s)) ? 'none' : compare;
  const pf = (patch: Partial<PfChoice>): PfChoice => ({ mode: c.mode, stackSource: c.stackSource, uniformBb: c.uniformBb, pko: c.pko && bountyEvent, fgs: c.fgs, ...patch });
  let choices: PfChoice[];
  if (cmp === 'icm') choices = [pf({ mode: 'chipEV' }), pf({ mode: 'icm' })];
  else if (cmp === 'fgs') choices = [pf({ mode: 'icm', fgs: 0 }), pf({ mode: 'icm', fgs: Math.max(1, c.fgs ?? 0) })];
  else if (cmp === 'bounty') choices = [pf({ pko: true }), pf({ pko: false })];
  else choices = [pf({})];
  const games = choices.map((x) => gameFromSettings(s, x));
  const first = games[0];
  const node = studyNode(first.game.stacks.length, choice, settingsHero(s, first));
  const labels = games.map((g) => modeLabel(g.game));
  const errors = [...new Set(games.flatMap((g) => g.errors))];
  errors.push(...studyNodeErrors(first.game.stacks.length, node));
  return { games, labels, node, choice: c, compare: cmp, bountyEvent, bountyCompare, errors };
}

/**
 * The with ↔ without bounty comparison is offered: a PKO / KO event with bounty settings AND per-seat stacks actually
 * used. With uniform stacks everyone covers everyone and the bounty effect is grossly exaggerated (QA B-3 P-2, B-5 R-6).
 */
export function bountyCompareAvailable(s: TournamentSettings, choice: PfChoice): boolean {
  return hasBounty(s.eventType) && !!s.bounty && effectiveChoice(s, choice).stackSource === 'settings';
}

/**
 * The choice after a control edit, applied to the effective choice (what the controls show, QA B-5 T-1). Switching the
 * stack source switches the bounty with it: off for uniform stacks (everyone covers everyone, QA B-3 P-2), on for
 * per-seat stacks.
 */
export function editChoice(s: TournamentSettings, choice: StudyChoice, patch: Partial<StudyChoice>): StudyChoice {
  // The stored mode is kept while ICM is disabled (allSeated): it applies again when the settings change.
  const next = { ...effectiveChoice(s, choice), mode: choice.mode, ...patch };
  if (patch.stackSource !== undefined && patch.pko === undefined) next.pko = patch.stackSource === 'settings';
  return next;
}

/** Effective stack of the node: call = min(hero, opener); open = min(hero, the biggest stack behind) (R-4). */
export const effectiveStack = (stacks: number[], node: StudyNode): number =>
  Math.min(stacks[node.hero], node.action === 'call' ? stacks[node.opener] : Math.max(...stacks.slice(node.hero + 1)));

/** Deepest effective stack at which shove-or-fold is close to how the game is played first in; one limit for every page. */
export const PUSH_FOLD_REAL_BB = 12;
export const PUSH_FOLD_REAL_NOTE = `Trên ${PUSH_FOLD_REAL_BB}bb, bàn thật chủ yếu raise nhỏ (SB còn limp); bảng này chỉ so shove với fold.`;

/**
 * "Theo thiết lập" text of the hero selector: which position the settings' hero seat is and, when it is not the solved
 * one (seat not at the table, or clamped to the node), which position is solved (R-5).
 */
export function settingsHeroLabel(s: TournamentSettings, sp: Pick<StudyGames, 'games' | 'node' | 'choice'>): string {
  const sg = sp.games[0];
  const labels = positionLabels(sg.seats.length);
  const auto = sp.choice.heroFromBb === null;
  const seatPos = sg.seats.indexOf(s.heroSeat);
  if (seatPos < 0) return `ghế ${s.heroSeat} không ở bàn → ${labels[auto ? sp.node.hero : settingsHero(s, sg)]}`;
  if (!auto || sp.node.hero === seatPos) return `ghế ${s.heroSeat}: ${labels[seatPos]}`;
  // Why the hero moved (B-69): the BB has no open node, the first position never faces a shove.
  const n = labels.length;
  const why = sp.node.action === 'open' && seatPos === n - 1 ? ` (${labels[n - 1]} không open shove)`
    : sp.node.action === 'call' && seatPos === 0 ? ` (${labels[0]} không gặp shove)` : '';
  return `ghế ${s.heroSeat}: ${labels[seatPos]} → ${labels[sp.node.hero]}${why}`;
}

/**
 * Stack part of the Study title (B-21): the hero's stack; with per-seat stacks whose effective stack differs from the
 * hero's, "hiệu dụng {eff}bb (hero {hero}bb)".
 */
export function titleStack(stacks: number[], node: StudyNode, perSeat: boolean): string {
  const hero = stacks[node.hero];
  const eff = effectiveStack(stacks, node);
  return perSeat && eff !== hero ? `hiệu dụng ${fmtBb(eff)}bb (hero ${fmtBb(hero)}bb)` : `${fmtBb(hero)}bb`;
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
  /** Few bb: EVs, equities and ranges with any number of callers (manyCallers.ts), not the solver's one caller. */
  many?: true;
  /** `many`, facing a shove: equity against the shover alone (`equity`: his mean share of the pots, callers behind counted). */
  vsShove?: number[];
  /** The same on chips alone: the share of those pots that pays for the call. */
  needShare?: number[];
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
  /** How each class is shown (evBand) and its shown frequency (shownFreq): the grids, tables and comparison read these. */
  band: EvBand[];
  shown: number[];
  /**
   * Call node: the opener (position) and his range AT THIS NODE (shoves, and every player in between folded: weight per
   * class = P(shoves h and the others fold | h)); null at open nodes (see `responders`).
   */
  villain: number | null;
  villainRange: number[] | null;
  /** Open node: every responder's call range facing the hero's shove (everyone between folded), in order; else []. */
  responders: { pos: number; range: number[] }[];
  /** Payoff units per bb at this table (1 in chipEV). */
  chipValue: number;
  /**
   * Probability that the action reaches this node (before the hero's cards are known). NaN in a report of a sub-game
   * solve (fromSeat > 0, the drill): its earlier seats are fixed to fold, so their reach is not the equilibrium's
   * (QA DRILL-1 R-6). `rare` uses `nodeReach`, which is exact.
   */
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
  /**
   * Exploitability of the opener's sub-game (bb or bb-equivalent) and whether THAT sub-game reached the solve's target
   * (per opener since DRILL-1: a drill sub-game solve does not solve the earlier openers).
   */
  exploitability: number;
  converged: boolean;
  iterations: number;
  /** ICM: bubble factors of the hero's possible confrontations (open: vs every responder; call: vs the opener). */
  bf: ConfrontationBf[];
}

/** Below this probability (given the action folded to the opener) a call node counts as not reached at equilibrium (lib/chips.ts). */
export { RARE_NODE };
/** |EV(action) − EV(fold)| below this (bb; ICM bb-equivalent) = "≈ hoà EV": the solver's mix there is noise (P-1). */
export const EV_TIE_BB = 0.05;
/** Borderline list: only hands with |EV(action) − EV(fold)| up to this (bb; ICM bb-equivalent) (P-5). */
export const BORDERLINE_BB = 0.25;
/**
 * Solver options of a Study solve (the worker's 'study' request): action EVs, at the Nash charts' target (10× the solver
 * default, bb per opening seat) and iteration cap.
 */
export const STUDY_SOLVE = { evs: true, target: CHART_TARGET, maxIterations: CHART_MAX_ITERATIONS } as const;

/**
 * A node with no decision to drill (B-58 departure 2): every class plays ≥ 99.5% ("shove / call any two"), or — in
 * chipEV only — every class folds ≥ 99.5%. All-fold ICM nodes are kept: "fold AA" on a satellite / ICM bubble is the
 * lesson (premium dealing makes it show up). Reports without frequencies are never degenerate.
 */
export function isDegenerate(r: { freq?: ArrayLike<number>; mode?: PfMode }): boolean {
  const f = r.freq;
  if (!f || !f.length) return false;
  let all = true, none = true;
  for (let h = 0; h < f.length; h++) {
    if (f[h] < PURE) all = false;
    if (f[h] > NEVER) none = false;
  }
  return all || (none && r.mode === 'chipEV');
}

/**
 * The first `count` reports of the candidate nodes worth drilling — reached at equilibrium (not rare) and a real
 * decision (not a forced call; with `skipDegenerate`, not isDegenerate either) — in candidate order. Reports are
 * computed lazily, stopping once `count` are found (worker `drill` request; several hands per solve amortise slow ICM
 * solves, perf B-6 F-1). Here rather than in drill.ts so that the worker does not load drill.ts / tournament.ts for it
 * (perf T-A F-1); drill.ts re-exports it.
 */
export function pickDrillNodes<R extends Pick<StudyReport, 'rare' | 'forced'> & Parameters<typeof isDegenerate>[0]>(
  candidates: StudyNode[], report: (n: StudyNode) => R, count = 1, skipDegenerate = false,
): R[] {
  const out: R[] = [];
  for (const node of candidates) {
    if (out.length >= count) break;
    const r = report(node);
    if (!r.rare && !r.forced && !(skipDegenerate && isDegenerate(r))) out.push(r);
  }
  return out;
}

/** A worker solve (the cached multiSolve) with its time and cache flag. */
type WorkerSolve = Promise<CachedSolve<MultiPushFoldResult> & { cached: boolean }>;

/**
 * The reports of one game for the worker's `study` and `drill` requests (one path, DRILL-2; here, not in worker.ts:
 * perf DRILL-1 F-4), with the solve's time / cache flag, solved through `solve(fromSeat)` (the worker's cached
 * multiSolve). `pick` null (Study): every node, full solve. A drill (`pick`): only the sub-game the drilled nodes need
 * (drillSolvePlan; `urgent`: the first node's only, the user waits), then the first `count` nodes with a real decision
 * (pickDrillNodes).
 */
export async function reportsFor(
  m: TieEquityMatrix, game: MultiGame, nodes: StudyNode[],
  pick: { count: number; skipDegenerate?: boolean; urgent?: boolean } | null, solve: (fromSeat: number) => WorkerSolve,
): Promise<(StudyReport & { ms: number; cached: boolean })[]> {
  const plan = pick ? drillSolvePlan(nodes, pick.urgent ? 1 : pick.count) : { fromSeat: 0, nodes };
  const { res, ms, cached } = await solve(plan.fromSeat);
  const report = (node: StudyNode) => studyReport(m, game, res, node);
  return (pick ? pickDrillNodes(plan.nodes, report, pick.count, pick.skipDegenerate) : plan.nodes.map(report)).map((r) => ({ ...r, ms, cached }));
}

// Hand vs range helpers: lib/chips.ts (the preflop worker path uses them without this module); re-exported.
export { callProb, vsRange };

/** The game's bubbleFactorMatrix (ICM games; null otherwise or on invalid ICM input). */
function bfMatrix(g: MultiGame): number[][] | null {
  if (g.mode !== 'icm' || !g.payouts) return null;
  try {
    return bubbleFactorMatrix(g.stacks, g.payouts, g.field, g.bounty?.later);
  } catch {
    return null; // invalid ICM input: NaN bubble factors
  }
}

/**
 * Bubble factors of the hero's confrontations at the node (ICM games only; else []), read from the game's
 * bubbleFactorMatrix (`matrix`, computed when not given; null = invalid ICM input → NaN).
 */
export function confrontationBfs(g: MultiGame, node: StudyNode, matrix: number[][] | null = bfMatrix(g)): ConfrontationBf[] {
  if (g.mode !== 'icm' || !g.payouts) return [];
  const n = g.stacks.length;
  const vs = node.action === 'open' ? Array.from({ length: n - 1 - node.hero }, (_, i) => node.hero + 1 + i) : [node.opener];
  return vs.map((j) => {
    const bf = matrix?.[node.hero]?.[j] ?? NaN;
    return { vs: j, bf, rp: riskPremiumFromBf(bf) };
  });
}

/** The draws of a played-out node (its noise, and ranges known only so well): closer than this (bb) both actions are played. */
const MANY_TIE_BB = 0.1;

/**
 * Per solve (the worker caches solves, so per game): the bubble-factor matrix and the hero chip values, computed once
 * and read by every node report (QA B-5 F-1: one bubbleFactor call per opponent per node cost 35-80 ms per report).
 */
/** Per solve: the bubble-factor matrix (computed on first use; undefined = not yet) and the hero chip values. */
interface IcmExtras { bf?: number[][] | null; chip: Map<number, number> }
const icmExtras = new WeakMap<MultiPushFoldResult, IcmExtras>();
function extrasOf(res: MultiPushFoldResult): IcmExtras {
  let x = icmExtras.get(res);
  if (!x) icmExtras.set(res, (x = { chip: new Map() }));
  return x;
}

/**
 * A hero chip value below this share of the table's average chip value is rounding noise of the ICM difference (e.g. a
 * satellite where every player left already has a seat: ≈ 1e-17), not a real chip value; dividing by it gave 1e15bb.
 */
export const HERO_CHIP_MIN = 1e-6;

/**
 * ICM: marginal value of one of the hero's own chips (prize-pool share per bb): central difference of his $EV for
 * ± 1bb (at most half his stack), the other stacks fixed. 1 in chipEV; NaN on invalid ICM input (P-4) and when it is
 * below HERO_CHIP_MIN × the table's average chip value (rounding noise), so every reader treats it as absent.
 */
export function heroChipValue(g: MultiGame, hero: number): number {
  if (g.mode !== 'icm' || !g.payouts) return 1;
  const d = Math.min(1, g.stacks[hero] / 2);
  const at = (delta: number) => {
    const s = g.stacks.slice();
    s[hero] += delta;
    return icmFinalEquity(s, g.payouts!, g.field);
  };
  try {
    const up = at(d);
    const later = g.bounty?.later ?? 0, v = (up[hero] - at(-d)[hero]) / (2 * d) + later;
    // Table's average chip value at the +d stacks (close enough for a noise threshold; no extra ICM evaluation).
    const avg = up.reduce((a, b) => a + b, 0) / (g.stacks.reduce((a, b) => a + b, 0) + d) + later;
    return v > 0 && v >= HERO_CHIP_MIN * avg ? v : NaN;
  } catch {
    return NaN;
  }
}

/**
 * The node's report from a solve with `evs` (solveMultiPushFold(..., { evs: true })) of game `g`. Throws on a solve
 * without EVs or an invalid node. `opts.bf` false: no bubble factors (`bf` = []). `opts.many` false: the solver's own numbers
 * also with few bb (the tournament run plays those turns out itself).
 */
export function studyReport(m: TieEquityMatrix, g: MultiGame, res: MultiPushFoldResult, node: StudyNode, opts: { bf?: boolean; many?: boolean } = {}): StudyReport {
  const n = res.n;
  const errs = studyNodeErrors(n, node);
  if (errs.length) throw new Error(errs[0]);
  const { hero, opener: k } = node;
  // A sub-game solve (fromSeat) has no strategy / EVs for an earlier opener.
  if (!res.evs || k < res.fromSeat) throw new Error('Thiếu EV của lời giải');
  const ev = res.evs;
  const extras = extrasOf(res);
  const chipValue = ev.chipValue;
  const freq = new Array<number>(N);
  const evAction = new Array<number>(N);
  const evFold = new Array<number>(N);
  const equity = new Array<number>(N);
  let pCalled: number[] | null = null;
  let forced = false;
  let nodeReach = 1;
  let pNode = 1;
  let vsShove: number[] | undefined;
  let breakEven = NaN;
  let villainRange: number[] | null = null;
  let responders: StudyReport['responders'] = [];
  // Seat j's range facing k's shove from a strategy table (published or unrounded): forced callers play every hand.
  const rangeOf = (src: ArrayLike<number>[], j: number): ArrayLike<number> => (res.forced[k][j] ? ALL : src[j]);
  if (node.action === 'open') {
    pCalled = new Array<number>(N);
    const ranges = Array.from({ length: n - 1 - k }, (_, i) => rangeOf(res.call[k], k + 1 + i));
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
    responders = ranges.map((range, i) => ({ pos: k + 1 + i, range: Array.from(range) }));
  } else {
    forced = !!res.forced[k][hero];
    // The opener's range at this node: shoves, and every responder between the opener and the hero folded (depends on
    // the opener's hand, as in the solver). From the unrounded strategies: a published call of 1.000 can be 0.9996.
    const between = Array.from({ length: hero - k - 1 }, (_, i) => rangeOf(ev.callRaw[k], k + 1 + i));
    const atNode = Array.from(ev.pushRaw[k], (p, h) => between.reduce((acc, range) => acc * (1 - callProb(m, h, range)), p));
    nodeReach = rangeWeight(atNode);
    // Shown and used for the equities / reach at the published precision (3 decimals, as the strategies).
    villainRange = atNode.map(round3);
    pNode = rangeWeight(villainRange);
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
  // Few bb: the first caller does not end the action at a real table, so the node is played out with any number of callers.
  const real = forced || opts.many === false ? null : shortStrategy(g, res, node), many = real && manyCallers(g, real, node);
  if (many && real) {
    for (let h = 0; h < N; h++) {
      evAction[h] = many.ev[h];
      if (g.mode === 'icm') evFold[h] = many.fold;
      freq[h] = clamp(0.5 + (many.ev[h] - evFold[h]) / chipValue / (2 * MANY_TIE_BB), 0, 1);
      equity[h] = many.equity[h];
      if (pCalled) pCalled[h] = many.called[h];
    }
    responders = responders.map(({ pos }) => ({ pos, range: res.forced[k][pos] ? Array.from(ALL) : [...real.call[k][pos]] }));
    if (villainRange) { villainRange = real.push[k].map(round3); vsShove = HAND_CLASSES.map((_, h) => vsRange(m, h, villainRange!)[1]); }
    breakEven = NaN; // one price for the whole hand does not exist with side pots and callers behind
    nodeReach = villainRange ? real.call[k].slice(k + 1, hero).reduce((a, row) => a * (1 - rangeWeight(row)), rangeWeight(villainRange)) : 1;
    pNode = real.push.slice(0, k).reduce((a, row) => a * (1 - rangeWeight(row)), nodeReach);
  }
  const expl = res.exploitabilityBySeat[k];
  const diffBb = evAction.map((a, h) => (forced ? NaN : (a - evFold[h]) / chipValue));
  const band = freq.map((f, h) => evBand(f, diffBb[h]));
  let heroChip = 1;
  if (g.mode === 'icm') {
    heroChip = extras.chip.get(hero) ?? heroChipValue(g, hero);
    extras.chip.set(hero, heroChip);
  }
  return {
    node, ...(many ? { many: true as const } : {}), ...(vsShove ? { vsShove } : {}), ...(vsShove && many && g.mode === 'chipEV' && !g.bounty ? { needShare: many.need } : {}), mode: res.mode, bounty: !!g.bounty, labels: res.labels, stacks: g.stacks.slice(), forced, freq, evAction, evFold, diffBb,
    band, shown: freq.map((f, h) => bandFreq(band[h], f)), equity, pCalled, villain: villainRange ? k : null, villainRange, responders,
    chipValue, reach: res.fromSeat > 0 ? NaN : (many ? 1 : res.reach[k]) * pNode, nodeReach, rare: nodeReach < RARE_NODE, breakEven, heroChipValue: heroChip,
    exploitability: expl, converged: expl <= res.target, iterations: res.iterations[k],
    // `bf: false` (tournament run, T-7 perf F-2): no bubble factors (the run never shows them; the matrix is most of the
    // report's cost on a big ICM table).
    bf: opts.bf === false ? [] : confrontationBfs(g, node, extras.bf === undefined ? (extras.bf = bfMatrix(g)) : extras.bf),
  };
}

// ---------------------------------------------------------------------------------------------
// Units, summaries, filters, borderline hands, comparisons (main thread)
// ---------------------------------------------------------------------------------------------

/** Prize pool in buy-ins that the ICM payoffs refer to (PKO / KO payouts are shares of the non-bounty pool). */
export const poolInBuyIns = (s: TournamentSettings): number =>
  poolBuyIns(s.fieldSize, hasBounty(s.eventType) && s.bounty ? s.bounty.share : 0);

/** A number with its sign, d decimals (lib/format.ts); re-exported. */
export { signed };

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
  // Absent, NaN (invalid / rounding noise, see heroChipValue) or ±Infinity: only the table-average bb.
  const hc = r.heroChipValue ?? NaN;
  if (!(Number.isFinite(hc) && hc > 0)) return `${head} (≈ ${signed(diffBb, 2)}bb)`;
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

const PURE = 0.995;
const NEVER = 0.005;

export function rangeSummary(r: Pick<StudyReport, 'freq' | 'diffBb'>): RangeSummary {
  let pure = 0, mixed = 0, never = 0, gain = 0;
  for (let h = 0; h < N; h++) {
    const f = r.freq[h];
    if (f >= PURE) pure++;
    else if (f > NEVER) mixed++;
    else never++;
    if (Number.isFinite(r.diffBb[h])) gain += COMBOS[h] * f * r.diffBb[h];
  }
  const w = rangeWeight(r.freq);
  return { pct: w * 100, combos: w * 1326, pure, mixed, never, evVsFold: gain / 1326 };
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

/** Shown frequency of a class in a band: the solver's mix inside the EV-tie band, else the pure action (P-1). */
const bandFreq = (band: EvBand, freq: number) => (band === 'tie' ? freq : band === 'play' ? 1 : 0);
/** Frequency shown for a class (StudyReport.shown): see bandFreq / evBand. */
export const shownFreq = (freq: number, diffBb: number): number => bandFreq(evBand(freq, diffBb), freq);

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
  for (let h = 0; h < N; h++) {
    delta.push(b[h] - a[h]);
    if (plays(a[h]) && !plays(b[h])) onlyA.push(h);
    if (!plays(a[h]) && plays(b[h])) onlyB.push(h);
  }
  return { delta, onlyA, onlyB, pctA: rangePercent(a), pctB: rangePercent(b) };
}

/**
 * Difference of two reports of a comparison, as shown (P-1: pure action outside the EV-tie band, so solver noise on
 * clear hands is not a "change"); null when a node is rare (no strategy to compare, R-1 / P-2).
 */
export function reportDiff(a: Pick<StudyReport, 'shown' | 'rare'>, b: Pick<StudyReport, 'shown' | 'rare'>): StrategyDiff | null {
  return a.rare || b.rare ? null : strategyDiff(a.shown, b.shown);
}
