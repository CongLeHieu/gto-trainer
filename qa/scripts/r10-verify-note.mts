// When the note on loose raises near the money (RunTable.tsx) shows for a hand that is not weak: the solution plays it. npx vite-node qa/scripts/r10-verify-note.mts <start> <bb> <hands> <how: allin|raise>
import { HAND_CLASSES } from '../../src/lib/hands';
import { rng } from '../../src/lib/cards';
import { hasRaises, playTable } from '../../src/lib/play/tableHand';
import { dealPlan, defaultRunConfig, startRun } from '../../src/lib/tourneyRun';
import { sitePreset, withEventType, withFieldSize } from '../../src/lib/tournament';
import { nodeDeps, preflopOf } from '../../tests/playHelpers';
const [start, avg, N, how] = process.argv.slice(2), t0 = Date.now();
const base = withEventType(withFieldSize(sitePreset('gg'), 1000), 'freezeout'); let shown = 0, strong = 0, n = 0;
for (let h = 0; h < +N && Date.now() - t0 < 110000; h++) {
  const plan = dealPlan(startRun(base, { ...defaultRunConfig(base), start: start as any, avgBb: +avg }, 51000 + h)); if (!hasRaises(plan.stacks)) continue;
  const nd = nodeDeps(() => 0, { iterations: 20 });
  const v = await playTable(plan, { openBb: 2, sbLimp: true }, { preflop: preflopOf, solve: nd.solve, show: () => {}, choose: async (x: any) => { const o = x.ask.options; if (x.street !== 'preflop') return Math.max(0, o.findIndex((y: any) => y.kind === 'check' || y.kind === 'fold')); const i = o.findIndex((y: any) => y.kind === how); return i >= 0 ? i : 0; } } as any);
  for (const d of v.decisions as any[]) { if (d.street !== 'preflop' || !d.grade || !d.loss) continue; n++;
    if (['raise', 'allin'].includes(d.options[d.chosen].kind) && (d.freq?.[d.chosen] || 0) < .05 && (d.lost ?? 0) >= .02 && (d.lost ?? 0) < .5) { shown++; const f = d.options.findIndex((o: any) => o.kind === 'fold'); if (f >= 0 && d.loss[f] > 0.1) { strong++; if (strong <= 12) console.log(HAND_CLASSES[plan.cls[v.hero]].label, v.seats[v.hero].label, d.title, '|', d.grade, d.lost.toFixed(2), d.options.map((o: any, k: number) => `${o.label} ${Math.round(100 * (d.freq?.[k] || 0))}% ${d.loss[k]?.toFixed(2)}`).join(' | ')); } } }
}
console.log({ n, shown, strong });
