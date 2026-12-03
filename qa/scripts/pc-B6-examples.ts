// poker-critic B-6: concrete examples: far-from-neutral "hard" classes, and the "why" text of a PKO bubble spot.
import { rng } from '../../src/lib/cards';
import { HAND_CLASSES } from '../../src/lib/hands';
import { withFieldSize, sitePreset } from '../../src/lib/tournament';
import { solveMultiPushFold, bountyBb } from '../../src/lib/pushfoldMulti';
import { studyReport, STUDY_SOLVE } from '../../src/lib/study';
import { defaultDrillConfig, generateSpot, pickDrillNodes, hardClasses, scoreDecision } from '../../src/lib/drill';
import { explainDecision } from '../../src/lib/drillExplain';
import { shippedTieMatrix } from '../../tests/helpers';
const m = shippedTieMatrix();
const base = withFieldSize(sitePreset('gg'), 1000);
for (const stage of ['early', 'bubble'] as const) {
  const c = { ...defaultDrillConfig({ ...base, stage }), stage };
  const sp = generateSpot(base, c, rng(7));
  const res = solveMultiPushFold(m, sp.game, STUDY_SOLVE);
  const r = pickDrillNodes(sp.candidates, (n) => studyReport(m, sp.game, res, n), 1)[0];
  console.log(`\n${stage}: node ${JSON.stringify(r.node)} stacks ${r.stacks.join(',')} labels ${r.labels.join(',')}`);
  const far = hardClasses(r).filter((h) => Math.abs(r.diffBb[h]) > 1.5).map((h) => `${HAND_CLASSES[h].label} ${r.diffBb[h].toFixed(2)}bb f=${r.freq[h].toFixed(2)}`);
  console.log(`hard classes with |diff|>1.5bb (${far.length}): ${far.slice(0, 12).join('; ')}`);
  const h = hardClasses(r)[0];
  const why = explainDecision(r, h, sp.game.bounty?.units ?? null, sp.game.bounty ? bountyBb(sp.settings) : null);
  console.log(`why for ${HAND_CLASSES[h].label}:\n  ${why.join('\n  ')}`);
  const s = scoreDecision(r, h, r.diffBb[h] >= 0 ? 'fold' : 'play');
  console.log(`wrong answer: lossBb ${s.lossBb.toFixed(3)} (hero-chip bb ${(s.lossBb * r.chipValue / r.heroChipValue).toFixed(3)}) grade ${s.grade} lossPct ${s.lossShare === null ? null : s.lossShare * 100} buyIns ${s.lossShare === null ? null : s.lossShare * sp.pool}`);
}
