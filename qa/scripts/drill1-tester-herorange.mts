// DRILL-1 tester: share of the first 3 field-spot candidates (≈ the hands drilled per solve) whose hero is outside the
// configured hero range. Usage: npx vite-node qa/scripts/drill1-tester-herorange.mts
import { rng } from '../../src/lib/cards';
import { defaultDrillConfig, drillStageSettings } from '../../src/lib/drill';
import { fieldSpot } from '../../src/lib/drillField';
import { levelSpotConfig } from '../../src/lib/drillPolicy';
import { sitePreset } from '../../src/lib/tournament';
const gg = sitePreset('gg');
for (const lv of [null, 2, 3, 4] as const) {
  const rand = rng(7);
  let out = 0, tot = 0, maxV = 0;
  for (let i = 0; i < 400; i++) {
    const base = { ...defaultDrillConfig(gg), stage: 'bubble' as const, model: 'icm' as const };
    const c = lv === null ? base : levelSpotConfig(base, lv, gg, rand);
    const sp = fieldSpot(gg, c, drillStageSettings(gg, c), rand);
    for (const node of sp.candidates.slice(0, 3)) {
      const v = sp.game.stacks[node.hero];
      tot++;
      if (v < c.minBb || v > c.maxBb) { out++; maxV = Math.max(maxV, v); }
    }
  }
  console.log(`${lv === null ? 'Tự chọn bubble 5–15' : 'Cấp ' + lv}: ${out}/${tot} = ${(100 * out / tot).toFixed(0)}% of first-3 candidates outside the hero range, max ${maxV}bb`);
}
