// Satellite bubble scenario (B-60): random-stack bubble spots of a satellite event built around the hero's situation.
// Its own lazy chunk: the drill run loads it only for a satellite event (not in DrillTab, whose lib/drill.ts is shared
// with the panels, nor in DrillRun). Pure module.
import {
  DrillConfig, DrillNodeType, DrillSetupError, DrillSpot, drillMode, drillSeats, drillSettings, drillStageSettings,
  generateSpot, MIN_BB, nodesOf, normal, OPEN_SHOVE_MAX_BB, pick, PUSH_FOLD_MAX_BB, pushFoldNodeOk, roundTo, satelliteScenario, shuffle,
} from './drill';
import { gameFromSettings, positionLabels, seatOrder } from './pushfoldMulti';
import { poolInBuyIns, StudyNode } from './study';
import { paidCount, TournamentSettings } from './tournament';

/**
 * A random-table drill spot (the run's generator): the satellite scenario when it applies (satelliteScenario), else
 * drill.ts generateSpot.
 */
export function generateDrillSpot(base: TournamentSettings, c: DrillConfig, rand: () => number = Math.random): DrillSpot {
  const stage = drillStageSettings(base, c);
  return satelliteScenario(stage, c) ? satelliteSpot(base, c, stage, rand) : generateSpot(base, c, rand);
}

/**
 * Players left of a satellite bubble spot with S seats: S + 1 half of the time, else uniform on S + 2 … S + max(2,
 * round(0.3·S)), clamped to the field.
 */
export function satPlayersLeft(s: TournamentSettings, rand: () => number): number {
  const S = paidCount(s);
  if (rand() < 0.5) return Math.min(s.fieldSize, S + 1);
  const hi = Math.min(s.fieldSize, S + Math.max(2, Math.round(0.3 * S)));
  return Math.min(hi, S + 2 + Math.floor(rand() * (hi - S - 1)));
}

/** Deepest seat of a satellite table (bb). */
export const SAT_MAX_BB = 80;

/**
 * Field stacks around `avg`: log-normal (σ 0.6, mean-preserving), clamped to [lo, hi], rounded to 0.5bb (satellite
 * tables; B-59 reuses it).
 */
export function drawFieldStacks(n: number, avg: number, rand: () => number, lo = MIN_BB, hi = SAT_MAX_BB): number[] {
  const sigma = 0.6;
  return Array.from({ length: n }, () => Math.min(hi, Math.max(lo, roundTo(avg * Math.exp(sigma * normal(rand) - (sigma * sigma) / 2), 0.5))));
}

export type SatBucket = 'safe' | 'avg' | 'short';
/** Hero buckets: weight and stack range (× the stage average A; safe capped at SAT_MAX_BB, short at least MIN_BB). */
export const SAT_BUCKETS: Record<SatBucket, { w: number; lo: number; hi: number }> = {
  safe: { w: 0.35, lo: 1.3, hi: 3 }, avg: { w: 0.35, lo: 0.7, hi: 1.3 }, short: { w: 0.3, lo: 0.15, hi: 0.5 },
};
/** The stack range (bb) of a bucket at stage average A. */
export function satRange(b: SatBucket, A: number): [number, number] {
  const r = SAT_BUCKETS[b];
  return [Math.max(MIN_BB, r.lo * A), Math.min(SAT_MAX_BB, r.hi * A)];
}
const uniform = (lo: number, hi: number, rand: () => number) => lo + rand() * (hi - lo);

/** One satellite table: the hero's bucket, the stacks (action order) and the designated node. */
export interface SatDraw { bucket: SatBucket; stacks: number[]; node: StudyNode }

/** Tries per bucket before the short-bucket fallback. */
const SAT_TRIES = 50;

/**
 * A satellite table of n seats at stage average A (B-60 AC 2–3): the hero bucket (safe 35% / average 35% / short 30%),
 * the node type among `types`, the hero position (open: UTG..SB, safe: BTN / SB only; call: after the first), the other
 * seats from drawFieldStacks, and for a call a designated earlier shover (safe hero: 50% medium 0.5·A..20, 50% tiny
 * MIN_BB..0.3·A; else MIN_BB..20). A safe table has at least 2 seats ≤ 0.35·A; an open by a hero over 20bb has every seat
 * behind ≤ 20bb. A draw the node rule (pushFoldNodeOk) rejects is redrawn in the same bucket (≤ SAT_TRIES), then the
 * short bucket with an open hero at UTG–CO capped at OPEN_SHOVE_MAX_BB, which always passes.
 */
