// DRILL-2 perf F-1: cost of the "known game is solved in full" rule. For 5 field spots (8-max bubble, ICM, 1,000 runners,
// 5–20bb), time the drill's first sub-game solve (fromSeat n − 3: BTN opener) and the full solve (fromSeat 0) that the
// branch runs on the game's next request, serially in one thread (no helper pool).
// Run: node node_modules/vite-node/vite-node.mjs qa/scripts/drill2-perf-fullsolve.mts
import { rng } from '../../src/lib/cards';
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { STUDY_SOLVE } from '../../src/lib/study';
import { defaultDrillConfig, DrillConfig, drillStageSettings } from '../../src/lib/drill';
import { fieldSpot } from '../../src/lib/drillField';
import { sitePreset } from '../../src/lib/tournament';
import { shippedTieMatrix } from '../../tests/helpers';
import { loadavg } from 'node:os';

const m = shippedTieMatrix();
const gg8 = sitePreset('gg');
const c8: DrillConfig = { ...defaultDrillConfig(gg8), stage: 'bubble', model: 'icm', minBb: 5, maxBb: 20 };
for (let s = 1; s <= 5; s++) {
  const g = fieldSpot(gg8, c8, drillStageSettings(gg8, c8), rng(s)).game;
  const n = g.stacks.length;
  const t0 = performance.now();
  solveMultiPushFold(m, g, { ...STUDY_SOLVE, fromSeat: n - 3 });
  const t1 = performance.now();
  solveMultiPushFold(m, g, { ...STUDY_SOLVE, fromSeat: 0 });
  const t2 = performance.now();
  console.log(`seed ${s}: sub-game ${(t1 - t0).toFixed(0)} ms, full ${(t2 - t1).toFixed(0)} ms (x${((t2 - t1) / (t1 - t0)).toFixed(1)}), load ${loadavg()[0].toFixed(2)}`);
}
