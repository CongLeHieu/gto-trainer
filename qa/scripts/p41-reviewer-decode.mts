// P4-1 reviewer probe: cost of decodeExport + structured clone (what postMessage does) for a 1.15M-node turn tree
// that passes MAX_BUFFER_LEN (AA vs QQ, stack 1000, 4 bets, raises 60/100, cap 3). Input: raw f64 file from p41-reviewer-probe hwm.
import { readFileSync } from 'node:fs';
import { decodeExport } from '../../src/lib/postflop/postflop';
const buf = readFileSync(process.argv[2]);
const v = new Float64Array(buf.buffer, buf.byteOffset, buf.byteLength / 8).slice();
const mb = () => Math.round(process.memoryUsage().heapUsed / 1048576);
globalThis.gc?.();
const h0 = mb();
let t = performance.now();
const sol = decodeExport(v);
console.log(`decode ${sol.nodes.length} nodes: ${Math.round(performance.now() - t)} ms, heap +${mb() - h0} MiB`);
t = performance.now();
const c = structuredClone(sol);
console.log(`structuredClone: ${Math.round(performance.now() - t)} ms, heap now +${mb() - h0} MiB (${c.nodes.length})`);
