// poker-critic B-58: premium dealing (B-60) outside satellites — how often a random-drill ICM node (bubble / ITM / FT,
// GG MTT) is a premium node, and how "hard" the premium-dealt hands are there (share already in hardClasses, share with
// |heroDiffBb| ≥ 1bb = clear), i.e. what the hard-flagged premium deals add to the Cấp 2+ gate window.
import { shippedMatrix } from '../../tests/helpers';
import { sitePreset } from '../../src/lib/tournament';
import { defaultDrillConfig, generateSpot, hardClasses, heroDiffBb } from '../../src/lib/drill';
import { premiumNode, PREMIUM } from '../../src/lib/drillPremium';
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { studyReport, STUDY_SOLVE, pickDrillNodes } from '../../src/lib/study';
import { HAND_CLASSES } from '../../src/lib/hands';
import { rng } from '../../src/lib/cards';
const m = shippedMatrix();
const base = sitePreset('gg');
const nPer = Number(process.argv[2] ?? 12);
const rand = rng(31337);
for (const stage of ['bubble', 'itm', 'finalTable'] as const) {
  const cfg = { ...defaultDrillConfig(base), stage, model: 'icm' as const, pko: false, source: 'random' as const };
  let nodes = 0, prem = 0, premCombos = 0, premHard = 0, premClear = 0;
  const ex: string[] = [];
  for (let i = 0; i < nPer; i++) {
    const sp = generateSpot(base, cfg, rand);
    const res = solveMultiPushFold(m, sp.game, STUDY_SOLVE);
    const rs = pickDrillNodes(sp.candidates, (n) => studyReport(m, sp.game, res, n), 3);
    for (const r of rs) {
      nodes++;
      if (!premiumNode(r)) continue;
      prem++;
      const hard = new Set(hardClasses(r as any));
      for (const h of PREMIUM) {
        const c = HAND_CLASSES[h].combos.length;
        premCombos += c;
        if (hard.has(h)) premHard += c;
        if (Math.abs(heroDiffBb(r as any, h)) >= 1) premClear += c;
      }
      if (ex.length < 3) ex.push(`${r.node.action} ${sp.labels[r.node.hero]} vs ${sp.labels[r.node.opener]} stacks=${sp.game.stacks.join(',')} play=${PREMIUM.map((h) => HAND_CLASSES[h].label + ':' + r.freq[h].toFixed(2) + '/' + heroDiffBb(r as any, h).toFixed(1)).join(' ')}`);
    }
  }
  console.log(`${stage}: nodes ${nodes}, premium nodes ${prem} (${(100 * prem / nodes).toFixed(0)}%), premium combos already hard ${(100 * premHard / Math.max(1, premCombos)).toFixed(0)}%, clear (|Δ| ≥ 1bb) ${(100 * premClear / Math.max(1, premCombos)).toFixed(0)}%`);
  ex.forEach((x) => console.log('   ', x));
}
