// poker-critic T-A (small): what Cấp 1 deals at a few chipEV early open-shove nodes, and simple players' scores.
// Run: npx vite-node qa/scripts/pc-TA-cap1-small.ts
import { rng } from '../../src/lib/cards';
import { HAND_CLASSES } from '../../src/lib/hands';
import { withFieldSize, sitePreset } from '../../src/lib/tournament';
import { solveMultiPushFold, positionLabels } from '../../src/lib/pushfoldMulti';
import { studyReport, STUDY_SOLVE, effectiveStack } from '../../src/lib/study';
import { defaultDrillConfig, generateSpot, pickDrillNodes, scoreDecision, drillStats, heroDiffBb } from '../../src/lib/drill';
import { clearClasses, dealForLevel, levelConfig } from '../../src/lib/drillLevel';
import { shippedTieMatrix } from '../../tests/helpers';

const m = shippedTieMatrix();
const base = withFieldSize(sitePreset('gg'), 1000);
const c = levelConfig({ ...defaultDrillConfig({ ...base, stage: 'early' }), stage: 'early', model: 'chipEV' }, 1);
const rand = rng(5);
const all: Record<string, any[]> = { majority: [], alwaysFold: [], alwaysShove: [] };
for (let i = 0; i < 4; i++) {
  const sp = generateSpot(base, c, rand);
  const r = pickDrillNodes(sp.candidates, (n) => studyReport(m, sp.game, solveMultiPushFold(m, sp.game, STUDY_SOLVE), n), 1)[0];
  if (!r) continue;
  const cl = clearClasses(r);
  const w = (hs: number[]) => hs.reduce((a, h) => a + HAND_CLASSES[h].combos.length, 0);
  const clPlay = cl.filter((h) => r.freq[h] >= 0.5), clFold = cl.filter((h) => r.freq[h] < 0.5);
  const range = r.freq.reduce((a, f, h) => a + f * HAND_CLASSES[h].combos.length, 0) / 1326;
  const pos = positionLabels(r.stacks.length)[r.node.hero];
  console.log(`\n${pos} eff ${effectiveStack(r.stacks, r.node).toFixed(1)}bb, solver shoves ${(100 * range).toFixed(1)}% combos; clear classes ${cl.length}/169 = ${(100 * w(cl) / 1326).toFixed(1)}% combos; of clear combos shove ${(100 * w(clPlay) / w(cl)).toFixed(1)}%`);
  const edge = (hs: number[], dir: number) => hs.slice().sort((a, b) => dir * (heroDiffBb(r, a) - heroDiffBb(r, b))).slice(0, 6).map((h) => `${HAND_CLASSES[h].label}(${heroDiffBb(r, h).toFixed(2)})`).join(' ');
  console.log(`  weakest clear shoves: ${edge(clPlay, 1)}`);
  console.log(`  strongest clear folds: ${edge(clFold, -1)}`);
  for (let d = 0; d < 300; d++) {
    const dh = dealForLevel(r, 1, 0, rand);
    const mk = (a: 'play' | 'fold') => { const s = scoreDecision(r, dh.cls, a); return { grade: s.grade, ev_loss_bb: s.lossBb, stake_bb: s.stakeBb, ev_loss_icm: s.lossShare }; };
    all.majority.push(mk(r.freq[dh.cls] >= 0.5 ? 'play' : 'fold'));
    all.alwaysFold.push(mk('fold'));
    all.alwaysShove.push(mk('play'));
  }
}
for (const [k, v] of Object.entries(all)) { const s = drillStats(v); console.log(`${k}: Best/Correct ${s.goodPct.toFixed(1)}% accuracy ${s.accuracy.toFixed(1)} ${JSON.stringify(s.counts)}`); }
