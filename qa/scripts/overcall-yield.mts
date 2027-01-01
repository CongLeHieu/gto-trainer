// How often the exercise "Gặp shove và call" finds a hand at a table, and the ranges it asks about: npx vite-node qa/scripts/overcall-yield.mts <stage> [tables]
import { rng } from '../../src/lib/cards';
import { dealOvercall, overcallTable } from '../../src/lib/overcallDrill';
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { sitePreset, withEventType, withFieldSize } from '../../src/lib/tournament';
import { defaultRunConfig, onPost, overcallRanges, RunStart } from '../../src/lib/tourneyRun';
import { shippedTieMatrix } from '../../tests/helpers';
const [start = 'mid', tables = '30'] = process.argv.slice(2), s = withEventType(withFieldSize(sitePreset('gg'), 1000), 'freezeout'), m = shippedTieMatrix(), xs: number[][] = [];
for (let i = 1; i <= +tables; i++) {
  const r = rng(i), t = overcallTable(s, { ...defaultRunConfig(s), start: start as RunStart }, r), sol = solveMultiPushFold(m, t.plan.game, {}), d = dealOvercall(t, sol, r);
  if (d) { const q = overcallRanges(sol, d.turn, onPost(d.plan)); xs.push([q.shove, q.call ?? NaN]); }
}
const mean = (k: number) => xs.reduce((a, x) => a + (x[k] || 0), 0) / xs.length;
console.log(start, `hands at ${xs.length} of ${tables} tables; shove ${mean(0).toFixed(0)} %, call ${mean(1).toFixed(0)} % on average`);
