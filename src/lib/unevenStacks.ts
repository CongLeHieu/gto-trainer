// Exercise "Stack lệch" (BACKLOG B-48b, docs/TRAINER.md §6.3): a preflop-drill preset at a table drawn for every hand, each seat with its
// own stack and, in a PKO / KO, its own bounty. Graded on the sub-game solved at those stacks (PREFLOP.md §12), so a short stack behind, a
// hero who covers, and a re-shove from 10–14bb count as they do at a real table. Pure module.
import { drawBounties, normal, pick, roundTo } from './drill';
import { CALL_LOW_CAP_BB, dealable, JAM_DEALT_MAX, nodeInTree, nodesOfKind, PFD_STACKS, realOptions, type PfdConfig, type PfdModel, type PfdScore, type PfdUnit } from './drillPreflop';
import { isCallKind, isCallVsJam, nodeDepth, preflopGameFromSettings, PreflopNode, PreflopNodeKind, responderOf, villainOf, type PreflopReport } from './preflopStudy';
import { HAND_CLASSES } from './hands';
import { preflopSizes, type PfAction } from './preflop';
import { seatOrder } from './chips';
import { PF_ICM_FULL_CHAIN_MAX } from './preflopIcm';
import { bountyMean, hasBounty, TournamentSettings } from './tournament';

/** Stacks of a dealt table, bb; the average is the settings', kept in the range where people have both a raise and an all-in. */
export const UNEVEN_MIN = 4, UNEVEN_MAX = 80;
const AVG_MIN = 18, AVG_MAX = 30;
/** Log-normal spread of the stacks at a table: about one seat in six has less than 0.55 of the average, one in six more than 1.6; near the money and later there are more short stacks. */
const SPREAD = 0.55, LATE_SPREAD = 0.68;
const spreadOf = (s: TournamentSettings): number => (s.playersLeft <= 1.25 * s.payouts.length ? LATE_SPREAD : SPREAD);
/** The chips the hero can lose at a dealt decision: shorter is the push/fold drill's. */
const MIN_DEPTH = 10, MAX_DEPTH = 60;
/** Somebody in the hand has at least this many times the chips of somebody else who matters: else the table is an even one. */
const MIN_RATIO = 1.5;
/** An open all-in people really make (the push/fold drill's limits for the late seats). */
const OPEN_JAM_MAX = 15;

const KINDS: readonly PreflopNodeKind[] = ['rfi', 'vsRaise', 'vsJam', 'vs3bet', 'vs3betJam', 'vsCall', 'vsLimp'];
const WEIGHT: Partial<Record<PreflopNodeKind, number>> = { rfi: 5, vsRaise: 6, vsJam: 4, vs3bet: 1, vs3betJam: 3, vsCall: 1, vsLimp: 1 };

export const unevenConfig = (model: PfdModel): PfdConfig => ({ kinds: KINDS.slice(), stacks: PFD_STACKS.slice(), model, hardShare: 0.85, uneven: true });

/** The settings of a table with these stacks (action order, UTG first); the field keeps an average near the table's. */
export function unevenSettings(s: TournamentSettings, stacks: readonly number[], bounties?: readonly number[]): TournamentSettings {
  const n = stacks.length, order = seatOrder(n, 0), bySeat = (xs: readonly number[]) => { const out = new Array<number>(n); order.forEach((seat, p) => { out[seat] = xs[p]; }); return out; };
  const { bounties: _, ...rest } = s;
  return {
    ...rest, stacks: bySeat(stacks), buttonSeat: 1, heroSeat: 1, avgStackBb: s.playersLeft <= n ? stacks.reduce((a, x) => a + x, 0) / n : Math.min(AVG_MAX, Math.max(AVG_MIN, s.avgStackBb)),
    ...(bounties && hasBounty(s.eventType) ? { bounties: bySeat(bounties) } : {}),
  };
}

/** Seats at the table: fewer than its size once the players left no longer fill it. */
export const unevenSeats = (s: Pick<TournamentSettings, 'tableSize' | 'playersLeft'>): number => Math.max(2, Math.min(s.tableSize, s.playersLeft));

