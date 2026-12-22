import { it, expect } from 'vitest';
import { rng } from '../../src/lib/cards';
import { defaultDrillConfig, DrillConfig, drillStageSettings } from '../../src/lib/drill';
import { fieldSpot } from '../../src/lib/drillField';
import { icmBudget, icmOutcomes, icmWorkStates, solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { STUDY_SOLVE } from '../../src/lib/study';
import { icmTable, POOL_MIN_STATES } from '../../src/lib/icmPool';
import { sitePreset, withFieldSize } from '../../src/lib/tournament';
import { m } from '../../tests/helpers';
it('big ICM field: own-loop table (0 helpers, mem cap) = inline', async () => {
  for (const size of [1000, 5000]) {
    const gg = withFieldSize(sitePreset('gg'), size);
    const c: DrillConfig = { ...defaultDrillConfig(gg), nodes: ['open', 'call'], stage: 'bubble', model: 'icm', pko: true, stacks: 'field', minBb: 5, maxBb: 20 };
    const g = fieldSpot(gg, c, drillStageSettings(gg, c), rng(21)).game;
    const n = g.stacks.length;
    for (const from of [n - 3, 0]) {
      const ws = icmWorkStates(g, icmOutcomes(g, from), icmBudget(g));
      const t0 = performance.now();
      const t = await icmTable(g, 8, from, () => false, 2);
      const a = solveMultiPushFold(m, g, { ...STUDY_SOLVE, fromSeat: from, ...(t ? { icm: t } : {}) });
      const t1 = performance.now();
      const b = solveMultiPushFold(m, g, { ...STUDY_SOLVE, fromSeat: from });
      const same = JSON.stringify(a) === JSON.stringify(b);
      console.log(`field ${size} from ${from}: states=${ws.toExponential(2)} (min ${POOL_MIN_STATES}) table=${t ? t.table.size : 'null'} approx=${a.icmApprox} identical=${same} tableSolve=${(t1 - t0).toFixed(0)}ms inline=${(performance.now() - t1).toFixed(0)}ms`);
      expect(same).toBe(true);
    }
  }
}, 900000);
