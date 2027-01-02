// Deals of the run in which the spots of B-137 / B-138 come up, as stored runs for the browser: npx vite-node qa/scripts/r14-realism-find.mts > writes /tmp/r14-scen.json
import { writeFileSync } from 'node:fs';
import { DEFAULT_TARGET, solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { realStrategy } from '../../src/lib/shortRanges';
import { posts } from '../../src/lib/chips';
import { dealPlan, defaultRunConfig, finishHand, resolveHand, sideStart, startRun, heroSeat } from '../../src/lib/tourneyRun';
import { sitePreset, withEventType, withFieldSize, withTableSize } from '../../src/lib/tournament';
import { shippedTieMatrix } from '../../tests/helpers';
const m = shippedTieMatrix(), base: any = withTableSize(withEventType(withFieldSize(sitePreset('gg'), 1000), 'freezeout'), 6), out: any[] = [];
// stacks in action order; h = the hero's position
const layouts: [string, 'mid' | 'finalTable', number[], number][] = [
  ['deep', 'mid', [3, 11, 12, 12, 9, 12], 1], ['under', 'mid', [3, 11, 4.2, 12, 11, 12], 1], ['mid6', 'mid', [3, 12, 6, 12, 5, 12], 1], ['last', 'mid', [6, 9, 9, 10, 12, 12], 3], ['tie', 'finalTable', [6, 12, 6, 12, 9, 12], 2],
];
for (const [name, start, stacks, h] of layouts) {
  const st0 = startRun(base, { ...defaultRunConfig(base), start, avgBb: 10, model: 'chipEV' }, 5), n = stacks.length;
  // seats 0..5, button at position 3, so the action starts at seat (3 + 3) % 6 = 0
  st0.seats = stacks.map((chips, i) => ({ id: i === h ? 0 : 100 + i, chips })); st0.button = 3; st0.total = st0.fieldChips + stacks.reduce((a, x) => a + x, 0);
  if (start === 'finalTable') { st0.fieldCount = 0; st0.fieldChips = 0; st0.total = stacks.reduce((a, x) => a + x, 0); }
  const p0 = dealPlan(structuredClone(st0)), sol = realStrategy(p0.game, solveMultiPushFold(m, p0.game, { evs: true, target: DEFAULT_TARGET })), t0 = Date.now(), c: Record<string, number> = {}, got = new Set<string>();
  if (heroSeat(st0) !== h || p0.heroPos !== h) throw new Error('seat');
  for (let k = 1; Date.now() - t0 < 9000; k++) {
    const st = structuredClone(st0); st.rng = (k * 7919) >>> 0; const plan = dealPlan(st), { live } = posts({ stacks: plan.stacks, ante: plan.game.ante });
    c.deals = k; const a = resolveHand(plan, sol); if (!a.stop || a.stop.action !== 'call') continue; c.asked = (c.asked ?? 0) + 1;
    if (a.acts!.includes('over')) c.overBefore = (c.overBefore ?? 0) + 1;
    const b: any = resolveHand(plan, sol, ['play']), key: string[] = [];
    const end: any = b.stop ? resolveHand(plan, sol, ['play', 'play']) : b;
    if (b.stop) { c.second = (c.second ?? 0) + 1; const full = Math.max(1, live[b.stop.opener] - 1); key.push('second'); if (b.toCall < full - 1e-9) key.push('under'); if (live[h] <= b.paid[h] + b.toCall + 1e-9) key.push('lastchip'); if (b.smaller) key.push('smaller'); if (b.line.findIndex((x: any) => x.act === 'call') < b.line.findIndex((x: any) => x.seat === h)) key.push('calledbefore'); if (b.acts.includes('callFold')) key.push('callerfolded'); if (b.canOver) { c.secondOver = (c.secondOver ?? 0) + 1; key.push('allin'); if (b.toCall < full - 1e-9) c.illegal = (c.illegal ?? 0) + 1; } if (!end.stop && sideStart(plan, sol, end)) key.push('side'); }
    if (!end.stop) { const f = finishHand(st, plan, end).finish; if (f?.tiedHere) key.push('tie'); if (!b.stop && sideStart(plan, sol, end) && a.acts!.includes('over')) key.push('overside'); }
    const kk = key.join('+'); if (!kk || got.has(kk)) continue; got.add(kk);
    out.push({ name: `${name}:${kk}`, run: { ...st0, rng: (k * 7919) >>> 0 }, line: !end.stop && end.line.map((x: any) => `${plan.labels[x.seat]} ${x.act} +${x.add.toFixed(2)}`).join(', '), finish: end.stop ? null : finishHand(st, plan, end).finish, prizes: start === 'finalTable' ? st0.settings.payouts.slice(0, 6).map((x: number) => +(x * st0.pool).toFixed(2)) : undefined });
  }
  console.log(name, c, [...got]);
}
writeFileSync('/tmp/r14-scen.json', JSON.stringify(out)); for (const x of out) console.log(x.name, '|', x.line, JSON.stringify(x.finish), x.prizes ?? '');