/** A table: log-normal stacks around the average and, in a PKO / KO, bounties that are bigger on the bigger stacks. */
export function drawUneven(s: TournamentSettings, rand: () => number): TournamentSettings {
  const n = unevenSeats(s), spread = spreadOf(s), avg = Math.min(AVG_MAX, Math.max(AVG_MIN, s.avgStackBb));
  const stacks = Array.from({ length: n }, () => Math.min(UNEVEN_MAX, Math.max(UNEVEN_MIN, roundTo(avg * Math.exp(spread * normal(rand) - (spread * spread) / 2), 0.5))));
  return unevenSettings(s, stacks, hasBounty(s.eventType) && s.bounty ? drawBounties(stacks, bountyMean(s.fieldSize, s.playersLeft, s.bounty.progressive), rand) : undefined);
}

/** The grid stack nearest to a depth: the group the decision is filed under. */
export const nearestStack = (bb: number): number => PFD_STACKS.reduce((a, b) => (Math.abs(b - bb) < Math.abs(a - bb) ? b : a));

/** The seats behind the hero still have to act (after a 3-bet of somebody else they have folded). */
const behindActs = (kind: PreflopNodeKind): boolean => kind === 'rfi' || kind === 'vsRaise' || kind === 'vsJam';

/** The stacks that bear on the node: the players in it and the seats still to act behind the hero. */
function mattering(stacks: readonly number[], node: PreflopNode): number[] {
  return stacks.filter((_, p) => p === node.hero || p === node.opener || p === responderOf(node) || p === node.caller || (p > node.hero && behindActs(node.kind)));
}

/** The decisions of a table worth asking about. `late`: only openers whose later seats are solved under the same payoffs (ICM). */
export function unevenUnits(s: TournamentSettings, kinds: readonly PreflopNodeKind[], late: boolean): PfdUnit[] {
  const game = preflopGameFromSettings(s, 0, true), { n } = game, stacks = game.stacks!, out: PfdUnit[] = [];
  for (let k = late ? Math.max(0, n - 2 - PF_ICM_FULL_CHAIN_MAX) : 0; k < n - 1; k++) {
    const sizes = preflopSizes(game, k);
    for (const kind of kinds) {
      for (const node of nodesOfKind(n, kind)) {
        if (node.opener !== k || !realOptions(n, node) || !nodeInTree(game, node, sizes)) continue;
        const depth = nodeDepth(game, node), near = mattering(stacks, node);
        if (stacks[node.hero] < MIN_DEPTH || depth > Math.min(MAX_DEPTH, JAM_DEALT_MAX[kind] ?? Infinity)) continue;
        // A short stack's shove is a normal call for a deep hero; any other pot needs chips to play for.
        if (kind === 'vsJam' ? stacks[k] > OPEN_JAM_MAX : depth < MIN_DEPTH) continue;
        if (Math.max(...near) < MIN_RATIO * Math.min(...near)) continue;
        out.push({ stackBb: game.stackBb, heroBb: stacks[node.hero], node, key: `${kind}:${k}:${isCallKind(kind) ? `${node.caller}:` : ''}${responderOf(node)}` });
      }
    }
  }
  return out;
}

/** A re-shove from a stack this short is what people meet most and the even-stack drill never asks: three times as likely. */
const SHORT_BB = 14, SHORT_WEIGHT = 3;

/** The next question at a table: the kind by WEIGHT, then any of its decisions. */
export function pickUneven(units: readonly PfdUnit[], rand: () => number): PfdUnit | null {
  const kinds = [...new Set(units.map((u) => u.node.kind))];
  if (!kinds.length) return null;
  const kind = pick(kinds.flatMap((k) => Array<PreflopNodeKind>(WEIGHT[k] ?? 1).fill(k)), rand);
  return pick(units.filter((u) => u.node.kind === kind).flatMap((u) => Array<PfdUnit>(kind === 'vsRaise' && u.heroBb! <= SHORT_BB ? SHORT_WEIGHT : 1).fill(u)), rand);
}

