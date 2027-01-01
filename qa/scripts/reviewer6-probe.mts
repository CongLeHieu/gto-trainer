// Reviewer probes of run hands (realism-6): npx vite-node qa/scripts/reviewer6-probe.mts
import { playTable, TableView, TableDeps } from '../../src/lib/play/tableHand';
import { tableRecord } from '../../src/lib/play/tableRun';
import { dealPlan, defaultRunConfig, startRun, parseRun, HandPlan } from '../../src/lib/tourneyRun';
import { sitePreset, withEventType, withFieldSize } from '../../src/lib/tournament';
import { classOf } from '../../src/lib/hands';
import { nodeDeps, preflopOf } from '../../tests/playHelpers';
import type { Choice } from '../../src/lib/play/playHand';
const base = withEventType({ ...withFieldSize(sitePreset('gg'), 1000), tableSize: 6 }, 'freezeout');
const mk = (seed: number, avgBb = 30) => { const st = startRun(base, { ...defaultRunConfig(base), start: 'mid', avgBb, model: 'chipEV' }, seed); return { st, plan: dealPlan(st) }; };
const deps = (choose: (v: TableView) => Choice, iterations = 3): TableDeps => ({ preflop: (g, k) => preflopOf(g, k), solve: nodeDeps(() => 0, { iterations }).solve, choose: async (v) => choose(v), show: () => {} });
const rules = { openBb: 2, sbLimp: true };
// 1. own size of a 3-bet within 20% of the solution's
let n = 0;
for (let seed = 1; seed < 60 && n < 4; seed++) {
  const { st, plan } = mk(seed);
  let typed = -1, std = 0, to = 0, stop = false;
  const v = await playTable(plan, rules, deps((x) => {
    const a = x.ask!, r = a.options.findIndex((o) => o.kind === 'raise');
    if (!stop && a.street === 'preflop' && a.toCall > 0 && x.acts.some((y) => y.text.startsWith('Raise')) && r >= 0 && a.size && !a.ungraded) {
      std = a.options[r].adds + x.seats[x.hero].bet; to = Math.round(10 * (std + 0.5)) / 10; typed = x.decisions.length; stop = true;
      if (to <= a.size.max) return { to };
    }
    stop = stop || a.toCall === 0; return 0;
  })).catch((e) => { console.log('ERR', seed, (e as Error).message); return null; });
  if (!v || typed < 0) continue;
  n++;
  const d = v.decisions[typed], rec = tableRecord(st, plan, v);
  console.log('own 3-bet', { seed, std, to, grade: d.grade, lost: d.lost, loss: d.loss, options: d.options.map((o) => o.label), chosen: d.chosen, storedGraded: rec.table!.decisions.length, storedUngraded: rec.table!.frees.length });
}
// 2. tiny stack left behind on the flop
for (const left of [0.005, 0.025, 0.06, 0.3]) {
  const { plan } = mk(3);
  const stacks = [...plan.stacks]; const p: HandPlan = { ...plan, stacks, heroPos: 5 };
  const sb = nodeDeps(() => 0, { iterations: 3 });
  try {
    const r = new Float64Array(1326).fill(1);
    const { liveFlop } = await import('../../src/lib/play/tableHand');
    const s = await sb.solve(liveFlop({ board: [0, 5, 10], pot: 20, stack: left, ranges: [r, r] }, true), { targetExploitability: 1, maxIterations: 3, maxMs: 5000 });
    console.log('stack', left, 'ok', s.sol.exploitability);
  } catch (e) { console.log('stack', left, (e as Error).message); }
  void p;
}
// 3. a stored run without settings.open / with a bad one
{ const { st } = mk(1); const raw = JSON.parse(JSON.stringify(st)); delete raw.settings.open; console.log('parseRun without open accepted:', parseRun(raw) !== null); }
