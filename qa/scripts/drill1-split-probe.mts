// DRILL-1 probe: time one part (argv[2] of argv[3]) of a mid-stage ICM payoff table; run parts as parallel processes
// to see how the split scales on this host. Usage: npx tsx qa/scripts/drill1-split-probe.mts <part> <parts>
import { rng } from '../../src/lib/cards';
import { defaultDrillConfig, drillStageSettings } from '../../src/lib/drill';
import { fieldSpot } from '../../src/lib/drillField';
import { levelSpotConfig } from '../../src/lib/drillPolicy';
import { icmPartEquity } from '../../src/lib/icm';
import { icmBudget, icmOutcomes, splitByCost } from '../../src/lib/pushfoldMulti';
import { sitePreset } from '../../src/lib/tournament';

const part = +(process.argv[2] ?? 0), parts = +(process.argv[3] ?? 1);
const s = sitePreset('gg');
const rand = rng(42);
const c = levelSpotConfig(defaultDrillConfig(s), 1, s, rand);
const g = fieldSpot(s, c, drillStageSettings(s, c), rand).game;
const lists = splitByCost(icmOutcomes(g), parts)[part];
const t = performance.now();
icmPartEquity({ payouts: g.payouts!, field: g.field, budget: icmBudget(g), lists });
console.log(`part ${part}/${parts}: ${lists.length} lists ${(performance.now() - t).toFixed(0)} ms`);
