// DRILL-1 probe: per-evaluation time of the ICM payoff table of the drill.payoffs.split3 seeds (9-max PKO bubble).
// Usage: npx tsx qa/scripts/drill1-payoff-probe.mts [seed]
import { rng } from '../../src/lib/cards';
import { defaultDrillConfig, generateSpot } from '../../src/lib/drill';
import { icmSortedEquity } from '../../src/lib/icm';
import { icmBudget, icmOutcomes, icmStates, listScheduleMakespan, poolOrder } from '../../src/lib/pushfoldMulti';
import { sitePreset, withFieldSize } from '../../src/lib/tournament';

const base = withFieldSize(sitePreset('gg'), 1000);
const c = { ...defaultDrillConfig(base), stage: 'bubble' as const, model: 'icm' as const, tableSize: 9, pko: true, stacks: 'random' as const, minBb: 5, maxBb: 15, nodes: ['open', 'call'] as ('open' | 'call')[] };
for (const s of process.argv.slice(2).map(Number)) {
  const g = generateSpot(base, c, rng(s)).game;
  const lists = poolOrder(g, icmOutcomes(g));
  const times: number[] = [];
  const budget = icmBudget(g);
  let tot = 0;
  const rows: string[] = [];
  for (const f of lists) {
    const t = performance.now();
    const r = icmSortedEquity(f, g.payouts!, g.field, budget);
    const dt = performance.now() - t;
    tot += dt;
    times.push(dt);
    const alive = f.filter((x) => x > 0).length;
    rows.push(`${alive} ${dt.toFixed(0)}ms ${r.approx ? 'approx' : ''} states=${(Math.min(budget, icmStates(alive, g.field ?? [], g.payouts!.length, budget)) / 1e6).toFixed(2)}M`);
  }
  console.log(`seed ${s}: ${lists.length} lists, budget ${(budget / 1e6).toFixed(2)}M, total ${tot.toFixed(0)} ms, makespan(3) ${listScheduleMakespan(times, 3).toFixed(0)} ms, makespan(4) ${listScheduleMakespan(times, 4).toFixed(0)} ms, field groups ${JSON.stringify(g.field)}`);
  const by = new Map<string, number[]>();
  for (const r of rows) { const [a, t] = r.split(' '); by.set(a, [...(by.get(a) ?? []), parseFloat(t)]); }
  console.log([...by].map(([a, ts]) => `alive ${a}: ${ts.length} lists, avg ${(ts.reduce((x, y) => x + y, 0) / ts.length).toFixed(0)} ms, max ${Math.max(...ts).toFixed(0)}`).join('\n'));
}
