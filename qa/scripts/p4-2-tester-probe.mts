// P4-2 tester: convergence of the symmetric vs symmetry-broken monotone solve, and the EV after a refused tree.
import { readFileSync } from 'node:fs';
import { parseCards } from '../../src/lib/cards';
import { parseRange } from '../../src/lib/hands';
import { classesToCombos, PostflopEngine } from '../../src/lib/postflop/postflop';
const mod = new WebAssembly.Module(readFileSync(new URL('../../src/lib/postflop/solver.wasm', import.meta.url)));
const range = (s: string) => classesToCombos(parseRange(s));
const cfg = (board: string, o: Float64Array, i: Float64Array, over = {}): any => ({ pot: 6, stack: 12, board: parseCards(board), betSizes: [[0.75], [0.75]], raiseSizes: [[1], [1]], maxRaises: 0, allinThreshold: 0.1, addAllin: false, donk: true, ranges: [o, i], ...over });
const curve = (e: PostflopEngine, c: any, its: number[]) => { const s = e.create(c); let d = 0; const out = [`${s.entries()}e`]; for (const n of its) { s.run(n - d); d = n; const r = s.result(); out.push(`${n}: ev ${r.ev[0].toFixed(4)} ex ${r.exploitability.toFixed(3)}`); } s.dispose(); return out.join(' | '); };
const its = [10, 20, 40, 80, 160, 320, 640];
for (const b of ['Ks 8s 5s', '7s 7h 7d', '8s 8h 3d']) {
  const o = range('99, 87s, A5s'), i = range('TT, KQs, 76s');
  console.log(b, 'sym   ', curve(new PostflopEngine(mod), cfg(b, o, i), its));
  for (const eps of [1e-12, 1e-9, 1e-6]) {
    const [p, q] = [o, i].map((w) => { let k = 0; return w.map((x) => (x > 0 ? 1 - eps * ++k : 0)); });
    console.log(b, 'eps', eps, curve(new PostflopEngine(mod), cfg(b, p, q), its));
  }
}
const R0 = range('99, A5s'), R1 = range('TT, KQs');
console.log('fresh  ', curve(new PostflopEngine(mod), cfg('8s 8h 3d', R0, R1), its));
const e = new PostflopEngine(mod);
const wide = range('22+, A2s+, K2s+, Q2s+, J2s+, T2s+, A2o+, K2o+, Q2o+');
try { e.create(cfg('Ks 8h 5d', wide, wide, { stack: 200, betSizes: [[.33, .5, .75, 1], [.33, .5, .75, 1]], raiseSizes: [[.5, 1], [.5, 1]], maxRaises: 4, addAllin: true })); } catch (x) { console.log(String(x)); }
console.log('refused', curve(e, cfg('8s 8h 3d', R0, R1), its));
