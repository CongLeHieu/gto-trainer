// Graded last calls where the villains' ranges are estimates, in volume: the loaders refuse, so every seat plays the rule of thumb. npx vite-node qa/scripts/realism9-lastcalls.mts [hands]
import { rng, cardToString } from '../../src/lib/cards';
import { hasRaises, playTable } from '../../src/lib/play/tableHand';
import { boardStrength } from '../../src/lib/play/tableRules';
import { comboIndex } from '../../src/lib/postflop/postflop';
import { dealPlan, defaultRunConfig, startRun } from '../../src/lib/tourneyRun';
import { sitePreset, withEventType, withFieldSize } from '../../src/lib/tournament';
const base = withEventType(withFieldSize(sitePreset('gg'), 1000), 'freezeout'), sum: Record<string, number> = {}, no = async () => { throw new Error('none'); };
const t0 = Date.now(); let shown = 0;
for (let h = 0; h < +(process.argv[2] ?? 2000) && Date.now() - t0 < 90000; h++) {
  const plan = dealPlan(startRun(base, { ...defaultRunConfig(base), start: 'mid', avgBb: 30, model: 'chipEV' }, 90000 + h)); if (!hasRaises(plan.stacks)) continue;
  let many = 0; const at: number[] = [];
  const v = await playTable(plan, { openBb: 2, sbLimp: true }, { preflop: no as any, solve: no as any, show: () => {}, choose: async (x) => { at.push(x.seats.filter((y) => y.inHand).length); void many; const o = x.ask!.options, i = o.findIndex((y) => y.kind === 'check' || y.kind === 'call'); return i >= 0 ? i : o.length - 1; } });
  v.decisions.forEach((d, i) => {
    if (d.street !== 'river' || !d.how || !/^(Call|All-in)/.test(d.options[d.chosen].label)) return;
    const eq = +(/có (\d+)%/.exec(d.how)?.[1] ?? 0), need = +(/cần (\d+)%/.exec(d.how)?.[1] ?? 0), started = v.acts.filter((a) => a.street === 'river'), bettor = started.find((a) => /^(Bet|All-in)/.test(a.text)), into = bettor ? new Set(started.map((a) => a.seat)).size - 1 : 0;
    const rank = boardStrength(v.board).rank[comboIndex(...plan.cards[v.hero])], k = `river bet into ${Math.min(into, 3)}, his hand beats ${rank > 0.8 ? '80%+' : rank > 0.5 ? '50-80%' : '<50%'} of all`;
    const key = `${k}: ${d.grade ?? 'not graded'}${eq < 1 ? ' (said 0%)' : ''}`; sum[key] = (sum[key] ?? 0) + 1;
    if ((d.grade && d.grade !== 'best' && rank >= 0.5) || (/nhiều người/.test(d.reason ?? '') && !/người/.test(d.title) && new Set(v.acts.filter((a) => a.street === 'flop').map((a) => a.seat)).size === 2 && shown++ < 4)) console.log(`seed ${90000 + h} ${plan.cards[v.hero].map(cardToString).join('')} on ${v.board.map(cardToString).join(' ')} (beats ${(100 * rank).toFixed(0)}% of hands) ${d.title} ${d.options[d.chosen].label}: ${d.grade ?? d.reason} -${d.lost?.toFixed(2)}bb. ${d.how} (need ${need}) villains: ${v.seats.filter((s, q) => s.cards && q !== v.hero).map((s) => s.cards!.map(cardToString).join('')).join(' ')}`);
  });
}
console.log(Object.fromEntries(Object.entries(sum).sort()));
