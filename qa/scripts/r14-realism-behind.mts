// Second turns: what the code thinks he has left after the call (blind + toCall) against the truth (chips in front + toCall). npx vite-node qa/scripts/r14-realism-behind.mts
import { writeFileSync } from 'node:fs';
import { DEFAULT_TARGET, solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { realStrategy } from '../../src/lib/shortRanges';
import { posts } from '../../src/lib/chips';
import { dealPlan, overcallSkip, resolveHand, startRun, defaultRunConfig } from '../../src/lib/tourneyRun';
import { sitePreset, withEventType, withFieldSize, withTableSize } from '../../src/lib/tournament';
import { shippedTieMatrix } from '../../tests/helpers';
const scen: any[] = [];
const m = shippedTieMatrix(), c: Record<string, number> = {}, ex: string[] = [], inc = (k: string) => { c[k] = (c[k] ?? 0) + 1; }, t0 = Date.now();
const base: any = withTableSize(withEventType(withFieldSize(sitePreset('gg'), 1000), 'freezeout'), 8);
for (let s = 1; Date.now() - t0 < 48000; s++) {
  const st0 = startRun(base, { ...defaultRunConfig(base), start: 'mid', avgBb: 10, model: 'chipEV' }, s);
  const big = st0.seats.map((x) => x?.chips ?? 0).sort((a, b) => b - a)[1]; if (big >= 12.5) { inc('tables with raises (left out)'); continue; }
  const p0 = dealPlan(structuredClone(st0)), sol: any = realStrategy(p0.game, solveMultiPushFold(m, p0.game, { evs: true, target: DEFAULT_TARGET })); inc('push/fold tables');
  for (let k = 1; k < 3000; k++) {
    const st = structuredClone(st0); st.rng = (k * 7919) >>> 0; const plan = dealPlan(st); inc('hands'); const a = resolveHand(plan, sol); if (!a.stop || a.stop.action !== 'call') continue; inc('facing a shove');
    if (a.canOver) { const H = plan.heroPos, { live } = posts({ stacks: plan.stacks, ante: plan.game.ante }), to = a.paid![H] + a.toCall, full = Math.max(1, to - 1); if (live[H] > to + full + 0.05) { inc('first answer: a raise smaller than all-in exists'); if (!a.others.length) inc('  of these nobody has called (no note on screen)'); } }
    const b: any = resolveHand(plan, sol, ['play']); if (!b.stop) continue; inc('second turns');
    const H = plan.heroPos, { live, blind } = posts({ stacks: plan.stacks, ante: plan.game.ante }), full = Math.max(1, live[b.stop.opener] - 1);
    const left = live[H] - b.paid[H] - b.toCall, others = b.others.some((p: number) => live[p] > b.paid[p] + 1e-9 && live[p] > b.paid[H] + b.toCall + 1e-9);
    if (b.canOver) { inc('second turn: all-in offered'); if (b.toCall < full - 1e-9) inc('  of these illegal (49-A)'); }
    const says = live[H] > blind[H] + b.toCall + 1e-9 && b.others.some((p: number) => b.acts[p] === 'call' && live[p] > blind[H] + b.toCall + 1e-9); // the condition of checksDown in TourneyRun.tsx
    if (says) { inc('second turn: says the hand goes on after the call'); if (left <= 1e-9) { inc('  of these the call is his last chip'); } else if (!others) inc('  of these nobody else has chips'); }
    const rep: any = { rare: false }, skip = overcallSkip(plan, b, rep), fixed = overcallSkip(plan, { ...b, toCall: b.toCall + b.paid[H] - blind[H], potAll: b.potAll - b.paid[H] + blind[H] }, rep);
    if (skip && !fixed) { inc('second turn: not graded only because his call was forgotten'); if (left < 1e-9 && scen.length < 2 && !scen.some((x) => x.s === s)) scen.push({ s, name: 'second+forgotten' + scen.length, run: { ...st0, rng: (k * 7919) >>> 0 }, line: `paid ${b.paid.map((x: number) => x.toFixed(1))} to call ${b.toCall.toFixed(2)}, left after it ${left.toFixed(2)}` }); if (ex.length < 2) ex.push(`${plan.stacks.map((x, p) => plan.labels[p] + (p === H ? '*' : '') + x.toFixed(1)).join(' ')} | paid ${b.paid.map((x: number) => x.toFixed(1))} to call ${b.toCall.toFixed(2)} left ${left.toFixed(2)} | ${skip}`); }
  }
}
console.log(c); console.log(ex.join('\n'));

writeFileSync('/tmp/r14-scen.json', JSON.stringify(scen));
