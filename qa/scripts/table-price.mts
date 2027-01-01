// Decisions graded by the price of the last call (R-3b): npx vite-node qa/scripts/table-price.mts [hands] [start] [avgBb] [seconds] [seed]
import { rng, cardToString } from '../../src/lib/cards';
import { hasRaises, playTable } from '../../src/lib/play/tableHand';
import { dealPlan, defaultRunConfig, RunStart, startRun } from '../../src/lib/tourneyRun';
import { sitePreset, withEventType, withFieldSize } from '../../src/lib/tournament';
import { nodeDeps, preflopOf } from '../../tests/playHelpers';
const [N = '30', start = 'bubble', avg = '20', secs = '100', seed = '1'] = process.argv.slice(2), t0 = Date.now();
const base = withEventType(withFieldSize(sitePreset('gg'), 1000), 'freezeout'), sum: Record<string, number> = {};
for (let h = 0; h < +N && Date.now() - t0 < 1000 * +secs; h++) {
  const st = startRun(base, { ...defaultRunConfig(base), start: start as RunStart, avgBb: +avg }, +seed * 1000 + h), plan = dealPlan(st);
  if (!hasRaises(plan.stacks)) continue;
  const rand = rng(h);
  const v = await playTable(plan, { openBb: 2, sbLimp: true }, {
    // the chip game also near the money: only the streets matter here
    preflop: (g, k) => preflopOf(g, k), solve: nodeDeps(() => 0, { iterations: 8 }).solve, show: () => {},
    choose: async (x) => { const o = x.ask!.options, up = o.findIndex((y) => y.kind === 'raise' || y.kind === 'bet'), stay = o.findIndex((y) => y.kind === 'check' || y.kind === 'call'); const r = rand(); return x.street === 'preflop' ? (r < 0.5 && up >= 0 && x.ask!.toCall < 2.1 ? up : stay) : r < 0.2 && up >= 0 ? up : r < 0.8 || !x.ask!.toCall ? stay : 0; },
  });
  for (const d of v.decisions) {
    const k = d.street === 'preflop' ? 'preflop' : d.grade ? `graded ${d.how ? 'by price' : 'by solution'}: ${d.grade}` : `not: ${d.reason}`;
    sum[k] = (sum[k] ?? 0) + 1;
    if (d.how) console.log(`#${h} ${plan.game.mode} ${plan.cards[plan.heroPos].map(cardToString).join('')} on ${v.board.slice(0, { preflop: 0, flop: 3, turn: 4, river: 5 }[d.street]).map(cardToString).join(' ')} | ${d.title}: ${d.options.map((o, i) => (i === d.chosen ? `[${o.label}]` : o.label)).join(' ')} => ${d.grade ?? d.reason} ${d.lost?.toFixed(2) ?? ''} ${d.how}`);
  }
}
console.log(sum);
