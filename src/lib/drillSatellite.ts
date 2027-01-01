// Satellite bubble scenario (B-60): random-stack bubble spots of a satellite event built around the hero's situation.
// Its own lazy chunk: the drill run loads it only for a satellite event (not in DrillTab, whose lib/drill.ts is shared
// with the panels, nor in DrillRun). Pure module.
import {
  DrillConfig, DrillNodeType, DrillSpot, drillStageSettings, generateSpot, MIN_BB, nodesOf, OPEN_SHOVE_MAX_BB, pick,
  PUSH_FOLD_MAX_BB, pushFoldNodeOk, roundTo, SAT_SAFE_AVG, satelliteScenario, satSeats, shuffle, spotFromStacks, toSeatOrder,
} from './drill';
import { drawFieldStacks, SAT_MAX_BB } from './drillField';
import { StudyNode } from './study';
import { paidCount, TournamentSettings } from './tournament';

/**
 * A random-table drill spot: the satellite scenario when it applies (satelliteScenario), else drill.ts generateSpot.
 * Tests and benchmarks only: the drill run dispatches itself (it has the stage settings already) and calls satelliteSpot.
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

// drawFieldStacks and SAT_MAX_BB moved to drillField.ts (B-59 reuses them); re-exported.
export { drawFieldStacks, SAT_MAX_BB };

export type SatBucket = 'safe' | 'avg' | 'short';
/** Hero buckets: weight and stack range (× the stage average A; safe capped at SAT_MAX_BB, short at least MIN_BB). */
export const SAT_BUCKETS: Record<SatBucket, { w: number; lo: number; hi: number }> = {
  safe: { w: 0.35, lo: SAT_SAFE_AVG, hi: 3 }, avg: { w: 0.35, lo: 0.7, hi: SAT_SAFE_AVG }, short: { w: 0.3, lo: 0.15, hi: 0.5 },
};
/**
 * "Safe vs medium shover" (QA B-58 P-1): the hero 1.0–1.3·A and the deepest seat at the table, safe by his rank above
 * the short stacks rather than by size, facing a shover of 0.55–0.75 × his stack (≤ PUSH_FOLD_MAX_BB) that can cripple him: the fold-AA lesson. (A safe
 * 54–80bb hero vs a 14–18bb shover rightly calls AA: a loss still leaves 35+bb.)
 */
export const SAT_MEDIUM = { lo: 1.0, hi: SAT_SAFE_AVG, shoverLo: 0.55, shoverHi: 0.75 };
/** [lo, hi] clamped to [MIN_BB, SAT_MAX_BB] and never inverted (QA B-58 R-7: any stage average A). */
function span(lo: number, hi: number): [number, number] {
  const h = Math.min(SAT_MAX_BB, Math.max(MIN_BB, hi));
  return [Math.min(h, Math.max(MIN_BB, lo)), h];
}
/** The hero stack range (bb) of a bucket at stage average A (`medium`: the safe-vs-medium call, SAT_MEDIUM). */
export function satRange(b: SatBucket, A: number, medium = false): [number, number] {
  const r = medium ? SAT_MEDIUM : SAT_BUCKETS[b];
  return span(r.lo * A, r.hi * A);
}
const uniform = ([lo, hi]: [number, number], rand: () => number) => lo + rand() * (hi - lo);

/**
 * One satellite table: the hero's bucket, the stacks (action order) and the designated node; `medium`: a safe hero's
 * call vs a medium shover (SAT_MEDIUM).
 */
export interface SatDraw { bucket: SatBucket; stacks: number[]; node: StudyNode; medium?: true }

/** Tries per bucket before the short-bucket fallback. */
const SAT_TRIES = 50;

/**
 * A satellite table of n seats at stage average A (B-60 AC 2–3): the hero bucket (safe 35% / average 35% / short 30%),
 * the node type among `types`, the hero position (open: UTG..SB, safe: BTN / SB only; call: after the first), the other
 * seats from drawFieldStacks, and for a call a designated earlier shover (safe hero: 50% "safe vs medium" — the hero
 * 1.0–1.3·A and the deepest seat, the shover 0.55–0.75 × him, ≤ 20bb (SAT_MEDIUM) — 50% tiny MIN_BB..0.3·A; else
 * MIN_BB..20). A safe table
 * has at least 2 seats ≤ 0.35·A; an open by a hero over 20bb has every seat behind ≤ 20bb. A draw the node rule
 * (pushFoldNodeOk) rejects is redrawn in the same bucket (≤ SAT_TRIES), then the short bucket with an open hero at
 * UTG–CO capped at OPEN_SHOVE_MAX_BB, which always passes. Every range is clamped to [MIN_BB, SAT_MAX_BB] (any A).
 */
