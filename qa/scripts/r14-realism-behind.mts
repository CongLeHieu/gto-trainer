// Second turns: what the code thinks he has left after the call (blind + toCall) against the truth (chips in front + toCall). npx vite-node qa/scripts/r14-realism-behind.mts
import { writeFileSync } from 'node:fs';
import { DEFAULT_TARGET, solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { realStrategy } from '../../src/lib/shortRanges';
import { studyReport } from '../../src/lib/study';
import { posts } from '../../src/lib/chips';
import { dealPlan, onPost, realRanges, overcallSkip, resolveHand, startRun, defaultRunConfig } from '../../src/lib/tourneyRun';
import { sitePreset, withEventType, withFieldSize, withTableSize } from '../../src/lib/tournament';
import { shippedTieMatrix } from '../../tests/helpers';
const scen: any[] = [];
const m = shippedTieMatrix(), c: Record<string, number> = {}, ex: string[] = [], inc = (k: string) => { c[k] = (c[k] ?? 0) + 1; }, t0 = Date.now();
const base: any = withTableSize(withEventType(withFieldSize(sitePreset('gg'), 1000), 'freezeout'), 8);
for (let s = 1; Date.now() - t0 < 48000; s++) {
  const st0 = startRun(base, { ...defaultRunConfig(base), start: 'mid', avgBb: 10, model: 'chipEV' }, s);
  const big = st0.seats.map((x) => x?.chips ?? 0).sort((a, b) => b - a)[1]; if (big >= 12.5) { inc('tables with raises (left out)'); continue; }
  const p0 = dealPlan(structuredClone(st0)), res = solveMultiPushFold(m, p0.game, { evs: true, target: DEFAULT_TARGET }), sol: any = realStrategy(p0.game, res), reps: any = {}; inc('push/fold tables');
  for (let k = 1; k < 3000; k++) {
    const st = structuredClone(st0); st.rng = (k * 7919) >>> 0; const plan = dealPlan(st); inc('hands'); const a = resolveHand(plan, sol); if (!a.stop || a.stop.action !== 'call') continue; inc('facing a shove');
    if (a.canOver) { const H = plan.heroPos, { live } = posts({ stacks: plan.stacks, ante: plan.game.ante }), to = a.paid![H] + a.toCall, full = Math.max(1, to - 1); if (live[H] > to + full + 0.05) { inc('first answer: a raise smaller than all-in exists'); if (!a.others.length) inc('  of these nobody has called (no note on screen)'); } }
    const b: any = resolveHand(plan, sol, ['play']); if (!b.stop) continue; inc('second turns');
    const H = plan.heroPos, { live, blind } = posts({ stacks: plan.stacks, ante: plan.game.ante }), full = Math.max(1, live[b.stop.opener] - 1);
    const left = live[H] - b.paid[H] - b.toCall, others = b.others.some((p: number) => live[p] > b.paid[p] + 1e-9 && live[p] > b.paid[H] + b.toCall + 1e-9);
    if (b.canOver) { inc('second turn: all-in offered'); if (b.toCall < full - 1e-9) inc('  of these illegal (49-A)'); }
    const paidH = b.paid[H], says = live[H] > paidH + b.toCall + 1e-9 && b.others.some((p: number) => b.acts[p] === 'call' && live[p] > paidH + b.toCall + 1e-9);
    if (says) { inc('second turn: says the hand goes on after the call'); if (left <= 1e-9) inc('  of these the call is his last chip'); else if (!others) inc('  of these nobody else has chips'); }
    const key = b.stop.opener + '.' + H, rp = (reps[key] ??= studyReport(m, p0.game, res, b.stop, { bf: false, many: false })), rep: any = rp.rare && sol.off[b.stop.opener] ? { ...rp, rare: false } : rp;
    if ((b.smaller === true) !== (b.canOver && live[H] > b.paid[H] + b.toCall + Math.max(full, b.paid.reduce((x: number, y: number) => Math.max(x, y), 0) - live[b.stop.opener]) + 1e-6)) inc('SMALLER flag wrong');
    const skip = overcallSkip(plan, b, rep); inc(skip ? 'second turn not graded: ' + skip : 'second turn: can be graded');
    if (!skip && !realRanges(sol, b, onPost(plan))) inc('  but refused by realRanges');
    if (skip?.includes('side pot')) { const most = Math.max(...b.others.filter((p: number) => live[p] > b.paid[p] + 1e-9).map((p: number) => live[p]), 0), real = Math.min(live[H], most) - paidH - b.toCall; if (real <= 0.25 * (b.potAll + b.toCall)) { inc('  side pot reason is false'); if (ex.length < 3) ex.push(`${plan.stacks.map((x, p) => plan.labels[p] + (p === H ? '*' : '') + x.toFixed(1)).join(' ')} | paid ${b.paid.map((x: number) => x.toFixed(1))} acts ${b.acts} to call ${b.toCall.toFixed(2)} left ${left.toFixed(2)}`); } }
  }
}
console.log(c); console.log(ex.join('\n'));

writeFileSync('/tmp/r14-beh.json', JSON.stringify(scen));
