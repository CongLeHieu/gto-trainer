// DRILL-1 poker-critic probe: independent check of the sub-game claim on fresh seeds (ICM PKO itm / FT bubble).
import { rng } from '../../src/lib/cards';
import { defaultDrillConfig, drillStageSettings } from '../../src/lib/drill';
import { fieldSpot } from '../../src/lib/drillField';
import { levelSpotConfig } from '../../src/lib/drillPolicy';
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { STUDY_SOLVE } from '../../src/lib/study';
import { sitePreset } from '../../src/lib/tournament';
import { m } from '../../tests/helpers';
const s = sitePreset('gg');
const rand = rng(1234);
for (let i = 0; i < 3; i++) {
  const c = levelSpotConfig(defaultDrillConfig(s), 3, s, rand);
  const g = fieldSpot(s, c, drillStageSettings(s, c), rand).game;
  const full = solveMultiPushFold(m, g, STUDY_SOLVE);
  const from = 2 + i;
  const sub = solveMultiPushFold(m, g, { ...STUDY_SOLVE, fromSeat: from });
  let maxd = 0;
  for (let k = from; k < g.stacks.length - 1; k++) {
    full.push[k].forEach((x, h) => (maxd = Math.max(maxd, Math.abs(x - sub.push[k][h]))));
    full.call[k].forEach((row, j) => row.forEach((x, h) => (maxd = Math.max(maxd, Math.abs(x - sub.call[k][j][h])))));
    maxd = Math.max(maxd, Math.abs(full.evs!.pushFold[k] - sub.evs!.pushFold[k]));
  }
  console.log(`${c.stage}${c.ftBubble ? '+ftb' : ''} stacks=${g.stacks.join(',')} from=${from} max|Δ|=${maxd} approx full/sub=${full.icmApprox}/${sub.icmApprox} conv full=${full.converged} sub=${sub.converged}`);
}
