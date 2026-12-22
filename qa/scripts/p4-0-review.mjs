// Reviewer P4-0: probes the committed solver.wasm with UI-reachable extreme configs.
import fs from 'node:fs';
const mod = new WebAssembly.Module(fs.readFileSync(new URL('../../src/lib/postflop/solver.wasm', import.meta.url)));
const N = 1326;
function enc(c) {
  const v = [1, c.pot, c.stack, 0.1, c.maxRaises, ...c.board];
  for (const p of [0, 1]) v.push(c.bets[p].length, ...c.bets[p], c.raises.length, ...c.raises);
  const o = new Float64Array(v.length + 2 * N); o.set(v); o.fill(c.w ?? 1, v.length); return o;
}
function probe(name, c, iters = 0) {
  const x = new WebAssembly.Instance(mod, {}).exports;
  const inp = enc(c);
  const ptr = x.pf_alloc(inp.length);
  new Float64Array(x.memory.buffer, ptr, inp.length).set(inp);
  let t = performance.now();
  let h;
  try { h = x.pf_new(ptr, inp.length); } catch (e) { console.log(name, 'pf_new TRAP', e.message, 'mem MiB', x.memory.buffer.byteLength >> 20); return; }
  const tNew = performance.now() - t;
  console.log(name, 'handle', h, 'err', x.pf_last_error(), 'pf_new ms', tNew.toFixed(0), 'mem MiB', x.memory.buffer.byteLength >> 20);
  if (!h) return;
  if (iters) {
    t = performance.now(); x.pf_run(h, iters); const tr = (performance.now() - t) / iters;
    t = performance.now(); x.pf_exploitability(h); const te = performance.now() - t;
    t = performance.now(); const p = x.pf_export(h); const len = x.pf_export_len(h); const tx = performance.now() - t;
    console.log('  ms/iter', tr.toFixed(1), 'exploit ms', te.toFixed(1), 'export ms', tx.toFixed(0), 'export f64', len, 'mem MiB', x.memory.buffer.byteLength >> 20);
  }
  x.pf_destroy(h);
}
const board = [44, 25, 14, 0, 23]; // Ks 8h 5d 2c 7s
probe('default-ish', { pot: 12, stack: 18, board, bets: [[.33, .75], [.33, .75, 1.5]], raises: [1], maxRaises: 2 }, 50);
probe('UI max deep, full ranges', { pot: 1, stack: 10000, board, bets: [[.1, .33, .75, 1.5], [.1, .33, .75, 1.5]], raises: [.1, .5, 1, 2], maxRaises: 4 });
probe('UI max deep, maxRaises 3', { pot: 1, stack: 10000, board, bets: [[.1, .33, .75, 1.5], [.1, .33, .75, 1.5]], raises: [.1, .5, 1, 2], maxRaises: 3 }, 2);
probe('UI maxRaises 2 full', { pot: 1, stack: 10000, board, bets: [[.1, .33, .75, 1.5], [.1, .33, .75, 1.5]], raises: [.1, .5, 1, 2], maxRaises: 2 }, 5);
if (process.argv[2] === 'max') probe('UI max deep run 1', { pot: 1, stack: 10000, board, bets: [[.1, .33, .75, 1.5], [.1, .33, .75, 1.5]], raises: [.1, .5, 1, 2], maxRaises: 4 }, 1);
