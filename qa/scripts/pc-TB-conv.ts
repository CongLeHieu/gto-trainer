// poker-critic T-B: are the "mixed" frequencies RNG mode grades against stable? Same game solved at several
// exploitability targets (0.0008, the drill's 0.0002, 0.00005, 0.00002); prints exploitability and the frequency of each class that is mixed in the drill's (STUDY_SOLVE) solve.
// Run: npx vite-node qa/scripts/pc-TB-conv.ts
import { rng } from '../../src/lib/cards';
import { HAND_CLASSES } from '../../src/lib/hands';
import { withFieldSize, sitePreset } from '../../src/lib/tournament';
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { studyReport, STUDY_SOLVE } from '../../src/lib/study';
import { defaultDrillConfig, DrillConfig, DRILL_STAGES, generateSpot, pickDrillNodes, heroDiffBb } from '../../src/lib/drill';
import { levelConfig } from '../../src/lib/drillLevel';
import { mixedClasses } from '../../src/lib/drillRng';
import { shippedTieMatrix } from '../../tests/helpers';

const m = shippedTieMatrix();
const base = withFieldSize(sitePreset('gg'), 1000);
const rand = rng(7);
const TARGETS = [0.0008, 0.0002, 0.00005, 0.00002];
for (const stage of DRILL_STAGES) {
  const c: DrillConfig = levelConfig({ ...defaultDrillConfig({ ...base, stage: stage as any }), stage, nodes: ['open', 'call'] }, 3);
  for (let i = 0; i < 2; i++) {
    const sp = generateSpot(base, c, rand);
    const sols = TARGETS.map((t) => solveMultiPushFold(m, sp.game, { ...STUDY_SOLVE, target: t, maxIterations: 20000 }));
    const rs = pickDrillNodes(sp.candidates, (n) => studyReport(m, sp.game, sols[1], n), sp.game.mode === 'icm' ? 3 : 1);
    console.log(`\n${stage} ${sp.game.mode} stacks ${sp.game.stacks.map((x: number) => x.toFixed(1)).join('/')} expl ${sols.map((s) => s.exploitability.toExponential(1)).join(' | ')}`);
    for (const r of rs) {
      const reps = sols.map((s) => studyReport(m, sp.game, s, r.node));
      for (const h of mixedClasses(r)) {
        console.log(`  node hero ${r.node.hero} ${r.node.action} ${HAND_CLASSES[h].label.padEnd(4)} freq ${reps.map((x) => x.freq[h].toFixed(2)).join(' ')}  diff(bb) ${reps.map((x) => heroDiffBb(x, h).toFixed(3)).join(' ')}`);
      }
    }
  }
}