export function satelliteDraw(n: number, A: number, types: readonly DrillNodeType[], rand: () => number): SatDraw {
  const x = rand();
  const drawn: SatBucket = x < SAT_BUCKETS.safe.w ? 'safe' : x < SAT_BUCKETS.safe.w + SAT_BUCKETS.avg.w ? 'avg' : 'short';
  const type = pick(types, rand);
  for (let t = 0; t <= SAT_TRIES; t++) {
    const last = t === SAT_TRIES;
    const bucket: SatBucket = last ? 'short' : drawn;
    const safe = bucket === 'safe';
    // Safe hero facing a shove: tiny (the AA call, the hero 1.3–3·A) or medium (the AA fold, the hero 1.0–1.3·A).
    const tiny = safe && type === 'call' && rand() < 0.5;
    const medium = safe && type === 'call' && !tiny;
    let hs = roundTo(uniform(satRange(bucket, A, medium), rand), 0.5);
    let hero: number;
    if (type === 'open') hero = safe ? (n === 2 ? 0 : pick([n - 3, n - 2], rand)) : Math.floor(rand() * (n - 1));
    else hero = 1 + Math.floor(rand() * (n - 1));
    if (last && type === 'open' && hero < n - 3) hs = Math.min(hs, OPEN_SHOVE_MAX_BB);
    // Safe vs medium: the hero has the deepest stack at the table (safe by rank; a deeper seat would take that away).
    const others = drawFieldStacks(n - 1, A, rand, MIN_BB, medium ? hs : SAT_MAX_BB);
    const stacks = [...others.slice(0, hero), hs, ...others.slice(hero)];
    let node: StudyNode = { action: 'open', hero, opener: hero };
    if (type === 'call') {
      const k = Math.floor(rand() * hero);
      const range: [number, number] = tiny ? span(MIN_BB, 0.3 * A)
        : medium ? span(SAT_MEDIUM.shoverLo * hs, Math.min(PUSH_FOLD_MAX_BB, SAT_MEDIUM.shoverHi * hs))
        : [MIN_BB, PUSH_FOLD_MAX_BB];
      stacks[k] = roundTo(uniform(range, rand), 0.5);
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
        if (!short(stacks[i])) { stacks[i] = Math.max(MIN_BB, Math.floor(uniform(span(MIN_BB, 0.35 * A), rand) * 2) / 2); have++; }
      }
    }
    if (type === 'open' && hs > PUSH_FOLD_MAX_BB) {
      for (let i = hero + 1; i < n; i++) if (stacks[i] > PUSH_FOLD_MAX_BB) stacks[i] = roundTo(uniform([MIN_BB, PUSH_FOLD_MAX_BB], rand), 0.5);
    }
    if (pushFoldNodeOk(stacks, node)) return { bucket, stacks, node, ...(medium ? { medium: true as const } : {}) };
  }
  throw new Error('satelliteDraw: unreachable'); // the last (short) try always passes
}

/** Tables drawn on the stone bubble for a safe-vs-medium one (about one in six is), before any other table is taken. */
const STONE_TRIES = 60;

/**
 * The players left and the table of a satellite spot (stage: the drill stage settings). Safe vs medium (QA B-58 P-1):
 * on the stone bubble (S + 1 left), where folding AA is right; one or two places above it the solver calls AA there
 * (measured: AA folds 19/19 at S + 1, 2/21 at S + 2..3).
 */
export function satelliteTable(stage: TournamentSettings, c: DrillConfig, rand: () => number, types: readonly DrillNodeType[] = c.nodes): { left: number; draw: SatDraw } {
  const left = satPlayersLeft(stage, rand), stone = Math.min(stage.fieldSize, paidCount(stage) + 1);
  const n = satSeats(left, c), atStone = satSeats(stone, c);
  const draw = satelliteDraw(n, stage.avgStackBb, types, rand);
  if (!draw.medium) return { left, draw };
  if (n === atStone) return { left: stone, draw };
  // The balanced tables of the stone bubble have other seats: the same kind of table is drawn again with those.
  let again = draw;
  for (let t = 0; t < STONE_TRIES && (t === 0 || !again.medium); t++) again = satelliteDraw(atStone, stage.avgStackBb, types, rand);
  return { left: stone, draw: again };
}

/**
 * The satellite scenario's spot (generateSpot): satelliteTable on the drill table, designated node first (its type among
 * `types`), then the hero's other nodes of every type of the config: about 6 in 10 designated opens are any-two shoves
 * without a decision, and the hero's calls keep such a solve useful (QA DRILL-3 P-1 / R-1 / F-1).
 */
export function satelliteSpot(
  base: TournamentSettings, c: DrillConfig, stage: TournamentSettings, rand: () => number = Math.random, types: readonly DrillNodeType[] = c.nodes,
): DrillSpot {
  const { left, draw: { stacks, node } } = satelliteTable(stage, c, rand, types);
  const same = (x: StudyNode) => x.action === node.action && x.opener === node.opener;
  const spot = spotFromStacks(base, c, toSeatOrder(stacks), left, undefined, () => {
    const rest = c.nodes.flatMap((t) => nodesOf(stacks.length, t)).filter((x) => x.hero === node.hero && !same(x) && pushFoldNodeOk(stacks, x));
    return { nodeType: node.action, candidates: [node, ...shuffle(rest, rand)] };
  });
  return { ...spot, sat: paidCount(spot.settings) };
}
