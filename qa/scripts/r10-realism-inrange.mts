// Hands that belong in the solver's range (AKo, 99 opened from CO, called by the BB): do the streets show frequencies and EVs? npx vite-node qa/scripts/r10-realism-inrange.mts <start> <model>
import { cardToString } from '../../src/lib/cards';
import { playTable } from '../../src/lib/play/tableHand';
import { dealPlan, defaultRunConfig, RunStart, startRun } from '../../src/lib/tourneyRun';
import { sitePreset, withEventType, withFieldSize } from '../../src/lib/tournament';
import { nodeDeps, preflopOf } from '../../tests/playHelpers';
const base = withEventType(withFieldSize(sitePreset('gg'), 1000), 'freezeout'), R = '23456789TJQKA', c = (s: string) => R.indexOf(s[0]) * 4 + 'cdhs'.indexOf(s[1]);
const start = process.argv[2] as RunStart; let n = 0;
for (const hand of [['As', 'Kd'], ['9s', '9d'], ['Ah', 'Qh']]) for (let id = 1; id < 60 && n < 12; id++) {
  const p0 = dealPlan(startRun(base, { ...defaultRunConfig(base), start, avgBb: 30 }, 900 + id)), stacks = Array(8).fill(30), cards = p0.cards.map((x) => [...x]) as [number, number][];
  cards[4] = [c(hand[0]), c(hand[1])]; const used = new Set(cards.flat()); if (used.size !== 16) continue;
  const plan = { ...p0, stacks, heroPos: 4, cards, cls: p0.cls.slice(), game: { ...p0.game, stacks } } as typeof p0; if (p0.cards.some((x, i) => i !== 4 && x.some((y) => cards[4].includes(y)))) continue;
  const { handClass } = await import('../../src/lib/hands') as any; plan.cls[4] = handClass ? handClass(...cards[4]) : plan.cls[4];
  const v = await playTable(plan, { openBb: 2, sbLimp: true }, { preflop: preflopOf, solve: nodeDeps(() => 0, { iterations: 25 }).solve, show: () => {},
    choose: async (x) => { const o = x.ask!.options, k = (w: string) => o.findIndex((y) => y.kind === w); return x.street === 'preflop' ? (x.ask!.toCall < 1.1 ? k('raise') : Math.max(0, k('call'))) : k('bet') >= 0 ? k('bet') : Math.max(0, k('call')); } });
  const post = v.decisions.filter((d) => d.street !== 'preflop'); if (!post.length || new Set(v.acts.filter((a) => a.street === 'flop').map((a) => a.seat)).size !== 2) continue;
  n++; console.log(hand.join(''), 'cls', plan.cls[4], v.board.map(cardToString).join(' '), 'pre', v.decisions[0].freq?.map((x) => Math.round(100 * x)).join('/'), post.map((d) => `${d.title} ${d.grade ?? d.reason} freq ${d.freq ? d.freq.map((x) => Math.round(100 * x)).join('/') : 'NULL'} loss ${d.loss?.map((x) => x.toFixed(2)).join('/')}`).join(' || ')); if (n % 4 === 0) break;
}
