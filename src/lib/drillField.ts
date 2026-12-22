// Realistic drill tables (B-59, "Stack thực tế"): the hero's short stack among field stacks drawn around the stage's
// average, often deeper than 20bb. Its own lazy chunk: the drill run loads it (DrillRun, like the satellite chunk), so
// DrillTab does not grow. The satellite scenario (drillSatellite.ts) reuses drawFieldStacks. Pure module.
//
// Approximation (covered by the drill's one disclosure): the table seats are drawn independently of the off-table field
// groups of the ICM model (icm.ts realisticField), so the chips at the table plus the field are not exactly left × A.
// Seats over 20bb take part in the solve as push/fold players; only nodes with a ≤ 20bb shover and an effective stack
// ≤ 20bb are drilled (pushFoldNodeOk).
import {
  bountyMean, DrillConfig, DrillNodeType, DrillSpot, drawBounties, drawPlayersLeft, drillPko, drillSeats, MIN_BB, nodesOf, normal, pick,
  PUSH_FOLD_MAX_BB, pushFoldNodeOk, roundTo, shuffle, spotFromStacks, toSeatOrder,
} from './drill';
import { MAX_STACK_BB } from './pushfoldMulti';
import type { StudyNode } from './study';
import type { TournamentSettings } from './tournament';

/** Deepest seat of a satellite table (bb); drawFieldStacks' default upper bound. */
export const SAT_MAX_BB = 80;

/**
 * Field stacks around `avg`: log-normal (σ 0.6, mean-preserving), clamped to [lo, hi], rounded to 0.5bb (satellite
 * tables, B-60; realistic tables, B-59).
 */
export function drawFieldStacks(n: number, avg: number, rand: () => number, lo = MIN_BB, hi = SAT_MAX_BB): number[] {
  const sigma = 0.6;
  return Array.from({ length: n }, () => Math.min(hi, Math.max(lo, roundTo(avg * Math.exp(sigma * normal(rand) - (sigma * sigma) / 2), 0.5))));
}

/** Upper bound of the non-hero seats at stage average A: min(MAX_STACK_BB, 3A). */
export const fieldMax = (A: number): number => Math.min(MAX_STACK_BB, 3 * A);

/** A stack uniform in [lo, hi] on 0.5bb steps (clamped to the range). */
const heroStack = ([lo, hi]: readonly [number, number], rand: () => number): number => Math.min(hi, Math.max(lo, roundTo(lo + rand() * (hi - lo), 0.5)));

/** Redraws per table before the fallback (hero open at the BTN). */
const FIELD_TRIES = 50;

/** A realistic table: the stacks in action order, the designated node and the hero stack range it was drawn with. */
export interface FieldDraw { stacks: number[]; node: StudyNode; heroRange: readonly [number, number] }

/** BTN and SB positions in action order (heads-up: the SB / button only). */
const btnSb = (n: number): number[] => (n === 2 ? [0] : [n - 3, n - 2]);

/**
 * A realistic table of n seats at stage average A (B-59). The node type is drawn among `types`; the hero stack is uniform
 * in `heroRange` (0.5bb steps). Open: the hero at UTG..SB, or the BTN / SB with `heroSeats` 'btnSb' (both of them are
 * then drawn in `heroRange`: two candidate nodes per solve). Call: the hero after the first seat, facing a designated
 * earlier shover redrawn in [MIN_BB, PUSH_FOLD_MAX_BB]. The other seats: drawFieldStacks in [MIN_BB, min(100, 3A)], no
 * 20bb cap. A draw pushFoldNodeOk rejects is redrawn up to FIELD_TRIES times, then the hero opens from the BTN (always
 * passes: the hero is ≤ 20bb and the BTN is never an early seat).
 */
