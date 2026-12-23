// Reviewer P4-0: root actions when only a 33% bet is configured (does an all-in appear?).
import fs from 'node:fs';
const mod = new WebAssembly.Module(fs.readFileSync(new URL('../../src/lib/postflop/solver.wasm', import.meta.url)));
const x = new WebAssembly.Instance(mod, {}).exports;
const v = [1, 12, 18, 0.1, 0, 44, 25, 14, 0, 23, 1, 0.33, 0, 1, 0.33, 0];
const inp = new Float64Array(v.length + 2652); inp.set(v); inp.fill(1, v.length);
const p = x.pf_alloc(inp.length); new Float64Array(x.memory.buffer, p, inp.length).set(inp);
const h = x.pf_new(p, inp.length); x.pf_run(h, 1);
const o = x.pf_export(h); const e = new Float64Array(x.memory.buffer, o, x.pf_export_len(h));
let i = 8 + 5 * (e[6] + e[7]);
const na = e[i + 4]; const acts = [];
for (let a = 0; a < na; a++) acts.push(['fold','check','call','bet','raise','allin'][e[i + 5 + 3 * a]] + ' ' + e[i + 6 + 3 * a].toFixed(2));
console.log('OOP root actions with bets=[33%], maxRaises=0:', acts.join(', '));
