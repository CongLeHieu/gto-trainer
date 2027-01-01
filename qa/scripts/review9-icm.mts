// Review realism-9: near the money with a guessed range (open limp), is a close last call graded as sure?
import { rng } from '../../src/lib/cards';
import { hasRaises, playTable } from '../../src/lib/play/tableHand';
import { dealPlan, defaultRunConfig, startRun } from '../../src/lib/tourneyRun';
import { sitePreset, withEventType, withFieldSize } from '../../src/lib/tournament';
import { nodeDeps, preflopOf } from '../../tests/playHelpers';
const base = withEventType(withFieldSize(sitePreset('gg'), 1000), 'freezeout'), t0 = Date.now();
let hits = 0, hu = 0, prices = 0, correctLoss = 0;
for (let h = 0; h < 400 && Date.now() - t0 < 200_000 && hits < 6; h++) {
  const plan = dealPlan(startRun(base, { ...defaultRunConfig(base), start: 'bubble', avgBb: 20 }, 5000 + h)), n = plan.stacks.length;
  if (!hasRaises(plan.stacks) || plan.heroPos >= n - 2) continue;
  const r = rng(h); let limp = false;
  const v = await playTable(plan, { openBb: 2, sbLimp: true }, {
    preflop: (g, k) => preflopOf(g, k), solve: nodeDeps(() => 0, { iterations: 10 }).solve, show: () => {},
    choose: async (x) => { const o = x.ask!.options; if (x.street === 'preflop' && x.ask!.toCall <= 1 && !x.acts.some((a) => a.text !== 'Fold')) limp = true; if (!limp) return 0; const b = o.findIndex((y) => y.kind === 'bet'); return b >= 0 && r() < 0.25 ? b : Math.max(0, o.findIndex((y) => y.kind === 'check' || y.kind === 'call')); },
  });
  if (!limp) continue;
  if (v.decisions.some((d) => d.street !== 'preflop')) hu++;
  for (const d of v.decisions) { if (!d.how) continue; prices++;
    const m = d.how.match(/(\d+)% equity, call cần (\d+)%/); if (d.grade === 'correct' && d.lost! > 0.3) { correctLoss++; console.log('correct with loss', d.lost, d.how); }
    if (d.grade && d.how.startsWith('Bạn có')) { hits++; console.log(`seed ${5000 + h} ${plan.game.mode}`, v.acts.filter((a) => a.text !== 'Fold').map((a) => `${plan.labels[a.seat]} ${a.text}`).join(', '), '|', d.title, d.options[d.chosen].label, '=>', d.grade, d.lost?.toFixed(2), d.how, m && Math.abs(+m[1] - +m[2]) < 12 ? '<<< inside CLEAR_CALL' : ''); } }
}
console.log({ hits, hu, prices, correctLoss, s: (Date.now() - t0) / 1000 });
