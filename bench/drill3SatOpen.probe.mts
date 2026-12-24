// DRILL-3 perf: share of open-only satellite spots that give no hand, and why. Usage: vite-node bench/drill3SatOpen.probe.mts <n> [seed]
import { rng } from '../src/lib/cards';
import { defaultDrillConfig, drillStageSettings } from '../src/lib/drill';
import { satelliteSpot } from '../src/lib/drillSatellite';
import { drillSolvePlan, solveMultiPushFold } from '../src/lib/pushfoldMulti';
import { isDegenerate, STUDY_SOLVE, studyReport } from '../src/lib/study';
import { sitePreset, withEventType, withFieldSize } from '../src/lib/tournament';
import { m } from '../tests/helpers';
const s = withFieldSize(withEventType(sitePreset('gg'), 'satellite'), 100);
const c = { ...defaultDrillConfig(s), stage: 'bubble' as const, model: 'icm' as const, nodes: ['open' as const] };
const st = drillStageSettings(s, c), rand = rng(+(process.argv[3] ?? 5));
let zero = 0, longest = 0, run = 0; const why: Record<string, number> = {}; const n = +process.argv[2];
for (let i = 0; i < n; i++) {
  const sp = satelliteSpot(s, c, st, rand), plan = drillSolvePlan(sp.candidates, 3);
  const res = solveMultiPushFold(m, sp.game, { ...STUDY_SOLVE, fromSeat: plan.fromSeat });
  const rs = plan.nodes.map((x) => studyReport(m, sp.game, res, x));
  const bad = rs.map((r) => (r.rare ? 'rare' : r.forced ? 'forced' : isDegenerate(r) ? 'degenerate' : ''));
  if (bad.every(Boolean)) { zero++; run++; longest = Math.max(longest, run); const k = `seat ${sp.candidates[0].hero} ${bad.join('+')}`; why[k] = (why[k] ?? 0) + 1; } else run = 0;
}
console.log(JSON.stringify({ n, zero, longest, why }));
