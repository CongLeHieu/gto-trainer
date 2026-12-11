// poker-critic B-58: B-65(a) — on real call nodes (U-1 table, all rotations, ICM; and a chipEV variant), count classes
// whose verdict (sign of heroDiffBb, tie band) disagrees with the printed equity vs break-even, and show examples.
import { shippedMatrix } from '../../tests/helpers';
import { sitePreset, withStage, TournamentSettings } from '../../src/lib/tournament';
import { defaultDrillConfig, heroDiffBb } from '../../src/lib/drill';
import { tablePlan } from '../../src/lib/drillTable';
import { explainDecision } from '../../src/lib/drillExplain';
import { solveMultiPushFold, positionLabels } from '../../src/lib/pushfoldMulti';
import { studyReport, STUDY_SOLVE, EV_TIE_BB } from '../../src/lib/study';
import { HAND_CLASSES } from '../../src/lib/hands';
const m = shippedMatrix();
for (const model of ['icm', 'chipEV'] as const) {
  const S: TournamentSettings = { ...withStage(sitePreset('gg'), 'finalTable'), eventType: 'mtt' as any, stacks: [45, 12, 28, 8, 60, 19, 33, 15], heroSeat: 4, buttonSeat: 2 };
  const cfg = { ...defaultDrillConfig(S), rotate: true, pko: false, model, nodes: ['call' as const] };
  let tot = 0, ties = 0, contra = 0; const ex: string[] = [];
  for (let t = 0; t < 8; t++) {
    const p = tablePlan(S, cfg, t); if (!p.game || !p.nodes.length) continue;
    const res = solveMultiPushFold(m, p.game, STUDY_SOLVE);
    for (const node of p.nodes) {
      const r = studyReport(m, p.game, res, node) as any;
      for (let h = 0; h < 169; h++) {
        const d = heroDiffBb(r, h); if (!Number.isFinite(d)) continue; tot++;
        if (Math.abs(d) < EV_TIE_BB) { ties++; continue; }
        if ((r.equity[h] >= r.breakEven) !== (d > 0)) { contra++; if (ex.length < 4) ex.push(`${HAND_CLASSES[h].label} d=${d.toFixed(3)} freq=${r.freq[h].toFixed(2)}: ${explainDecision(r, h, null, null)[0]}`); }
      }
    }
  }
  console.log(`${model}: classes ${tot}, tie band ${ties}, verdict contradicts eq-vs-breakEven ${contra}`);
  ex.forEach((x) => console.log('  ', x));
}
