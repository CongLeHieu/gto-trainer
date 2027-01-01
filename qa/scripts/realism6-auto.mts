// Final check of realism-6 (V-7): how often the setting "tự fold tay rác" folds, among the hands the solution folds always. npx vite-node qa/scripts/realism6-auto.mts <hands> <avgBb>
import { playTable, hasRaises } from '../../src/lib/play/tableHand';
import { dealPlan, defaultRunConfig, startRun } from '../../src/lib/tourneyRun';
import { sitePreset, withEventType, withFieldSize } from '../../src/lib/tournament';
import { preflopOf } from '../../tests/playHelpers';
const [N, avg] = process.argv.slice(2).map(Number), base = withEventType(withFieldSize(sitePreset('gg'), 1000), 'freezeout'), until = Date.now() + 75000; let auto = 0, asked = 0, hands = 0; const a: string[] = [], q: string[] = [];
for (let h = 0; h < N && Date.now() < until; h++) {
  const st = startRun(base, { ...defaultRunConfig(base), start: 'mid', avgBb: 10, model: 'chipEV' }, 7000 + h); for (const x of st.seats) if (x) x.chips *= avg / 10;
  const plan = dealPlan(st); if (!hasRaises(plan.stacks)) continue; hands++; let first = true, last: { autoFolded?: boolean } = {};
  const name = `${plan.labels[plan.heroPos]} ${plan.cls[plan.heroPos]}`;
  try { const v = await playTable(plan, { openBb: 2, sbLimp: true, autoFold: true }, { preflop: preflopOf, solve: (async () => { throw new Error('x'); }) as never, show: (v) => { last = v; if (v.autoFolded) throw new Error('enough'); }, choose: async () => { first = false; return 0; } });
    const d = v.decisions[0]; if (!first && d?.freq && d.freq[0] >= 0.995) { asked++; q.push(`${name} ${d.title}: ${d.options.map((o, i) => `${o.label} ${d.loss?.[i]?.toFixed(2)}`).join(', ')}`); } } catch (e) { if ((e as Error).message !== 'enough') throw e; auto++; a.push(name); }
}
console.log({ hands, folded: auto, 'asked although the solution always folds': asked }); console.log(a.join(' | ')); console.log(q.join('\n'));
