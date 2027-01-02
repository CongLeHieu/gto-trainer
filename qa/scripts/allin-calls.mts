// How wide villains call an all-in in the tournament run's hands with small raises (B-132): npx vite-node qa/scripts/allin-calls.mts [start] [hands] [avg bb] [seed]
// Needs the hook `globalThis.__t` in tableHand.ts (called before a villain moves); prints every call range by decision, widest first.
import { HAND_CLASSES } from '../../src/lib/hands';
import { preflopService } from '../../src/lib/preflopService';
import { atKey } from '../../src/lib/play/tableNodes';
import { hasRaises, playTable } from '../../src/lib/play/tableHand';
import { dealPlan, defaultRunConfig, startRun, type RunStart } from '../../src/lib/tourneyRun';
import { sitePreset, withEventType, withFieldSize } from '../../src/lib/tournament';
import { rng } from '../../src/lib/cards';
import { shippedTieMatrix } from '../../tests/helpers';
import { nodeDeps, preflopOf } from '../../tests/playHelpers';
const start = (process.argv[2] ?? 'finalTable') as RunStart, N = +(process.argv[3] ?? 20), avg = +(process.argv[4] ?? 30), seed = +(process.argv[5] ?? 1);
const m = shippedTieMatrix(), svc = preflopService({ m, fetchFile: async () => { throw new Error('none'); } }), base = withEventType(withFieldSize(sitePreset('gg'), 1000), 'freezeout');
const W = HAND_CLASSES.map((h) => h.combos.length / 1326), rows: { width: number; text: string; key: string; low: string; junk: number; odd: string }[] = [];
(globalThis as any).__t = (x: any) => {
  const last = x.line[x.line.length - 1], i = x.d.kinds.indexOf('call');
  if (!last || last.kind !== 'allin' || i < 0 || x.call < 2) return;
  const f = HAND_CLASSES.map((_, h) => x.d.freq(h)[i]), r = x.reach as Float64Array, all = W.reduce((a, w, h) => a + w * r[h], 0), width = (100 * W.reduce((a, w, h) => a + w * r[h] * f[h], 0)) / all;
  // calls the solution itself counts as losing 0.3bb or more: noise of a solve that has not settled
  const sol = x.sol && x.d.key ? atKey(x.d.res, x.d.key) : null, a = sol?.actions.indexOf('call') ?? -1, b = sol?.actions.indexOf('fold') ?? -1, loses = HAND_CLASSES.map((_, h) => (sol && a >= 0 && b >= 0 ? (sol.ev[b][h] - sol.ev[a][h]) : 0));
  const mass = W.reduce((q, w, h) => q + w * r[h] * f[h], 0), junk = mass > 0 ? (100 * W.reduce((q, w, h) => q + (loses[h] > 0.3 ? w * r[h] * f[h] : 0), 0)) / mass : 0, odd = HAND_CLASSES.map((h, j) => ({ l: h.label, v: W[j] * r[j] * f[j], e: loses[j], f: f[j] })).filter((y) => y.e > 0.3 && y.v > 0).sort((p, q) => q.v - p.v).slice(0, 5).map((y) => `${y.l} ${(100 * y.f).toFixed(1)}% -${y.e.toFixed(1)}`).join(', ');
  const pot = x.paid.reduce((a: number, y: number) => a + Math.min(y, x.paid[x.p] + x.call), 0) + 1;
  rows.push({ width, junk, odd, key: x.sol ? (x.d.key ?? 'grid').split(':')[0] : 'rule', low: HAND_CLASSES.map((h, j) => [h.label, f[j] * (r[j] > 0.01 ? 1 : 0)] as const).filter((y) => y[1] > 0.3).slice(-60).map((y) => y[0]).join(' '),
    text: `${x.labels[x.p]} ${x.live[x.p].toFixed(0)}bb calls ${x.call.toFixed(1)} (price ${((100 * x.call) / (pot + x.call)).toFixed(0)} %): ${x.line.map((y: any) => `${x.labels[y.seat]} ${y.kind} ${x.live[y.seat].toFixed(0)}`).join(', ')}` });
};
for (let h = 0; h < N; h++) {
  const st = startRun(base, { ...defaultRunConfig(base), start, avgBb: avg }, seed * 1000 + h), u = rng(h + seed * 77), chips = st.seats.map((x) => x?.chips ?? 0), total = chips.reduce((a, x) => a + x, 0), w = chips.map((x) => (x ? 0.15 + u() ** 2 * 2 : 0)), sw = w.reduce((a, x) => a + x, 0);
  st.seats.forEach((x, i) => { if (x) x.chips = Math.round((total * w[i]) / sw); }); // uneven stacks
  const plan = dealPlan(st); if (!hasRaises(plan.stacks)) continue;
  const deps = nodeDeps(() => 0, { iterations: 10 });
  await playTable(plan, { openBb: base.open.openBb, sbLimp: false }, { preflop: async (g: any, k: number, icm: any) => (icm ? svc.getIcm(g, k, icm, () => {}, true) : preflopOf(g, k)), solve: deps.solve, choose: async () => 0, show: () => {} } as any).catch((e) => console.log('hand', h, e.message));
}
rows.sort((a, b) => b.width - a.width);
console.log(rows.length, 'answers to an all-in'); for (const r of rows.slice(0, 60)) console.log(r.width.toFixed(1).padStart(5), r.key.padEnd(14), r.text, '|', r.low, '| junk', r.junk.toFixed(1), '%', r.odd);
