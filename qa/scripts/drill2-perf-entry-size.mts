// DRILL-2 perf F-2: structured-clone size (v8.serialize) of one multiSolved cache entry (a STUDY_SOLVE result with EVs)
// for 8-max field spots, full solve and BTN sub-game. Run: node node_modules/vite-node/vite-node.mjs qa/scripts/drill2-perf-entry-size.mts
import { serialize } from 'node:v8';
import { rng } from '../../src/lib/cards';
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { STUDY_SOLVE } from '../../src/lib/study';
import { defaultDrillConfig, DrillConfig, drillStageSettings } from '../../src/lib/drill';
import { fieldSpot } from '../../src/lib/drillField';
import { sitePreset } from '../../src/lib/tournament';
import { shippedTieMatrix } from '../../tests/helpers';

const m = shippedTieMatrix();
const gg = sitePreset('gg');
const c: DrillConfig = { ...defaultDrillConfig(gg), stage: 'bubble', model: 'chipEV', minBb: 5, maxBb: 20 };
const g = fieldSpot(gg, c, drillStageSettings(gg, c), rng(3)).game;
for (const fromSeat of [0, g.stacks.length - 3]) {
  const r = solveMultiPushFold(m, g, { ...STUDY_SOLVE, fromSeat });
  console.log(`${g.stacks.length}-max fromSeat ${fromSeat}: ${(serialize(r).length / 1024).toFixed(0)} KB`);
}
