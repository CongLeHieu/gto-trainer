// Exercise "Stack lệch" (BACKLOG B-48b, docs/TRAINER.md §6.3): a preflop-drill preset at a table drawn for every hand, each seat with its
// own stack and, in a PKO / KO, its own bounty. Graded on the sub-game solved at those stacks (PREFLOP.md §12), so a short stack behind, a
// hero who covers, and a re-shove from 10–14bb count as they do at a real table. Pure module.
import { drawBounties, normal, pick, roundTo } from './drill';
import { CALL_LOW_CAP_BB, dealable, JAM_DEALT_MAX, nodeInTree, nodesOfKind, PFD_STACKS, realOptions, type PfdConfig, type PfdModel, type PfdScore, type PfdUnit } from './drillPreflop';
import { isCallKind, isCallVsJam, isLimpKind, nodeDepth, preflopGameFromSettings, PreflopNode, PreflopNodeKind, responderOf, villainOf, type PreflopReport } from './preflopStudy';
import { HAND_CLASSES } from './hands';
import { preflopSizes, type PfAction, type PreflopOpenerResult } from './preflop';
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

/** The bounty of the player behind the all-in the hero faces, when he can win it (`covers`), else 0; `paid`: what each seat's bounty is worth, in the unit of the EVs. */
export const bountyToCall = (r: Pick<PreflopReport, 'node'>, covers: (p: number) => boolean, paid: readonly number[]): number => (isCallVsJam(r.node.kind) && covers(villainOf(r.node)) ? paid[villainOf(r.node)] : 0);

/** The bounties the hero could win in a pot that is still played: somebody in the hand, or to act behind him, whom he covers. 0 when there is none, and facing an all-in. */
export const bountyOpen = ({ node, labels }: Pick<PreflopReport, 'node' | 'labels'>, covers: (p: number) => boolean, paid: readonly number[]): number =>
  (isCallVsJam(node.kind) ? 0 : Math.max(0, ...labels.map((_, p) => (p !== node.hero && covers(p) && (p === villainOf(node) || p === node.caller || (p > node.hero && behindActs(node.kind))) ? paid[p] : 0))));

/**
 * How far off the value of a bounty won after the flop may be, as a share of the bounty: our estimate counts at most half of what the postflop solver measures, so that
 * the opens come out as published ones do (preflop.ts BOUNTY_COUNTS), and it still calls more than those do from the SB. About 0.5bb for a starting bounty at 25bb.
 */
const BOUNTY_DOUBT = 0.1;
/** A flat with players behind that leads the fold by less than this is not dealt, in any event. */
const THIN_FLAT_BB = 0.25;
/**
 * The hands to deal at a node. Not a thin flat of an open outside the BB, nor one that leads the fold by less than the doubt about the bounties he can win (`open`:
 * bountyOpen): with players behind our ranges flat wider than published ones (BACKLOG B-134), and that hand would be taught as a call. The BB closes the betting: there they agree.
 */
export function unevenClasses(r: PreflopReport, open = 0): number[] {
  const thin = Math.max(THIN_FLAT_BB, BOUNTY_DOUBT * open), flat = r.node.kind === 'vsRaise' && r.node.hero < r.labels.length - 1, fold = r.actions.indexOf('fold');
  return r.best.flatMap((b, h) => (dealable(r, h) && !(flat && r.actions[b] === 'call' && r.evVsFold[b][h] - r.evVsFold[fold][h] < thin) ? [h] : []));
}

/** An Inaccuracy at most where the answer trails by less than that: between playing on and folding a thin hand a real table can go either way. */
export function softBounty(score: PfdScore, r: Pick<PreflopReport, 'actions'>, open: number): PfdScore {
  const chosen = r.actions[score.chosen], best = r.actions[score.best];
  if (!(score.lossBb < BOUNTY_DOUBT * open) || (chosen !== 'fold' && best !== 'fold') || score.lossBb <= CALL_LOW_CAP_BB) return score;
  return { ...soften(score), bounty: true };
}

/** Facing an open in the SB a fold is no clear mistake while the call leads by less than this (bb): the model calls there far more than published ranges (B-134). */
const SB_CALL_DOUBT_BB = 1, BB_CALL_DOUBT_BB = 0.5;
/**
 * Three places where our ranges at unequal stacks are known to be off cost an Inaccuracy at most (QA B-129, second look): the small raise where the solution shoves, when it
 * still beats folding (the model shoves more than players and hardly knows the answers to that raise), the fold of a thin call in the SB, and a thin call in the BB behind a caller.
 */
export function softUneven(score: PfdScore, r: Pick<PreflopReport, 'actions' | 'evVsFold' | 'node' | 'labels'>, cls: number): PfdScore {
  const chosen = r.actions[score.chosen], best = r.actions[score.best];
  const raised = chosen === 'raise' && best === 'allin' && r.evVsFold[score.chosen][cls] > 0;
  const folded = chosen === 'fold' && best === 'call' && r.node.kind === 'vsRaise' && r.labels.length > 2 && r.node.hero === r.labels.length - 2 && score.lossBb < SB_CALL_DOUBT_BB;
  // the BB gets about 5 to 1 after a caller and the model still folds two hands in three
  const cheap = chosen === 'call' && best === 'fold' && r.node.kind === 'vsCall' && r.node.hero === r.labels.length - 1 && score.lossBb < BB_CALL_DOUBT_BB;
  return (raised || folded || cheap) && score.lossBb > CALL_LOW_CAP_BB ? soften(score) : score;
}
const soften = (score: PfdScore): PfdScore => ({ ...score, lossBb: CALL_LOW_CAP_BB, losses: score.losses.map((x, i) => (i === score.chosen ? CALL_LOW_CAP_BB : x)), grade: 'inaccuracy', soft: true });

/**
 * Facing a small raise that the opener makes with a small part of the hands he plays (he shoves the rest): at a real table that raise has more hands in it, so the answers
 * against the solution's few are not asked (QA B-129 R-2), nor is his own next decision after that raise.
 */
const RARE_OPEN = 1 / 3;
export function rareOpen(res: PreflopOpenerResult, node: PreflopNode): boolean {
  if (node.kind === 'rfi' || isLimpKind(node.kind) || isCallVsJam(node.kind)) return false;
  const { actions, freq } = res.open, share = (a: PfAction) => { const f = freq[actions.indexOf(a)]; return f ? HAND_CLASSES.reduce((t, c, h) => t + c.combos.length * f[h], 0) : 0; };
  return share('raise') < RARE_OPEN * (share('raise') + share('allin'));
}

/** One action for (almost) every hand, or a shove nobody folds to: known before the cards. */
const ONE_ANSWER_PCT = 97;
export const oneAnswer = (r: PreflopReport): boolean => r.summary.some((x) => x.pct > ONE_ANSWER_PCT || (x.action === 'fold' && isCallVsJam(r.node.kind) && x.pct < 100 - ONE_ANSWER_PCT));

/** A call of an all-in that only the villain's bounty (`bb`: bountyToCall) makes: without it the hand folds to the same range. */
export function bountyTurned(r: PreflopReport, bb: number, h: number): boolean {
  const call = r.actions.indexOf('call');
  return bb > 0 && r.best[h] === call && r.equityVsOpener !== null && r.evVsFold[call][h] - bb * r.equityVsOpener[h] < 0;
}
