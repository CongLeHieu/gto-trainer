// DRILL-1 poker-critic probe: mid stage in a satellite (stars preset -> satellite): ICM vs chipEV.
import { rng } from '../../src/lib/cards';
import { defaultDrillConfig, drillStageSettings, pushFoldNodeOk, nodesOf } from '../../src/lib/drill';
import { fieldSpot } from '../../src/lib/drillField';
import { HAND_CLASSES } from '../../src/lib/hands';
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { STUDY_SOLVE, studyReport } from '../../src/lib/study';
import { sitePreset, withEventType } from '../../src/lib/tournament';
import { m } from '../../tests/helpers';
const s = withEventType(sitePreset('stars'), 'satellite');
console.log('satellite seats', s.seats, 'field', s.fieldSize, 'payouts', s.payouts?.length);
const W = HAND_CLASSES.map((h) => h.combos.length);
const TOT = W.reduce((a, b) => a + b, 0);
const pct = (f: number[]) => (100 * f.reduce((a, x, i) => a + x * W[i], 0)) / TOT;
const stage = (process.argv[2] ?? 'mid') as 'mid' | 'bubble' | 'itm';
const N = +(process.argv[3] ?? 5);
const rand = rng(+(process.argv[4] ?? 3));
const agg = { open: { flip: 0, dw: 0, n: 0, tighter: 0 }, call: { flip: 0, dw: 0, n: 0, tighter: 0 } };
let maxFlip = 0;
for (let i = 0; i < N; i++) {
  const c = { ...defaultDrillConfig(s), stage, stacks: 'field' as const, model: 'icm' as const, pko: false, nodes: ['open', 'call'] as ('open' | 'call')[] };
  const sp = fieldSpot(s, c, drillStageSettings(s, c), rand);
  const gI = sp.game; const gC = { ...gI, mode: 'chipEV' as const };
  const rI = solveMultiPushFold(m, gI, STUDY_SOLVE), rC = solveMultiPushFold(m, gC, STUDY_SOLVE);
  const n = gI.stacks.length;
  const nodes = [...nodesOf(n, 'open'), ...nodesOf(n, 'call')].filter((x) => pushFoldNodeOk(gI.stacks, x));
  for (const node of nodes) {
    const a = studyReport(m, gI, rI, node), b = studyReport(m, gC, rC, node);
    if (a.rare || b.rare || a.forced) continue;
    let flip = 0; a.freq.forEach((f, h) => { if ((f >= 0.5) !== (b.freq[h] >= 0.5)) flip += W[h]; });
    const t = agg[node.action]; t.n++; t.flip += (100 * flip) / TOT; const dw = pct(b.freq) - pct(a.freq); t.dw += dw; if (dw > 0) t.tighter++;
    maxFlip = Math.max(maxFlip, (100 * flip) / TOT);
  }
  console.log(`spot ${i}: left=${sp.settings.playersLeft} stacks=${gI.stacks.join(',')}`);
}
for (const k of ['open', 'call'] as const) {
  const t = agg[k];
  console.log(`${stage} ${k}: nodes=${t.n} mean combo-% flipped=${(t.flip / t.n).toFixed(2)} mean width chipEV−ICM=${(t.dw / t.n).toFixed(2)} pts, ICM tighter in ${t.tighter}/${t.n}`);
}
console.log('max flip % on one node', maxFlip.toFixed(2));
