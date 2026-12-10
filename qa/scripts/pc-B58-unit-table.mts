// poker-critic B-58: bounded own-average unit on the U-1 FT table (non-satellite): grade changes vs the marginal unit,
// per rotation and node, plus the "floor-free" own average (EV(fold) − guaranteed min-cash) ÷ stack as a comparison.
import { shippedMatrix } from '../../tests/helpers';
import { sitePreset, withStage, TournamentSettings } from '../../src/lib/tournament';
import { defaultDrillConfig, scoreDecision, ownAvg } from '../../src/lib/drill';
import { tablePlan } from '../../src/lib/drillTable';
import { solveMultiPushFold, positionLabels } from '../../src/lib/pushfoldMulti';
import { studyReport, STUDY_SOLVE } from '../../src/lib/study';
import { HAND_CLASSES } from '../../src/lib/hands';
const m = shippedMatrix();
const stacksArg = (process.argv[2] ?? '45,12,28,8,60,19,33,15').split(',').map(Number);
const heroSeat = Number(process.argv[3] ?? 4);
const S: TournamentSettings = { ...withStage(sitePreset('gg'), 'finalTable'), eventType: 'mtt' as any, stacks: stacksArg, heroSeat, buttonSeat: 2 };
const cfg = { ...defaultDrillConfig(S), rotate: true, pko: false };
const n = stacksArg.length, L = positionLabels(n);
let tot = 0, chg = 0;
for (let t = 0; t < n; t++) {
  const p = tablePlan(S, cfg, t);
  if (!p.game || !p.nodes.length) continue;
  const g = p.game;
  const res = solveMultiPushFold(m, g, STUDY_SOLVE);
  const floor = g.payouts![g.payouts!.length - 1];
  for (const node of p.nodes) {
    const r = studyReport(m, g, res, node) as any;
    let c = 0, ex = '';
    const AA = HAND_CLASSES.findIndex((h) => h.label === 'AA');
    for (let h = 0; h < 169; h++) {
      if (!Number.isFinite(r.evAction[h])) continue;
      const wrong = r.evAction[h] >= r.evFold[h] ? 'fold' : 'play';
      const a = scoreDecision(r, h, wrong), b = scoreDecision({ ...r, stacks: undefined, node: undefined }, h, wrong);
      tot++;
      if (a.grade !== b.grade) { c++; if (!ex || h === AA) ex = `${HAND_CLASSES[h].label}: marginal ${b.lossBb.toFixed(2)}bb ${b.grade} → shipped ${a.lossBb.toFixed(2)}bb ${a.grade}`; }
    }
    chg += c;
    const own = r.evFold[AA] / g.stacks[node.hero];
    const ownFree = (r.evFold[AA] - floor) / g.stacks[node.hero];
    console.log(`turn ${t} ${L[node.hero]} ${node.action === 'open' ? 'open' : 'call vs ' + L[node.opener]}: hc/own=${(r.heroChipValue / own).toFixed(3)} hc/ownFloorFree=${(r.heroChipValue / ownFree).toFixed(3)} ownApplies(AA)=${ownAvg(r, AA) !== null} gradeChanges=${c} ${ex}`);
  }
}
console.log(`classes graded differently: ${chg}/${tot}`);
