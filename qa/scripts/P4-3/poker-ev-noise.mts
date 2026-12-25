// Loss (best - action) at the lab target vs a much tighter solve, split by how often the opponent takes the line; plus line frequencies.
import { readFileSync } from 'node:fs';
import { PostflopEngine, reachAlong, PostflopSolution } from '../../../src/lib/postflop/postflop';
import { PRESETS, spotConfig, SOLVE_LIMITS } from '../../../src/lib/postflop/spot';
const engine = new PostflopEngine(new WebAssembly.Module(readFileSync(new URL('../../../src/lib/postflop/solver.wasm', import.meta.url))));
for (const name of ['river', 'turn'] as const) {
  const cfg = spotConfig(PRESETS[name]);
  const a = engine.create(cfg), b = engine.create(cfg);
  const t = SOLVE_LIMITS[name].target, step = SOLVE_LIMITS[name].step;
  const go = (s: any, tgt: number, max: number) => { let it = 0; const t0 = Date.now(); let e = 1e9; while (it < max && Date.now() - t0 < 40000) { s.run(step); it += step; const r = s.result(); e = r.exploitability; const pct = e; if (pct <= tgt) break; } return [it, e]; };
  console.log('\n#', name, 'lab', go(a, t, 2000), 'tight', go(b, t / 15, 20000), 'pot', cfg.pot);
  const A: PostflopSolution = a.result(), B: PostflopSolution = b.result();
  const total = (p: number) => A.hands[p].reduce((x, h) => x + h.weight, 0);
  const buckets: Record<string, number[]> = { '>=5%': [], '0.5-5%': [], '<0.5%': [] };
  const flips: Record<string, number> = { '>=5%': 0, '0.5-5%': 0, '<0.5%': 0 };
  const walk = (path: number[]) => {
    const id = path[path.length - 1], n: any = A.nodes[id];
    if (!n || n.type !== 'decision') return;
    const p = n.player, rA = reachAlong(A, path), rB = reachAlong(B, path);
    const share = rB[1 - p].reduce((x, y) => x + y, 0) / total(1 - p);
    const own = rB[p].reduce((x, y) => x + y, 0) / total(p);
    const ea = a.actionEv(id, rA[1 - p]), eb = b.actionEv(id, rB[1 - p]);
    const nh = A.hands[p].length, na = n.actions.length, key = share >= .05 ? '>=5%' : share >= .005 ? '0.5-5%' : '<0.5%';
    const d: number[] = [];
    for (let h = 0; h < nh; h++) {
      if (!(rB[p][h] > 0.01)) continue;
      const La = Array.from({ length: na }, (_, i) => ea[i * nh + h]), Lb = Array.from({ length: na }, (_, i) => eb[i * nh + h]);
      if ([...La, ...Lb].some(Number.isNaN)) continue;
      const ba = Math.max(...La), bb = Math.max(...Lb);
      for (let i = 0; i < na; i++) { const x = 100 * Math.abs((ba - La[i]) - (bb - Lb[i])) / cfg.pot; d.push(x); buckets[key].push(x); if (ba - La[i] > .03 * cfg.pot && bb - Lb[i] < .005 * cfg.pot) flips[key]++; }
    }
    d.sort((x, y) => x - y);
    if (d.length) console.log(' node', path.join('>'), 'P' + p, 'oppReach', (100 * share).toFixed(2) + '%', 'own', (100 * own).toFixed(1) + '%', 'p50', d[d.length >> 1].toFixed(2), 'p90', d[Math.floor(d.length * .9)].toFixed(2), 'max', d[d.length - 1].toFixed(2));
    for (const e of n.actions) walk([...path, e.child]);
  };
  walk([0]);
  for (const [k, v] of Object.entries(buckets)) { v.sort((x, y) => x - y); const q = (z: number) => (v[Math.floor(v.length * z)] ?? NaN).toFixed(2); console.log(' oppReach', k, 'n', v.length, 'p50', q(.5), 'p90', q(.9), 'p99', q(.99), '>3%:', (100 * v.filter((x) => x > 3).length / v.length).toFixed(1) + '%', 'false mistakes', flips[k]); }
  a.dispose(); b.dispose();
}
