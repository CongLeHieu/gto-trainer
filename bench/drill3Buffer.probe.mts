// DRILL-3 perf probe: hands and solve cost per background drill solve, this tree vs a control tree, interleaved.
// Usage: node node_modules/vite-node/vite-node.mjs bench/drill3Buffer.probe.mts <controlRoot> <case,...> <solves> <out.json> [seed]   cases: L1 (default PKO), L1fz (freezeout), L4, sat
import { writeFileSync } from 'node:fs';
import { m } from '../tests/helpers';
const [ctrl, cases, N, out, seed = '31'] = process.argv.slice(2);
const load = async (r: string) => {
  const g = async (x: string): Promise<any> => import(/* @vite-ignore */ `${r}/src/lib/${x}.ts`);
  const [cards, drill, field, sat, lvl, pol, pf, study, t, icm] = await Promise.all(['cards', 'drill', 'drillField', 'drillSatellite', 'drillLevel', 'drillPolicy', 'pushfoldMulti', 'study', 'tournament', 'icm'].map(g));
  return { cards, drill, field, sat, lvl, pol, pf, study, t, icm };
};
const builds: Record<string, any> = { main: await load(ctrl), branch: await load(new URL('..', import.meta.url).pathname.replace(/\/$/, '')) };
const cpu = () => { const c = process.cpuUsage(); return (c.user + c.system) / 1000; };
const rows: any[] = [];
for (const cs of cases.split(',')) {
  const st: Record<string, any> = {};
  for (const b of Object.keys(builds)) st[b] = { given: { open: 0, call: 0 }, rand: builds[b].cards.rng(+seed) };
  for (let i = 0; i < +N; i++) for (const b of Object.keys(builds)) {
    const L = builds[b], { given, rand } = st[b];
    let s = L.t.sitePreset('gg');
    if (cs === 'sat') s = L.t.withFieldSize(L.t.withEventType(s, 'satellite'), 100);
    if (cs === 'L1fz') s = L.t.withEventType(s, 'freezeout');
    const d = { ...L.drill.defaultDrillConfig(s), nodes: ['open', 'call'] };
    const level = cs.startsWith('L1') ? 1 : cs === 'L4' ? 4 : null;
    const base = level ? L.pol.levelSpotConfig(d, level, s, rand) : { ...d, stage: 'bubble', model: 'icm' };
    const cfg = L.pol.balancedNodes ? { ...base, nodes: L.pol.balancedNodes(base.nodes, given, rand) } : base;
    const stage = L.drill.drillStageSettings(s, cfg);
    const satS = L.drill.satelliteScenario(stage, cfg);
    const sp = satS ? L.sat.satelliteSpot(s, cfg, stage, rand) : L.field.fieldSpot(s, cfg, stage, rand);
    const g = sp.game, plan = L.pf.drillSolvePlan(sp.candidates, 3);
    const lists = L.pf.icmOutcomes(g, L.pf.subgameFrom(g.stacks.length, plan.fromSeat)), budget = L.pf.icmBudget(g);
    const states = L.pf.icmWorkStates(g, lists, budget);
    const t0 = cpu();
    const r = L.icm.icmPartEquity({ payouts: g.payouts, field: g.field, budget, lists });
    const pay = cpu() - t0, t1 = cpu();
    const res = L.pf.solveMultiPushFold(m, g, { ...L.study.STUDY_SOLVE, fromSeat: plan.fromSeat, icm: { table: new Map(lists.map((f: number[], j: number) => [L.pf.stackKey(f), r.eqs[j]])), approx: r.approx } });
    const skip = satS || b === 'branch';
    const picked = L.study.pickDrillNodes(plan.nodes, (n: any) => L.study.studyReport(m, g, res, n), 3, skip);
    const hands = level === 1 ? picked.filter((x: any) => L.lvl.level1Dealable(x)) : picked;
    for (const h of hands) given[h.node.action]++;
    const row = { cs, b, i, seats: g.stacks.length, node: sp.candidates[0], hero: +g.stacks[sp.candidates[0].hero].toFixed(1), planned: Math.min(3, plan.nodes.length), picked: picked.length, hands: hands.length, states: +(states / 1e6).toFixed(1), it: res.iterations.reduce((a: number, x: number) => a + x, 0), pay: Math.round(pay), cfr: Math.round(cpu() - t1) };
    rows.push(row); console.log(JSON.stringify(row));
  }
}
writeFileSync(out, JSON.stringify(rows));