export function fieldDraw(
  n: number, A: number, types: readonly DrillNodeType[], heroRange: readonly [number, number], rand: () => number, heroSeats: 'any' | 'btnSb' = 'any',
): FieldDraw {
  const type = pick(types, rand);
  for (let t = 0; t <= FIELD_TRIES; t++) {
    const last = t === FIELD_TRIES;
    let hero: number;
    if (last) hero = btnSb(n)[0];
    else if (type === 'open') hero = heroSeats === 'btnSb' ? pick(btnSb(n), rand) : Math.floor(rand() * (n - 1));
    else hero = 1 + Math.floor(rand() * (n - 1));
    const others = drawFieldStacks(n - 1, A, rand, MIN_BB, fieldMax(A));
    const stacks = [...others.slice(0, hero), heroStack(heroRange, rand), ...others.slice(hero)];
    if (heroSeats === 'btnSb') for (const p of btnSb(n)) if (p !== hero) stacks[p] = heroStack(heroRange, rand);
    let node: StudyNode = { action: 'open', hero, opener: hero };
    if (type === 'call' && !last) {
      const k = Math.floor(rand() * hero);
      stacks[k] = roundTo(MIN_BB + rand() * (PUSH_FOLD_MAX_BB - MIN_BB), 0.5);
      node = { action: 'call', hero, opener: k };
    }
    if (last || pushFoldNodeOk(stacks, node)) return { stacks, node, heroRange };
  }
  throw new Error('fieldDraw: unreachable');
}

const sameNode = (a: StudyNode, b: StudyNode) => a.action === b.action && a.hero === b.hero && a.opener === b.opener;

/**
 * Candidates of a realistic table: the designated node first, then the hero's other nodes, then every other node whose
 * hero stack is in the draw's hero range (QA DRILL-1 T-1 / P-2: the config promises "Stack của bạn từ … đến … bb", so a
 * deeper field seat is never the drilled hero; fewer hands per solve, the buffer solves more spots), all of the
 * designated node's type, passing pushFoldNodeOk, each group shuffled. With `heroSeats` 'btnSb' only BTN / SB nodes are
 * candidates.
 */
export function fieldCandidates(d: FieldDraw, rand: () => number, heroSeats: 'any' | 'btnSb' = 'any'): StudyNode[] {
  const n = d.stacks.length;
  const seats = btnSb(n);
  const [lo, hi] = d.heroRange;
  const inRange = (x: StudyNode) => d.stacks[x.hero] >= lo && d.stacks[x.hero] <= hi;
  const all = nodesOf(n, d.node.action).filter((x) => !sameNode(x, d.node) && inRange(x) && pushFoldNodeOk(d.stacks, x) && (heroSeats === 'any' || seats.includes(x.hero)));
  return [d.node, ...shuffle(all.filter((x) => x.hero === d.node.hero), rand), ...shuffle(all.filter((x) => x.hero !== d.node.hero), rand)];
}

/**
 * A realistic-table spot (satelliteSpot's pattern, through spotFromStacks). `stage`: the drill stage settings
 * (drillStageSettings). Players left: drawPlayersLeft, or at the final table with `c.ftBubble` min(field, table + 1);
 * average: the stage's; bounties around bountyMean when PKO is on.
 */
export function fieldSpot(base: TournamentSettings, c: DrillConfig, stage: TournamentSettings, rand: () => number = Math.random): DrillSpot {
  const left = c.stage === 'finalTable' && c.ftBubble ? Math.min(stage.fieldSize, c.tableSize + 1) : drawPlayersLeft(stage, c.stage, rand);
  const n = drillSeats(left, c);
  const heroSeats = c.heroSeats ?? 'any';
  const draw = fieldDraw(n, stage.avgStackBb, c.nodes, [c.minBb, c.maxBb], rand, heroSeats);
  const bySeat = toSeatOrder(draw.stacks);
  const bounties = drillPko(c) ? drawBounties(bySeat, bountyMean(stage.fieldSize, left, stage.bounty?.progressive ?? 0), rand) : undefined;
  return spotFromStacks(base, c, bySeat, left, bounties, () => ({ nodeType: draw.node.action, candidates: fieldCandidates(draw, rand, heroSeats) }));
}