export function satelliteDraw(n: number, A: number, types: readonly DrillNodeType[], rand: () => number): SatDraw {
  const x = rand();
  const drawn: SatBucket = x < SAT_BUCKETS.safe.w ? 'safe' : x < SAT_BUCKETS.safe.w + SAT_BUCKETS.avg.w ? 'avg' : 'short';
  const type = pick(types, rand);
  for (let t = 0; t <= SAT_TRIES; t++) {
    const last = t === SAT_TRIES;
    const bucket: SatBucket = last ? 'short' : drawn;
    const safe = bucket === 'safe';
    let hs = roundTo(uniform(...satRange(bucket, A), rand), 0.5);
    let hero: number;
    if (type === 'open') hero = safe ? (n === 2 ? 0 : pick([n - 3, n - 2], rand)) : Math.floor(rand() * (n - 1));
    else hero = 1 + Math.floor(rand() * (n - 1));
    if (last && type === 'open' && hero < n - 3) hs = Math.min(hs, OPEN_SHOVE_MAX_BB);
    const others = drawFieldStacks(n - 1, A, rand);
    const stacks = [...others.slice(0, hero), hs, ...others.slice(hero)];
    let node: StudyNode = { action: 'open', hero, opener: hero };
    if (type === 'call') {
      const k = Math.floor(rand() * hero);
      const tiny = safe && rand() < 0.5;
      stacks[k] = roundTo(safe ? (tiny ? uniform(MIN_BB, 0.3 * A, rand) : uniform(Math.min(0.5 * A, PUSH_FOLD_MAX_BB), PUSH_FOLD_MAX_BB, rand)) : uniform(MIN_BB, PUSH_FOLD_MAX_BB, rand), 0.5);
      node = { action: 'call', hero, opener: k };
    }
    if (safe) {
      // At least 2 short stacks at the table (≤ 0.35·A): the other seats are made short until there are 2.
      const short = (v: number) => v <= 0.35 * A;
      const free = shuffle(stacks.map((_, i) => i).filter((i) => i !== hero && i !== node.opener), rand);
      let have = stacks.filter((v, i) => i !== hero && short(v)).length;
      for (const i of free) {
        if (have >= 2) break;
        // Rounded down to 0.5bb so it stays ≤ 0.35·A.
        if (!short(stacks[i])) { stacks[i] = Math.max(MIN_BB, Math.floor(uniform(MIN_BB, 0.35 * A, rand) * 2) / 2); have++; }
      }
    }
    if (type === 'open' && hs > PUSH_FOLD_MAX_BB) {
      for (let i = hero + 1; i < n; i++) if (stacks[i] > PUSH_FOLD_MAX_BB) stacks[i] = roundTo(uniform(MIN_BB, PUSH_FOLD_MAX_BB, rand), 0.5);
    }
    if (pushFoldNodeOk(stacks, node)) return { bucket, stacks, node };
  }
  throw new Error('satelliteDraw: unreachable'); // the last (short) try always passes
}

/** The satellite scenario's spot (generateSpot): satelliteDraw on the drill table, designated node first. */
export function satelliteSpot(base: TournamentSettings, c: DrillConfig, stage: TournamentSettings, rand: () => number): DrillSpot {
  const left = satPlayersLeft(stage, rand);
  const n = drillSeats(left, c);
  const { stacks, node } = satelliteDraw(n, stage.avgStackBb, c.nodes, rand);
  // drillSettings takes the stacks by seat (button = seat 1).
  const bySeat = new Array<number>(n);
  seatOrder(n, 0).forEach((seat, p) => { bySeat[seat] = stacks[p]; });
  const settings = drillSettings(base, c, bySeat, undefined, left);
  const sg = gameFromSettings(settings, { mode: drillMode(c), stackSource: 'settings', uniformBb: stacks[0], pko: false });
  if (sg.errors.length) throw new DrillSetupError(sg.errors[0]);
  const same = (x: StudyNode) => x.action === node.action && x.opener === node.opener;
  const rest = c.nodes.flatMap((t) => nodesOf(n, t)).filter((x) => x.hero === node.hero && !same(x) && pushFoldNodeOk(stacks, x));
  return {
    settings, game: sg.game, stage: c.stage, nodeType: node.action, candidates: [node, ...shuffle(rest, rand)],
    labels: positionLabels(n), pool: poolInBuyIns(settings), sat: paidCount(settings),
  };
}

