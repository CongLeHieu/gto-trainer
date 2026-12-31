// Plays hands of the tournament run with small raises in Node (R-3): npx vite-node qa/scripts/table-sim.mts [hands] [avgBb] [flop iterations] [seed] [loose]
// Prints every hand, checks the chips and sums up times, grades and how pots are played.
import { rng } from '../../src/lib/cards';
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { hasRaises, playTable, TableView } from '../../src/lib/play/tableHand';
import { dealPlan, defaultRunConfig, startRun } from '../../src/lib/tourneyRun';
import { sitePreset, withEventType, withFieldSize } from '../../src/lib/tournament';
import { nodeDeps, preflopOf } from '../../tests/playHelpers';
import { shippedTieMatrix } from '../../tests/helpers';
const N = +(process.argv[2] ?? 10), avg = +(process.argv[3] ?? 30), it = +(process.argv[4] ?? 10), seed = +(process.argv[5] ?? 1), loose = process.argv[6] === 'loose';
const base = withEventType(withFieldSize(sitePreset('gg'), 1000), 'freezeout'), m = shippedTieMatrix(), pf: number[] = [], grades: Record<string, number> = {}, kinds: Record<string, number> = {};
for (let h = 0; h < N; h++) {
  const st = startRun(base, { ...defaultRunConfig(base), start: 'mid', avgBb: 10, model: 'chipEV' }, seed * 1000 + h);
  for (const x of st.seats) if (x) x.chips *= avg / 10;
  const plan = dealPlan(st);
  if (!hasRaises(plan.stacks)) { console.log('short table'); continue; }
  const sol = solveMultiPushFold(m, plan.game, { evs: false, maxIterations: 40 }), rand = rng(h), flops: string[] = [];
  const deps = nodeDeps(() => 0, { iterations: it, onSolve: (ms, b, e) => { flops.push(`${b}:${(ms / 1000).toFixed(1)}s@${e.toFixed(1)}%`); } });
  let last: TableView | null = null, solveMs = 0;
  const v = await playTable(plan, { openBb: base.open.openBb, sbLimp: base.open.sb === 'limpRaise', strat: { push: sol.push, call: sol.call, forced: sol.forced } as never }, {
    preflop: async (g, k) => { const t = Date.now(), r = await preflopOf(g, k); solveMs = Math.max(solveMs, Date.now() - t); return r; }, solve: deps.solve,
    // a hero who mostly checks, calls and raises small
    choose: async (x) => { const o = x.ask!.options, pick = o.findIndex((y) => y.kind === 'check' || y.kind === 'call'), up = o.findIndex((y) => y.kind === 'raise' || y.kind === 'bet'); const r = rand(); return loose ? (r < 0.3 && up >= 0 ? up : r < 0.9 ? pick : 0) : r < 0.15 && up >= 0 ? up : r < 0.5 ? pick : 0; },
    show: (x) => { last = x; const chips = x.seats.reduce((a, y) => a + y.behind, 0) + (x.status === 'done' ? 0 : x.pot), want = plan.stacks.reduce((a, y) => a + y, 0); if (x.status !== 'done' && Math.abs(chips - want) > 1e-6) throw new Error(`chips ${chips} ${want}`); },
  });
  void last; pf.push(solveMs);
  const sum = v.result!.final.reduce((a, x) => a + x, 0), want = plan.stacks.reduce((a, x) => a + x, 0);
  if (Math.abs(sum - want) > 1e-6 || v.result!.final.some((x) => x < -1e-9)) throw new Error(`final ${sum} ${want}`);
  for (const d of v.decisions) grades[d.grade ?? `none: ${d.reason}`] = (grades[d.grade ?? `none: ${d.reason}`] ?? 0) + 1;
  const inFlop = new Set(v.acts.filter((a) => a.street === 'flop').map((a) => a.seat)).size; const k = v.acts.every((a) => a.street === 'preflop') ? 'no street played' : `flop ${inFlop} players`; kinds[k] = (kinds[k] ?? 0) + 1;
  console.log(`#${h} hero ${plan.labels[plan.heroPos]} ${plan.stacks.map((x) => x.toFixed(0)).join('/')} pf ${(solveMs / 1000).toFixed(1)}s solves ${flops.join(',')}\n   ${v.acts.map((a, i) => `${i && v.acts[i - 1].street !== a.street ? `| ${a.street} ` : ''}${a.seat === v.hero ? '*' : ''}${v.seats[a.seat].label} ${a.text}`).filter((x) => !/^\S+ Fold$/.test(x)).join(', ')} => ${v.result!.pots.map((x) => `${x.amount.toFixed(1)}:${x.winners.map((w) => v.seats[w].label)}`).join(' ')}\n   ${v.decisions.map((d) => `[${d.title}: ${d.options[d.chosen].label} ${d.grade ?? d.reason}${d.loss ? ` -${d.loss[d.chosen]?.toFixed(2)}` : ''}]`).join(' ')}`);
}
console.log(grades, kinds, 'slowest preflop solve', Math.max(...pf), 'ms');
