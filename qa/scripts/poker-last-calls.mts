import { rng, cardToString } from '/home/user/gto-trainer/src/lib/cards';
import { hasRaises, playTable } from '/home/user/gto-trainer/src/lib/play/tableHand';
import { dealPlan, defaultRunConfig, startRun } from '/home/user/gto-trainer/src/lib/tourneyRun';
import { sitePreset, withEventType, withFieldSize } from '/home/user/gto-trainer/src/lib/tournament';
import { nodeDeps, preflopOf } from '/home/user/gto-trainer/tests/playHelpers';
const [start, avg, secs, seed] = process.argv.slice(2), t0 = Date.now(), c: any = {};
const base = withEventType(withFieldSize(sitePreset('gg'), 1000), 'freezeout');
for (let h = 0; Date.now() - t0 < 1000 * +secs; h++) {
  const st = startRun(base, { ...defaultRunConfig(base), start: start as any, avgBb: +avg }, +seed * 1000 + h), plan = dealPlan(st);
  if (!hasRaises(plan.stacks)) continue;
  const P = plan.cls[plan.heroPos]; void P;
  const r = rng(h);
  let streets = 0;
  const v = await playTable(plan, { openBb: 2, sbLimp: true }, { preflop: (g, k) => preflopOf(g, k), solve: nodeDeps(() => 0, { iterations: 30 }).solve, show: () => {},
    choose: async (x) => { const o = x.ask!.options; const stay = o.findIndex((y) => y.kind === 'check' || y.kind === 'call'); if (x.street === 'preflop') return x.ask!.toCall > 4 ? 0 : stay; streets++; return r() < 0.15 && x.ask!.toCall ? 0 : stay; } });
  for (const d of v.decisions) { if (d.street === 'preflop') continue;
    const f = d.options.find((o) => o.kind === 'call'); const k = !f ? 'nocall' : d.grade ?? d.reason; c[k!] = (c[k!] ?? 0) + 1;
    if (f) console.log(`#${h} ${plan.cards[plan.heroPos].map(cardToString).join('')} ${v.board.slice(0, ({ flop: 3, turn: 4, river: 5 } as any)[d.street]).map(cardToString).join(' ')} ${d.title} chipneed ${(100 * f.adds / (d.pot + f.adds)).toFixed(0)} ${d.options.map((o, i) => (i === d.chosen ? `[${o.label}]` : o.label)).join(' ')} => ${d.grade ?? 'none:' + d.reason} ${d.lost?.toFixed(2) ?? ''} ${d.how ?? ''}`); }
}
console.log(c);
