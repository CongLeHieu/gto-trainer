// DRILL-2 F-6: bytes the ICM pool clones to its helpers per solve, before (base with every list) and after (base once
// per helper per solve). Sizes from v8.serialize (the structured-clone wire format). Usage:
// node node_modules/vite-node/vite-node.mjs qa/scripts/drill2-f6-bytes.mts
import { serialize } from 'node:v8';
import { rng } from '../../src/lib/cards';
import { defaultDrillConfig, DrillConfig, drillStageSettings } from '../../src/lib/drill';
import { fieldSpot } from '../../src/lib/drillField';
import { icmBudget, icmOutcomes } from '../../src/lib/pushfoldMulti';
import { sitePreset, withFieldSize } from '../../src/lib/tournament';

for (const field of [1000, 10000, 100000]) {
  const s = withFieldSize(sitePreset('gg'), field);
  const c: DrillConfig = { ...defaultDrillConfig(s), stage: 'bubble', model: 'icm', minBb: 5, maxBb: 20 };
  for (const seed of [1, 2, 3]) {
    const g = fieldSpot(s, c, drillStageSettings(s, c), rng(seed)).game;
    const lists = icmOutcomes(g);
    const base = serialize({ payouts: g.payouts, field: g.field, budget: icmBudget(g) }).length;
    const listBytes = lists.reduce((a, l) => a + serialize([l]).length, 0);
    const helpers = 3;
    const before = lists.length * base + listBytes;
    const after = helpers * base + listBytes;
    console.log(`field ${field} seed ${seed}: ${lists.length} lists, base ${(base / 1024).toFixed(1)} KB, payouts ${g.payouts!.length}; before ${(before / 1048576).toFixed(2)} MB, after ${(after / 1048576).toFixed(3)} MB`);
  }
}
