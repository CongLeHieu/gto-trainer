// Reviewer P4-0: what a wasm trap does to the cached instance.
import fs from 'node:fs';
const mod = new WebAssembly.Module(fs.readFileSync(new URL('../../src/lib/postflop/solver.wasm', import.meta.url)));
const x = new WebAssembly.Instance(mod, {}).exports;
console.log('memory max (pages):', x.memory.type?.().maximum ?? 'n/a');
try { x.pf_alloc(0x3fffffff); console.log('no trap'); } catch (e) { console.log('pf_alloc(huge) ->', e.constructor.name, e.message); }
try { x.pf_run(0, 1); } catch (e) { console.log('pf_run(0) ->', e.constructor.name, e.message); }
const p = x.pf_alloc(10); console.log('instance still usable after trap, ptr', p);
