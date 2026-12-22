// DRILL-1 probe: Cấp 1 / field spots — solve time, payoff share and how many candidates are drillable (pickDrillNodes).
// Usage: npx tsx qa/scripts/drill1-probe.mts [level] [n]
import { rng } from '../../src/lib/cards';
import { defaultDrillConfig, drillStageSettings } from '../../src/lib/drill';
import { fieldSpot } from '../../src/lib/drillField';
import { levelSpotConfig } from '../../src/lib/drillPolicy';
import { drillSolvePlan, icmBudget, icmOutcomes, icmWorkStates, payoffs, solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { pickDrillNodes, STUDY_SOLVE, studyReport } from '../../src/lib/study';
import { sitePreset } from '../../src/lib/tournament';
import { m } from '../../tests/helpers';

const level = +(process.argv[2] ?? 1) as 1 | 2 | 3 | 4;
const n = +(process.argv[3] ?? 6);
const s = sitePreset('gg');
const rand = rng(42);
for (let i = 0; i < n; i++) {
  const c = levelSpotConfig(defaultDrillConfig(s), level, s, rand);
  const sp = fieldSpot(s, c, drillStageSettings(s, c), rand);
  const g = sp.game;
  const plan = drillSolvePlan(sp.candidates, 3);
  let t = performance.now();
  const sub = solveMultiPushFold(m, g, { ...STUDY_SOLVE, fromSeat: plan.fromSeat });
  const tsub = performance.now() - t;
  t = performance.now();
  const subPicked = pickDrillNodes(plan.nodes, (node) => studyReport(m, g, sub, node), 3, false);
  const trep = performance.now() - t;
  console.log(`  sub-game from ${plan.fromSeat}/${g.stacks.length}: outcomes=${icmOutcomes(g, plan.fromSeat).length} solve=${tsub.toFixed(0)}ms reports=${trep.toFixed(0)}ms picked=${subPicked.length} nodes=${plan.nodes.length}`);
  if (process.env.SUB_ONLY) continue;
  t = performance.now();
  payoffs(g);
  const tp = performance.now() - t;
  t = performance.now();
  const res = solveMultiPushFold(m, g, STUDY_SOLVE);
  const ts = performance.now() - t;
  const picked = pickDrillNodes(sp.candidates, (node) => studyReport(m, g, res, node), 3, false);
  const rare = sp.candidates.map((node) => studyReport(m, g, res, node)).filter((r) => r.rare).length;
  console.log(`${c.stage}${c.ftBubble ? '+ftb' : ''} stacks=${g.stacks.join(',')} outcomes=${icmOutcomes(g).length} states=${(icmWorkStates(g) / 1e6).toFixed(1)}M budget=${(icmBudget(g) / 1e6).toFixed(2)}M payoffs=${tp.toFixed(0)}ms solve=${ts.toFixed(0)}ms it=${res.iterations.join("/")} cands=${sp.candidates.length} rare=${rare} picked=${picked.length}`);
}
