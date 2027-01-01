// Run of "Chơi cả giải" near the money: post-flop grades of two-player pots, grades shown without numbers (freq null), how often the villain in the BB folds to a small open.
//   npx vite-node qa/scripts/r10-realism-run.mts <hands> <start> <avgBb> <seed> <seconds> <iterations>
import { rng, cardToString } from '../../src/lib/cards';
import { hasRaises, playTable } from '../../src/lib/play/tableHand';
import { dealPlan, defaultRunConfig, RunStart, startRun } from '../../src/lib/tourneyRun';
import { sitePreset, withEventType, withFieldSize } from '../../src/lib/tournament';
import { nodeDeps, preflopOf } from '../../tests/playHelpers';
const [N, start, avg, seed, secs, it] = process.argv.slice(2), t0 = Date.now();
const base = withEventType(withFieldSize(sitePreset('gg'), 1000), 'freezeout'), sum: Record<string, number> = {}, inc = (k: string) => { sum[k] = (sum[k] ?? 0) + 1; };
for (let h = 0; h < +N && Date.now() - t0 < 1000 * +secs; h++) {
  const plan = dealPlan(startRun(base, { ...defaultRunConfig(base), start: start as RunStart, avgBb: +avg }, +seed * 1000 + h));
  if (!hasRaises(plan.stacks)) { inc('short'); continue; }
  const rand = rng(h), nd = nodeDeps(() => 0, { iterations: +it });
  const v = await playTable(plan, { openBb: 2, sbLimp: true }, { preflop: preflopOf, solve: nd.solve, show: () => {},
    choose: async (x) => { const a = x.ask!, o = a.options, up = o.findIndex((y) => y.kind === 'raise' || y.kind === 'bet'), stay = o.findIndex((y) => y.kind === 'check' || y.kind === 'call'), r = rand();
      if (x.street === 'preflop') return r < 0.35 && up >= 0 && a.toCall < 1.1 ? up : a.toCall < 6 && stay >= 0 ? stay : 0;
      return r < 0.3 && up >= 0 ? up : r < 0.8 || !a.toCall ? Math.max(0, stay) : 0; } });
  const bb = v.seats.length - 1, pre = v.acts.filter((a) => a.street === 'preflop'), i = pre.findIndex((a) => a.seat === bb), before = pre.slice(0, i).filter((a) => a.text !== 'Fold');
  if (i >= 0 && bb !== v.hero && before.length === 1 && /^Raise 2bb/.test(before[0].text)) inc(`BB answers one 2bb open: ${pre[i].text.replace(/ .*/, '')}`);
  for (const d of v.decisions) if (d.street !== 'preflop') {
    inc(d.grade ? `post graded ${d.grade}` : `post not: ${d.reason}`); if (d.grade && !d.freq) inc('post graded, freq null');
    if (d.grade) console.log(`#${h} ${plan.cards[v.hero].map(cardToString).join('')} on ${v.board.slice(0, { flop: 3, turn: 4, river: 5 }[d.street as 'flop']).map(cardToString).join(' ')} ${d.title} => ${d.grade} ${d.options.map((o, j) => `${j === d.chosen ? '*' : ''}${o.label} ${d.freq ? Math.round(100 * d.freq[j]) + '%' : '-'} (${d.loss?.[j]?.toFixed(2)})`).join(' | ')}${d.how ? ' || ' + d.how : ''} || ${pre.filter((x) => x.text !== 'Fold').map((x) => `${x.seat === v.hero ? '*' : ''}${v.seats[x.seat].label} ${x.text}`).join(', ')} [me ${plan.stacks[v.hero].toFixed(0)}]`);
  }
}
console.log(sum, ((Date.now() - t0) / 1000).toFixed(0) + 's');
