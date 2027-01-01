// Invariants of hands with the hero asked before the solve: what was offered must be what the solution and the rules give, and every graded call is checked against the price.
import { rng, cardToString } from '/home/user/gto-trainer/src/lib/cards';
import { hasRaises, playTable } from '/home/user/gto-trainer/src/lib/play/tableHand';
import { dealPlan, defaultRunConfig, RunStart, startRun } from '/home/user/gto-trainer/src/lib/tourneyRun';
import { sitePreset, withEventType, withFieldSize } from '/home/user/gto-trainer/src/lib/tournament';
import { nodeDeps, preflopOf } from '/home/user/gto-trainer/tests/playHelpers';
const [N, start, avg, seed, secs, et='freezeout'] = process.argv.slice(2), t0 = Date.now();
const base = withEventType(withFieldSize(sitePreset('gg'), 1000), et as any);
const sum: Record<string, number> = {}; const inc=(k:string)=>{sum[k]=(sum[k]??0)+1};
for (let h = 0; h < +N && Date.now() - t0 < 1000 * +secs; h++) {
  const plan = dealPlan(startRun(base, { ...defaultRunConfig(base), start: start as RunStart, avgBb: +avg }, +seed * 1000 + h));
  if (!hasRaises(plan.stacks)) { inc('short'); continue; }
  const rand = rng(h), asks: string[] = []; let solving = 0;
  const nd = nodeDeps(() => 0, { iterations: 8 });
  const v = await playTable(plan, { openBb: 2, sbLimp: true }, {
    preflop: (g, k) => preflopOf(g, k), solve: nd.solve,
    show: (x) => { const c = x.seats.reduce((a, y) => a + y.behind, 0) + (x.status === 'done' ? 0 : x.pot), w = plan.stacks.reduce((a, y) => a + y, 0); if (x.status !== 'done' && Math.abs(c - w) > 1e-6) console.log(`#${h} CHIPS ${c} ${w}`); },
    choose: async (x) => {
      const a = x.ask!, o = a.options, up = o.findIndex((y) => y.kind === 'raise' || y.kind === 'bet'), stay = o.findIndex((y) => y.kind === 'check' || y.kind === 'call'), r = rand();
      const s = `${a.street} pot${a.pot.toFixed(1)} call${a.toCall.toFixed(1)} [${o.map((y) => y.label).join(' | ')}] size ${a.size ? a.size.min + '-' + a.size.max.toFixed(1) : '-'} | ${a.ungraded ?? ''} | ${a.note ?? ''}`;
      if (asks[asks.length-1] === s) console.log(`#${h} ASKED TWICE ${s}`);
      asks.push(s); inc(`ask ${a.street}`);
      if (a.toCall > 0 && !o.some((y) => y.kind === 'fold')) console.log(`#${h} NO FOLD ${s}`);
      if (x.street !== 'preflop' && !a.size && !o.some((y) => y.kind === 'allin')) inc('no raise offered');
      return x.street === 'preflop' ? (r < 0.5 && up >= 0 && a.toCall < 2.1 ? up : stay >= 0 ? stay : o.length-1) : r < 0.25 && up >= 0 ? up : r < 0.3 && a.size ? { to: Math.min(a.size.max, Math.round(10 * a.pot * 1.5) / 10 + (a.size.base?.level ?? 0)) } as any : r < 0.8 || !a.toCall ? (stay >= 0 ? stay : o.length-1) : 0;
    },
  });
  const w = plan.stacks.reduce((a, x) => a + x, 0), f = v.result!.final.reduce((a, x) => a + x, 0); if (Math.abs(w - f) > 1e-6) console.log(`#${h} FINAL ${f} ${w}`);
  if (v.decisions.length !== asks.length) console.log(`#${h} decisions ${v.decisions.length} asks ${asks.length}`);
  v.decisions.forEach((d, i) => { const said = asks[i] ?? '', un = / \| [^|]+ \| $/.test(said); inc(d.grade ? `${d.street==='preflop'?'pre':'post'} graded ${d.how ? 'price ' : ''}${d.grade}` : `not: ${d.reason}`);
    if (d.grade && un) console.log(`#${h} GRADED THOUGH SAID NOT: ${said} => ${d.options[d.chosen].label} ${d.grade} ${d.how??''}`);
    if (d.how) console.log(`#${h} ${plan.cards[v.hero].map(cardToString).join('')} on ${v.board.slice(0, { preflop: 0, flop: 3, turn: 4, river: 5 }[d.street]).map(cardToString).join(' ')} ${d.title} ${d.options.map((o, j) => j === d.chosen ? `<${o.label}>` : o.label).join(' ')} => ${d.grade ?? d.reason} ${d.lost?.toFixed(2) ?? ''} ${d.how} || said: ${said.split('|').slice(-2).join('|')} || ${v.acts.filter(x=>x.text!=='Fold').map(x=>`${x.street[0]}${x.seat===v.hero?'*':''}${v.seats[x.seat].label} ${x.text}`).join(', ')}`);
  });
}
console.log(sum, ((Date.now() - t0) / 1000).toFixed(0) + 's');
