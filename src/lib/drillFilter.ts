// Spot and hand filters of a custom drill (T-9): the hero positions of a random table (DrillConfig.heroPos) and the hands
// dealt (DrillConfig.hands). Used by the lazy DrillRun engine; the checks of the same fields are in customDrill.ts.
// Pure module.
import { DealtHand, DrillConfig, DrillNodeType, DrillSetupError, DrillSpot, hardClasses } from './drill';
import { parseRange } from './hands';
import { positionLabels } from './pushfoldMulti';
import { effectiveStack } from './study';
import { dealWeighted } from './trainer';

/** Tables drawn before giving up on the asked hero positions. */
export const POS_TRIES = 200;
export const NO_POS_SPOT = 'Không tạo được tình huống push/fold cho vị trí đã chọn với khoảng stack này. UTG–CO chỉ open shove khi stack hiệu dụng ≤ 12bb. Thử thêm vị trí hoặc giảm stack.';

/**
 * The node types of `c` that its hero positions can have: the BB never opens, the first seat never faces a shove. Drawing
 * another type would never seat the hero there.
 */
export function nodesAtPos(c: Pick<DrillConfig, 'nodes' | 'heroPos' | 'tableSize'>): DrillNodeType[] {
  const pos = c.heroPos;
  if (!pos?.length) return c.nodes;
  const first = positionLabels(c.tableSize)[0];
  return c.nodes.filter((t) => pos.some((l) => l !== (t === 'open' ? 'BB' : first)));
}

/**
 * A spot of `draw` whose first candidate (the designated node) has the hero at one of the `pos` labels, keeping only the
 * candidates at those positions; redrawn up to POS_TRIES times. No `pos`: one draw, unchanged. Redrawing keeps the
 * generator's own distribution of tables, conditioned on the position. `draw(true)` (the second half of the tries): with
 * every node type on, as the stacks can rule out the drawn one at these positions (UTG–CO opens above 12bb).
 */
export function drawAtPos(pos: readonly string[] | undefined, draw: (anyNode: boolean) => DrillSpot): DrillSpot {
  if (!pos?.length) return draw(false);
  for (let t = 0; t < POS_TRIES; t++) {
    const spot = draw(t >= POS_TRIES / 2);
    const at = (hero: number) => pos.includes(spot.labels[hero]);
    if (spot.candidates.length && at(spot.candidates[0].hero)) return { ...spot, candidates: spot.candidates.filter((x) => at(x.hero)) };
  }
  throw new DrillSetupError(NO_POS_SPOT, true);
}

const NO_BAND_SPOT = 'Không tạo được tình huống ở khoảng stack này với thiết lập giải hiện tại.';
/**
 * A spot of `draw` whose designated node has its effective stack in `band` (DrillConfig.effBb), keeping only the candidates
 * in it; redrawn up to POS_TRIES times (a call's shover is often shorter than the hero). No `band`: one draw, unchanged.
 */
export function drawInBand(band: DrillConfig['effBb'], draw: () => DrillSpot): DrillSpot {
  if (!band) return draw();
  for (let t = 0; t < POS_TRIES; t++) {
    const spot = draw();
    const candidates = spot.candidates.filter((x) => { const e = effectiveStack(spot.game.stacks, x); return e > band[0] && e <= band[1]; });
    if (candidates.length && candidates[0] === spot.candidates[0]) return { ...spot, candidates };
  }
  throw new DrillSetupError(NO_BAND_SPOT, true);
}

const parsed = new Map<string, number[]>();
/** Classes of a hand filter (range text, valid: customDrill.ts handsError); frequencies above 0 count as in. */
export function handClasses(text: string): number[] {
  let c = parsed.get(text);
  if (!c) {
    c = parseRange(text).flatMap((f, i) => (f > 0 ? [i] : []));
    parsed.clear(); // one running drill at a time
    parsed.set(text, c);
  }
  return c;
}

/**
 * A hand of the filter: with probability `hardShare` one of its non-trivial hands at this node (hardClasses) when there
 * is one, else any of its hands, by combos. `hard` tells whether the class is non-trivial, as in dealHand.
 */
export function dealFiltered(r: Parameters<typeof hardClasses>[0], c: Required<Pick<DrillConfig, 'hands' | 'hardShare'>>, rand: () => number = Math.random): DealtHand {
  const all = handClasses(c.hands);
  const hard = new Set(hardClasses(r));
  const near = all.filter((h) => hard.has(h));
  const d = dealWeighted(near.length && rand() < c.hardShare ? near : all, 1, rand);
  return { ...d, hard: hard.has(d.cls) };
}
