// poker-critic B-58: side effect of the bounded own-average unit (B-60 AC 6, BOUNDED_RATIO 0.3) on NON-satellite ICM
// spots. For random drill spots (bubble / ITM / FT, GG MTT, ICM) and for the hero's nodes of the U-1 table, grades the
// wrong action of every class with the shipped scoring and with the old marginal unit (no stacks/node passed), and
// reports which spots change, and why (hero stack, hc/own, payout floor share of EV(fold)).
import { shippedMatrix } from '../../tests/helpers';
import { sitePreset, withStage } from '../../src/lib/tournament';
import { defaultDrillConfig, generateSpot, scoreDecision, ownAvg } from '../../src/lib/drill';
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { studyReport, STUDY_SOLVE, pickDrillNodes } from '../../src/lib/study';
import { HAND_CLASSES } from '../../src/lib/hands';
import { rng } from '../../src/lib/cards';
const m = shippedMatrix();
const base = sitePreset('gg');
const nPer = Number(process.argv[2] ?? 7);
const maxBb = Number(process.argv[3] ?? 15);
const rand = rng(777);
let spots = 0, changedSpots = 0, changedCls = 0, totCls = 0;
const rows: string[] = [];
for (const stage of ['bubble', 'itm', 'finalTable'] as const) {
  const cfg = { ...defaultDrillConfig(base), stage, model: 'icm' as const, pko: false, minBb: 5, maxBb, source: 'random' as const };
  for (let i = 0; i < nPer; i++) {
    const sp = generateSpot(base, cfg, rand);
    const g = sp.game;
    const res = solveMultiPushFold(m, g, STUDY_SOLVE);
    const [r] = pickDrillNodes(sp.candidates, (n) => studyReport(m, g, res, n), 1);
    if (!r) continue;
    spots++;
    const hero = r.node.hero;
    const floor = g.payouts!.length >= g.stacks.length + (g.field?.reduce((a, f) => a + f.count, 0) ?? 0) ? g.payouts![g.stacks.length + (g.field?.reduce((a, f) => a + f.count, 0) ?? 0) - 1] : 0;
    let ch = 0, first = '';
    let applies = 0;
    for (let h = 0; h < 169; h++) {
      if (!Number.isFinite(r.evAction[h])) continue;
      const wrong = r.evAction[h] >= r.evFold[h] ? 'fold' : 'play';
      const nw = scoreDecision(r as any, h, wrong);
      const old = scoreDecision({ ...r, stacks: undefined, node: undefined } as any, h, wrong);
      if (ownAvg(r as any, h) !== null) applies++;
      totCls++;
      if (nw.grade !== old.grade) { ch++; if (!first) first = `${HAND_CLASSES[h].label} ${old.grade}(${old.lossBb.toFixed(2)})→${nw.grade}(${nw.lossBb.toFixed(2)})`; }
    }
    const own = r.evFold[0] / g.stacks[hero];
    const ratio = (r.heroChipValue ?? NaN) / own;
    const sorted = g.stacks.slice().sort((a, b) => b - a);
    changedCls += ch; if (ch) changedSpots++;
    rows.push(`${stage} left=${sp.settings.playersLeft} paid=${g.payouts!.length} ${r.node.action} hero=${sp.labels[hero]} ${g.stacks[hero]}bb (rank ${sorted.indexOf(g.stacks[hero]) + 1}/${g.stacks.length}) stacks=${g.stacks.join(',')} hc/own=${ratio.toFixed(3)} floorShareOfEvFold=${(floor / r.evFold[0]).toFixed(2)} ownApplies=${applies}/169 gradeChanges=${ch} ${first}`);
  }
}
rows.forEach((x) => console.log(x));
console.log(`spots ${spots}, spots with grade changes ${changedSpots}, classes changed ${changedCls}/${totCls}`);