/** Questions asked from one solved table: each has other cards and mostly another seat, and the solve takes seconds. */
export const PER_TABLE = 3;
/** Tables tried before the exercise says that it finds nothing. */
export const TABLES = 12;

/** Facing an all-in the hero covers: calling wins the villain's bounty as often as it wins the pot. */
const winsBounty = (r: PreflopReport, covers: (p: number) => boolean): boolean => isCallVsJam(r.node.kind) && r.equityVsOpener !== null && covers(villainOf(r.node));

/**
 * The report with the villain's bounty (`bb`) in the calls of his all-in: equity × bounty on top of the chip (or ICM) answer, against the
 * range he shoves for chips. The preflop solver has bounties too, but it values a pot that goes on after the flop by an estimate that
 * overdoes them (the BTN opens every hand, PREFLOP.md §12), and that spreads to every range of the sub-game: not for grading.
 */
export function withBounty(r: PreflopReport, covers: (p: number) => boolean, bb: number): PreflopReport {
  if (!winsBounty(r, covers)) return r;
  const eq = r.equityVsOpener!, evVsFold = r.evVsFold.map((e, a) => (r.actions[a] === 'fold' ? e : e.map((x, h) => x + (Number.isFinite(eq[h]) ? eq[h] * bb : 0))));
  // The all-in over the shove keeps its place behind or before the call: both win the same bounty.
  const fold = r.actions.indexOf('fold'), top = (h: number) => evVsFold.reduce((t, e, i) => (e[h] > evVsFold[t][h] ? i : t), 0);
  const best = r.best.map((b, h) => (b !== fold && evVsFold[b][h] > 0 ? b : top(h))), freq = r.freq.map((_, a) => best.map((b) => +(b === a)));
  const reach = (h: number) => r.reach?.[h] ?? 1, all = HAND_CLASSES.reduce((t, c, h) => t + c.combos.length * reach(h), 0);
  const summary = r.summary.map((x, a) => { const combos = HAND_CLASSES.reduce((t, c, h) => t + c.combos.length * reach(h) * freq[a][h], 0); return { ...x, combos, pct: all > 0 ? (combos / all) * 100 : 0 }; });
  return { ...r, evVsFold, best, freq, summary, mixed: 0, bestDeep: undefined };
}

/** Somebody still in the hand, or to act behind the hero, of whom `is` holds. */
const someoneIn = ({ node, labels }: PreflopReport, is: (p: number) => boolean): boolean =>
  labels.some((_, p) => p !== node.hero && is(p) && (p === villainOf(node) || p === node.caller || (p > node.hero && behindActs(node.kind))));

/** In a pot still to be played the bounties are not counted: `covers` says whether the hero could win one from this player. */
export const bountyOpen = (r: PreflopReport, covers: (p: number) => boolean): boolean => !isCallVsJam(r.node.kind) && someoneIn(r, covers);

/**
 * In a PKO / KO somebody in the hand covers the hero and plays for his bounty, which the villains' ranges leave out: he calls an all-in wider,
 * or has shoved wider himself.
 */
export const heroHunted = (r: PreflopReport, covered: (p: number) => boolean): boolean => (isCallVsJam(r.node.kind) ? covered(villainOf(r.node)) : r.actions.includes('allin') && someoneIn(r, covered));

/**
 * How far the best other answer must trail a fold, in bb, for the fold to stand with the bounties counted. Measured against the solver with
 * bounties, which itself plays too loose after an open (qa/scripts/uneven-foldband.mts): beyond these it folds at least nine hands in ten.
 */
