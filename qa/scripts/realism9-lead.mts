// The hero leads a heads-up flop into the raiser and calls an all-in raise: what the screen says about the call. npx vite-node qa/scripts/realism9-lead.mts
import { cardToString } from '../../src/lib/cards';
import { hasRaises, playTable } from '../../src/lib/play/tableHand';
import { dealPlan, defaultRunConfig, startRun } from '../../src/lib/tourneyRun';
import { sitePreset, withEventType, withFieldSize } from '../../src/lib/tournament';
const base = withEventType(withFieldSize(sitePreset('gg'), 1000), 'freezeout'), no = async () => { throw new Error('none'); }, sum: Record<string, number> = {};
let shown = 0;
for (let h = 0; h < 4000; h++) {
  const plan = dealPlan(startRun(base, { ...defaultRunConfig(base), start: 'mid', avgBb: 20, model: 'chipEV' }, 70000 + h)); if (!hasRaises(plan.stacks)) continue;
  const v = await playTable(plan, { openBb: 2, sbLimp: true }, { preflop: no as any, solve: no as any, show: () => {}, choose: async (x) => { const o = x.ask!.options, stay = o.findIndex((y) => y.kind === 'check' || y.kind === 'call'), bet = o.findIndex((y) => y.kind === 'bet'); return x.street === 'flop' && !x.ask!.toCall && bet >= 0 ? bet : stay >= 0 ? stay : o.length - 1; } });
  const flop = v.acts.filter((a) => a.street === 'flop');
  if (new Set(flop.map((a) => a.seat)).size !== 2 || flop[0].seat !== v.hero) continue;
  for (const d of v.decisions) if (d.street === 'flop' && d.how) { const k = d.grade ?? d.reason!; sum[k] = (sum[k] ?? 0) + 1; if (/nhiều người/.test(k) && shown++ < 2) console.log(`seed ${70000 + h} ${plan.cards[v.hero].map(cardToString).join('')} on ${v.board.slice(0, 3).map(cardToString).join(' ')}: ${flop.map((a) => `${v.seats[a.seat].label} ${a.text}`).join(', ')} => ${d.title}: ${k}. ${d.how}`); }
}
console.log(sum);
