// DRILL-1 poker-critic probe: Cấp 1 (default GG = PKO) open shove ranges, ICM+PKO vs ICM without bounties vs chipEV.
import { rng } from '../../src/lib/cards';
import { defaultDrillConfig, drillStageSettings, drillBountyBb } from '../../src/lib/drill';
import { fieldSpot } from '../../src/lib/drillField';
import { levelSpotConfig } from '../../src/lib/drillPolicy';
import { HAND_CLASSES } from '../../src/lib/hands';
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { STUDY_SOLVE, studyReport } from '../../src/lib/study';
import { sitePreset } from '../../src/lib/tournament';
import { m } from '../../tests/helpers';
const s = sitePreset('gg');
const W = HAND_CLASSES.map((h) => h.combos.length); const TOT = 1326;
const pct = (f: number[]) => (100 * f.reduce((a, x, i) => a + x * W[i], 0)) / TOT;
const rand = rng(5);
for (let i = 0; i < 4; i++) {
  const c = levelSpotConfig(defaultDrillConfig(s), 1, s, rand);
  const sp = fieldSpot(s, c, drillStageSettings(s, c), rand);
  const g = sp.game; const node = sp.candidates[0];
  const out: string[] = [];
  for (const [name, gg] of [['ICM+PKO', g], ['ICM', { ...g, bounty: undefined }], ['chipEV', { ...g, mode: 'chipEV' as const, bounty: undefined }]] as const) {
    const res = solveMultiPushFold(m, gg, { ...STUDY_SOLVE, fromSeat: node.opener });
    const r = studyReport(m, gg, res, node);
    out.push(`${name} shove=${pct(r.freq).toFixed(1)}% `);
  }
  let bb1: unknown = '?'; try { bb1 = (drillBountyBb as any)(sp); } catch { /* */ }
  console.log(`pko=${c.pko} hero=${g.stacks.length - node.hero === 3 ? 'BTN' : 'SB'} stacks=${g.stacks.join(',')} bounties=${g.bounty?.units.map((x) => x.toFixed(2)).join(',')} buyIn(bb)=${g.bounty?.buyIn?.toFixed?.(1)} | ${out.join(' | ')}`);
}
