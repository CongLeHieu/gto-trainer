// Final check of realism-6: does a villain under 10bb limp, or call a raise that is not all-in? Preflop only, hero limps / calls so that the rule of thumb plays.
// npx vite-node qa/scripts/realism6-flats.mts <hands> <avgBb> <seed>
import { playTable, hasRaises } from '../../src/lib/play/tableHand';
import { dealPlan, defaultRunConfig, startRun } from '../../src/lib/tourneyRun';
import { sitePreset, withEventType, withFieldSize } from '../../src/lib/tournament';
import { nodeDeps, preflopOf } from '../../tests/playHelpers';
const [N, avg, seed] = process.argv.slice(2).map(Number), base = withEventType(withFieldSize(sitePreset('gg'), 1000), 'freezeout'), until = Date.now() + 80000;
const c: Record<string, number> = {}, inc = (k: string) => { c[k] = (c[k] ?? 0) + 1; };
for (let h = 0; h < N && Date.now() < until; h++) {
  const id = seed * 1000 + h, st = startRun(base, { ...defaultRunConfig(base), start: 'mid', avgBb: 10, model: 'chipEV' }, id); for (const x of st.seats) if (x) x.chips *= avg / 10;
  const plan = dealPlan(st); if (!hasRaises(plan.stacks)) continue; inc('hands'); let acts: { seat: number; text: string; street: string }[] = [];
  try { await playTable(plan, { openBb: 2, sbLimp: true }, { preflop: preflopOf, solve: nodeDeps(() => 0, { iterations: 1 }).solve, show: (v) => { acts = v.acts; if (v.street !== 'preflop') throw new Error('enough'); },
    choose: async (v) => Math.max(0, v.ask!.options.findIndex((y) => y.kind === 'check' || y.kind === 'call')) }); } catch (e) { if ((e as Error).message !== 'enough') throw e; }
  const n = plan.stacks.length, put = plan.stacks.map((_, p) => (p === n - 1 ? 1 : p === n - 2 ? 0.5 : 0)); let raise = false, jam = false, rule = false, line = 0;
  const all = acts.filter((a) => a.street === 'preflop').map((a) => `${plan.labels[a.seat]} ${a.text}`).filter((x) => !/Fold/.test(x)).join(', ');
  for (const a of acts.filter((a) => a.street === 'preflop')) { const k = a.text.split(' ')[0], S = plan.stacks[a.seat], short = S < 10 && a.seat !== plan.heroPos;
    if (short) { const w = a.seat === n - 1 ? 'BB' : a.seat === n - 2 ? 'SB' : 'other'; inc(`<10bb ${w} ${jam ? 'v all-in' : raise ? 'v raise' : line ? 'v limp' : 'first in'} ${k}`); if ((k === 'Call' && raise && !jam && w !== 'BB') || k === 'Limp' || (k === 'Call' && !raise)) console.log(id, plan.labels[a.seat], S.toFixed(1), a.text, '|', all); if (k === 'Call' && raise && !jam && w === 'BB') console.log('BB flat', id, S.toFixed(1), a.text, '|', all); }
    if (k === 'Raise') { raise = true; jam = false; } if (k === 'All-in') { raise = true; jam = true; } if (k !== 'Fold') line++; }
  void put; void rule;
}
console.log(c);
