// DRILL-1 poker-critic probe: field-table realism and drillSolvePlan position bias (no solves).
import { rng } from '../../src/lib/cards';
import { defaultDrillConfig, drillStageSettings } from '../../src/lib/drill';
import { fieldSpot } from '../../src/lib/drillField';
import { levelSpotConfig } from '../../src/lib/drillPolicy';
import { drillSolvePlan } from '../../src/lib/pushfoldMulti';
import { sitePreset } from '../../src/lib/tournament';

const s = sitePreset('gg');
console.log('gg fieldSize', s.fieldSize, 'paid', s.payouts?.length ?? '?', 'table', s.tableSize);
const N = +(process.argv[2] ?? 2000);
for (const level of [null, 1, 2, 3, 4] as const) {
  const rand = rng(7);
  const base = defaultDrillConfig(s);
  const desig: Record<string, number> = {}, drilled: Record<string, number> = {}, fullDrilled: Record<string, number> = {};
  let sumOther = 0, nOther = 0, gt20 = 0, gt40 = 0, heroShortest = 0, tables = 0, under5 = 0, maxSum = 0, leftSum = 0;
  const avgs: number[] = [];
  for (let i = 0; i < N; i++) {
    const c = level === null ? base : levelSpotConfig(base, level, s, rand);
    const st = drillStageSettings(s, c);
    const sp = fieldSpot(s, c, st, rand);
    const g = sp.game; const n = g.stacks.length;
    const lab = (k: number) => `${n}:${k === n - 2 ? 'SB' : k === n - 3 ? 'BTN' : k === n - 1 ? 'BB' : 'k' + k}`;
    const d = sp.candidates[0];
    const heroSt = g.stacks[d.hero];
    const others = g.stacks.filter((_, k) => k !== d.hero);
    tables++; leftSum += sp.settings.playersLeft;
    avgs.push(st.avgStackBb);
    others.forEach((x) => { sumOther += x / st.avgStackBb; nOther++; if (x < 5) under5++; });
    if (others.some((x) => x > 20)) gt20++;
    if (others.some((x) => x > 40)) gt40++;
    if (others.every((x) => x >= heroSt)) heroShortest++;
    maxSum += Math.max(...others) / st.avgStackBb;
    const key = `${d.action}@${lab(d.hero)}`; desig[key] = (desig[key] ?? 0) + 1;
    const plan = drillSolvePlan(sp.candidates, 3);
    for (const x of plan.nodes.slice(0, 3)) { const k2 = `${x.action}@${lab(x.hero)}`; drilled[k2] = (drilled[k2] ?? 0) + 1; }
    for (const x of sp.candidates.slice(0, 3)) { const k2 = `${x.action}@${lab(x.hero)}`; fullDrilled[k2] = (fullDrilled[k2] ?? 0) + 1; }
  }
  const fmt = (o: Record<string, number>) => { const t = Object.values(o).reduce((a, b) => a + b, 0); return Object.entries(o).sort().map(([k, v]) => `${k}=${(100 * v / t).toFixed(1)}`).join(' '); };
  console.log(`\n== level ${level} (avgs ${[...new Set(avgs)].join('/')}, mean left ${(leftSum / tables).toFixed(0)})`);
  console.log(`  non-hero mean/A=${(sumOther / nOther).toFixed(3)} maxSeat/A=${(maxSum / tables).toFixed(2)} tables w/ seat>20bb=${(100 * gt20 / tables).toFixed(1)}% >40bb=${(100 * gt40 / tables).toFixed(1)}% heroShortest=${(100 * heroShortest / tables).toFixed(1)}% seats<5bb=${(100 * under5 / nOther).toFixed(1)}%`);
  console.log('  designated:', fmt(desig));
  console.log('  first3 via plan (sub-game):', fmt(drilled));
  console.log('  first3 candidates order (pre-DRILL-1):', fmt(fullDrilled));
}
