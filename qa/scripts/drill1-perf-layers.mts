// DRILL-1 perf review probe: size of the DP layers icm.ts keeps per thread after the payoff tables of drill / Study
// games. Needs a copy of icm.ts with `layers` exported at /tmp/icmcopy/src/lib/icm.ts (sed of the module, same code).
// Usage: node node_modules/vite-node/vite-node.mjs qa/scripts/drill1-perf-layers.mts
import { rng } from '../../src/lib/cards';
import { defaultDrillConfig, generateSpot } from '../../src/lib/drill';
import { icmBudget, icmOutcomes, MultiGame } from '../../src/lib/pushfoldMulti';
import { sitePreset, withFieldSize } from '../../src/lib/tournament';
// @ts-expect-error probe-only copy outside the project
import { icmPartEquity, layers } from '/tmp/icmcopy/src/lib/icm.ts';

const games: [string, MultiGame][] = [];
for (const N of [1000, 10000, 100000]) {
  const b = withFieldSize(sitePreset('gg'), N);
  for (const pko of [true, false]) {
    const c = { ...defaultDrillConfig(b), stage: 'bubble' as const, model: 'icm' as const, tableSize: 9, pko, stacks: 'random' as const, minBb: 5, maxBb: 15, nodes: ['open', 'call'] as ('open' | 'call')[] };
    for (const s of [100, 106]) games.push([`N=${N} pko=${pko} seed ${s}`, generateSpot(b, c, rng(s)).game]);
  }
}
let maxEl = 0;
for (const [name, g] of games) {
  const lists = icmOutcomes(g);
  const req = { payouts: g.payouts!, field: g.field, budget: icmBudget(g) };
  let peak = 0;
  for (const f of lists) { icmPartEquity({ ...req, lists: [f] }); peak = Math.max(peak, layers[0].length, layers[1].length); }
  maxEl = Math.max(maxEl, peak);
  console.log(`${name}: budget ${(req.budget / 1e6).toFixed(2)}M, kept layers peak ${peak} el = ${(2 * peak * 8 / 2 ** 20).toFixed(2)} MB (both)`);
}
console.log(`max kept: ${(2 * maxEl * 8 / 2 ** 20).toFixed(2)} MB per thread (cap 2 x 2^21 el = 32 MB)`);
