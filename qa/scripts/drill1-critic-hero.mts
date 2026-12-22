// DRILL-1 poker-critic probe: hero stack of the extra hands per solve vs the configured "Stack của bạn" range; urgent plan bias.
import { rng } from '../../src/lib/cards';
import { defaultDrillConfig, drillStageSettings } from '../../src/lib/drill';
import { fieldSpot } from '../../src/lib/drillField';
import { levelSpotConfig } from '../../src/lib/drillPolicy';
import { drillSolvePlan } from '../../src/lib/pushfoldMulti';
import { sitePreset } from '../../src/lib/tournament';
const s = sitePreset('gg');
for (const level of [null, 2, 4] as const) {
  const rand = rng(9);
  let out = 0, tot = 0, deep = 0, outU = 0, totU = 0; const pos: Record<string, number> = {};
  for (let i = 0; i < 2000; i++) {
    const c = level === null ? defaultDrillConfig(s) : levelSpotConfig(defaultDrillConfig(s), level, s, rand);
    const sp = fieldSpot(s, c, drillStageSettings(s, c), rand);
    const n = sp.game.stacks.length;
    for (const [urgent, nodes] of [[false, drillSolvePlan(sp.candidates, 3).nodes.slice(0, 3)], [true, drillSolvePlan(sp.candidates, 1).nodes.slice(0, 3)]] as const) {
      nodes.forEach((x, j) => {
        if (j === 0) return;
        const h = sp.game.stacks[x.hero];
        const o = h < c.minBb || h > c.maxBb;
        if (urgent) { totU++; if (o) outU++; const k = x.hero >= n - 3 ? ['BTN', 'SB', 'BB'][x.hero - (n - 3)] : 'early'; pos[k] = (pos[k] ?? 0) + 1; }
        else { tot++; if (o) out++; if (h > 30) deep++; }
      });
    }
  }
  console.log(`level ${level}: extra hands with hero stack outside the configured range: ${(100 * out / tot).toFixed(1)}% (hero >30bb: ${(100 * deep / tot).toFixed(1)}%); urgent: ${(100 * outU / totU).toFixed(1)}%; urgent extras hero pos`, Object.entries(pos).map(([k, v]) => `${k}=${(100 * v / totU).toFixed(0)}%`).join(' '));
}
