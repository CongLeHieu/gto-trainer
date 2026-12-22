// DRILL-1 perf review probe: satellite (100 players, bubble, custom ICM, open + call) drill solves as the worker does
// them (sub-game plan, count 3 / urgent 1): solve time distribution, payoff work, hands per solve.
// Usage: node node_modules/vite-node/vite-node.mjs qa/scripts/drill1-perf-satellite.mts [n]
import { rng } from '../../src/lib/cards';
import { defaultDrillConfig, drillStageSettings } from '../../src/lib/drill';
import { satelliteSpot } from '../../src/lib/drillSatellite';
import { drillSolvePlan, icmOutcomes, icmWorkStates, icmBudget, solveMultiPushFold, subgameFrom } from '../../src/lib/pushfoldMulti';
import { pickDrillNodes, STUDY_SOLVE, studyReport } from '../../src/lib/study';
import { sitePreset, withEventType, withFieldSize } from '../../src/lib/tournament';
import { m } from '../../tests/helpers';

const n = +(process.argv[2] ?? 10);
const sat = withFieldSize(withEventType(sitePreset('gg'), 'satellite'), 100);
const c = { ...defaultDrillConfig(sat), stage: 'bubble' as const, model: 'icm' as const };
const stage = drillStageSettings(sat, c);
const rand = rng(7);
const all: number[] = [];
for (let i = 0; i < n; i++) {
  const sp = satelliteSpot(sat, c, stage, rand);
  const g = sp.game;
  for (const count of [1, 3]) {
    const plan = drillSolvePlan(sp.candidates, count);
    const lists = icmOutcomes(g, subgameFrom(g.stacks.length, plan.fromSeat));
    const t = performance.now();
    const res = solveMultiPushFold(m, g, { ...STUDY_SOLVE, fromSeat: plan.fromSeat });
    const ts = performance.now() - t;
    const picked = pickDrillNodes(plan.nodes, (node) => studyReport(m, g, res, node), count, true).length;
    if (count === 3) all.push(ts);
    console.log(`spot ${i} count ${count}: seats ${g.stacks.length} from ${plan.fromSeat}, lists ${lists.length}, states ${(icmWorkStates(g, lists, icmBudget(g)) / 1e6).toFixed(1)}M, solve ${ts.toFixed(0)} ms, it ${res.iterations.join('/')}, hands ${picked}`);
  }
}
all.sort((a, b) => a - b);
console.log(`count-3 solves: median ${all[Math.floor(all.length / 2)].toFixed(0)} ms, max ${all.at(-1)!.toFixed(0)} ms`);