const CLEAR_RFI_BB = 0.25, CLEAR_FOLD_BB = 0.6, CLEAR_ICM_BB = 0.1;
/** A call of a shove that loses less than this in chips: right once the shover plays for the hero's bounty. */
const THIN_CALL_BB = 0.6;
const bountyReach = (r: PreflopReport, icm: boolean): number => (icm ? CLEAR_ICM_BB : r.node.kind === 'rfi' ? CLEAR_RFI_BB : CLEAR_FOLD_BB);
/** Chips fold this hand by so much that a bounty to win does not change it. */
function clearFold(r: PreflopReport, h: number, icm: boolean): boolean {
  const f = r.actions.indexOf('fold');
  return r.best[h] === f && -Math.max(...r.evVsFold.filter((_, i) => i !== f).map((e) => e[h])) >= bountyReach(r, icm);
}

/** The hands to deal at a node. Where the bounties are not counted (`open`) no hand that chips fold by little: with a bounty to win, playing it can be right. */
export const unevenClasses = (r: PreflopReport, open: boolean, icm = false): number[] =>
  r.best.flatMap((b, h) => (dealable(r, h) && (!open || r.actions[b] !== 'fold' || clearFold(r, h, icm)) ? [h] : []));

/** Share of clear folds dealt where a bounty is open: without it the close folds left out would make playing almost always right. */
const FOLD_SHARE = 0.35;
/** The hands one question is drawn from (`classes`: unevenClasses). */
export function unevenSide(r: PreflopReport, classes: readonly number[], open: boolean, rand: () => number): readonly number[] {
  const folds = open ? classes.filter((h) => r.actions[r.best[h]] === 'fold') : [];
  return folds.length && folds.length < classes.length ? (rand() < FOLD_SHARE ? folds : classes.filter((h) => !folds.includes(h))) : classes;
}

/** What the bounties leave uncertain at a node. */
export interface BountyDoubt { /** See bountyOpen. */ open: boolean; /** See heroHunted. */ hunted: boolean; icm: boolean; /** The answer without the bounty, where one was added. */ chip: PreflopReport | null }
/**
 * An Inaccuracy at most, where the answer trails by no more than a bounty can turn: one bolder than the chips' best with a bounty to win that is not
 * counted; passing on a thin all-in when somebody who covers the hero would call for his bounty; a thin call of a shove from such a player. Also
 * folding a call that only the bounty makes, with players behind who may come in too. In ICM a bounty turns only differences that are an Inaccuracy anyway.
 */
export function softBounty(score: PfdScore, r: PreflopReport, h: number, d: BountyDoubt): PfdScore {
  const chosen = r.actions[score.chosen], best = r.actions[score.best], near = score.lossBb < (isCallVsJam(r.node.kind) ? THIN_CALL_BB : bountyReach(r, d.icm));
  const bolder = d.open && near && RANK[chosen] > RANK[best];
  const thin = d.hunted && near && (isCallVsJam(r.node.kind) ? chosen === 'call' && best === 'fold' : best === 'allin');
  const crowded = chosen === 'fold' && r.node.kind === 'vsJam' && r.node.hero < r.labels.length - 1 && bountyTurned(r, d.chip, h);
  if (!(bolder || thin || crowded) || score.lossBb <= CALL_LOW_CAP_BB) return score;
  return { ...score, lossBb: CALL_LOW_CAP_BB, losses: score.losses.map((x, i) => (i === score.chosen ? CALL_LOW_CAP_BB : x)), grade: 'inaccuracy', soft: true, bounty: true };
}
const RANK: Record<PfAction, number> = { fold: 0, call: 1, raise: 2, allin: 3 };

/** One action for (almost) every hand, or a shove nobody folds to: known before the cards. */
const ONE_ANSWER_PCT = 97;
export const oneAnswer = (r: PreflopReport): boolean => r.summary.some((x) => x.pct > ONE_ANSWER_PCT || (x.action === 'fold' && isCallVsJam(r.node.kind) && x.pct < 100 - ONE_ANSWER_PCT));

/** A hand that chips alone fold to this all-in and the bounty makes a call. */
export const bountyTurned = (r: PreflopReport, chip: PreflopReport | null, h: number): boolean =>
  !!chip && chip.actions[chip.best[h]] === 'fold' && r.actions[r.best[h]] !== 'fold';
