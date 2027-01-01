// QA realism-9: the same hand with guessed ranges (hero open-limps), far from the money and on the bubble.
import { rng, cardToString } from '../../src/lib/cards';
import { playTable } from '../../src/lib/play/tableHand';
import { dealPlan, defaultRunConfig, startRun } from '../../src/lib/tourneyRun';
import { sitePreset, withEventType, withFieldSize } from '../../src/lib/tournament';
import { nodeDeps, preflopOf } from '../../tests/playHelpers';
const base = withEventType(withFieldSize(sitePreset('gg'), 1000), 'freezeout');
for (const h of [1, 12, 17]) for (const start of ['mid', 'bubble'] as const) {
  const seed = h === 1 ? 1001 : 5000 + h, avgBb = h === 1 ? 20 : 30;
  const plan = dealPlan(startRun(base, { ...defaultRunConfig(base), start, avgBb }, seed)), r = rng(h);
  const v = await playTable(plan, { openBb: 2, sbLimp: true }, { preflop: (g, k) => preflopOf(g, k), solve: nodeDeps(() => 0, { iterations: 30 }).solve, show: () => {},
    choose: async (x) => { const o = x.ask!.options, stay = o.findIndex((y) => y.kind === 'check' || y.kind === 'call'); return h !== 1 || x.street === 'preflop' || r() > 0 ? stay : 0; } });
  console.log(`#${h} ${start} ${plan.cards[plan.heroPos].map(cardToString).join('')} board ${v.board.map(cardToString).join(' ')} | ${v.acts.filter((a) => !/^Fold/.test(a.text)).map((a) => plan.labels[a.seat] + (a.seat === plan.heroPos ? '*' : '') + ' ' + a.text).join(', ')}`);
  for (const d of v.decisions) console.log('   ', d.title, d.options[d.chosen].label, '=>', d.grade, d.reason ?? '', d.how ?? '');
}
