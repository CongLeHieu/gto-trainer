// DRILL-1 perf review probe: list-schedule makespan of the full ICM payoff table (8 p90 seeds) for 1..6 threads and the
// largest single list (the floor no pool size can beat). Usage: node node_modules/vite-node/vite-node.mjs qa/scripts/drill1-perf-makespan.mts
import { rng } from '../../src/lib/cards';
import { defaultDrillConfig, generateSpot } from '../../src/lib/drill';
import { icmPartEquity } from '../../src/lib/icm';
import { icmBudget, icmOutcomes, listScheduleMakespan, poolOrder } from '../../src/lib/pushfoldMulti';
import { sitePreset, withFieldSize } from '../../src/lib/tournament';
const base = withFieldSize(sitePreset('gg'), 1000);
const c = { ...defaultDrillConfig(base), stage: 'bubble' as const, model: 'icm' as const, tableSize: 9, pko: true, stacks: 'random' as const, minBb: 5, maxBb: 15, nodes: ['open', 'call'] as ('open' | 'call')[] };
for (let s = 100; s < 108; s++) {
  const g = generateSpot(base, c, rng(s)).game;
  const req = { payouts: g.payouts!, field: g.field, budget: icmBudget(g) };
  const times = poolOrder(g, icmOutcomes(g)).map((f) => { const t = performance.now(); icmPartEquity({ ...req, lists: [f] }); return performance.now() - t; });
  const serial = times.reduce((a, b) => a + b, 0);
  console.log(`seed ${s}: serial ${serial.toFixed(0)} ms, max list ${Math.max(...times).toFixed(0)} ms, makespan 1..6: ${[1, 2, 3, 4, 5, 6].map((w) => listScheduleMakespan(times, w).toFixed(0)).join(' / ')} ms`);
}
