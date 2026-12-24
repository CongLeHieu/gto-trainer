// Spot and hand filters of a custom drill (T-9): the hero positions of a random table (DrillConfig.heroPos) and the hands
// dealt (DrillConfig.hands). Used by the lazy DrillRun engine; the checks of the same fields are in customDrill.ts.
// Pure module.
import { DealtHand, DrillConfig, DrillSetupError, DrillSpot, hardClasses } from './drill';
import { parseRange } from './hands';
import { dealWeighted } from './trainer';

/** Tables drawn before giving up on the asked hero positions. */
export const POS_TRIES = 200;
export const NO_POS_SPOT = 'Không tạo được tình huống push/fold cho vị trí đã chọn với khoảng stack này. Thử thêm vị trí hoặc đổi stack.';

/**
 * A spot of `draw` whose first candidate (the designated node) has the hero at one of the `pos` labels, keeping only the
 * candidates at those positions; redrawn up to POS_TRIES times. No `pos`: one draw, unchanged. Redrawing keeps the
 * generator's own distribution of tables, conditioned on the position.
 */
export function drawAtPos(pos: readonly string[] | undefined, draw: () => DrillSpot): DrillSpot {
  if (!pos?.length) return draw();
  for (let t = 0; t < POS_TRIES; t++) {
    const spot = draw();
    const at = (hero: number) => pos.includes(spot.labels[hero]);
    if (spot.candidates.length && at(spot.candidates[0].hero)) return { ...spot, candidates: spot.candidates.filter((x) => at(x.hero)) };
  }
  throw new DrillSetupError(NO_POS_SPOT, true);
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
