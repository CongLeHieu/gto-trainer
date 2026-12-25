// Postflop river solver (Phase 4, P4-0): WASM build (src/lib/postflop/solver.wasm) solved in Node exactly as the lab
// worker does (solvePostflop, step 25, target 0.1 % pot, cap 2,000). Run:
//   node --expose-gc node_modules/vite-node/dist/cli.mjs bench/postflop.bench.ts
// Writes bench/results/postflop.json (bench/check.mjs reads it). Each spot gets a fresh WASM instance so the linear
// memory high-water mark (WASM memory never shrinks) is that spot's own peak.
import { readFileSync } from 'node:fs';
import { PostflopEngine, PostflopConfig, classesToCombos, solvePostflop } from '../src/lib/postflop/postflop';
import { parseRange } from '../src/lib/hands';
import { parseCards } from '../src/lib/cards';
import { PRESETS } from '../src/components/PostflopLab';
import { record, flush } from './harness';

// PF_WASM=<path> benchmarks another build (e.g. a prototype); PF_ONLY=<substring> runs only matching ids (e.g. 'river.',
// 'turn.'); results then go to bench/results/postflop.partial.json so the full file check.mjs reads is not replaced
const wasmPath = process.env.PF_WASM ?? new URL('../src/lib/postflop/solver.wasm', import.meta.url).pathname;
const only = process.env.PF_ONLY;
const mod = new WebAssembly.Module(readFileSync(wasmPath));
const BOARD = parseCards('Ks 8h 5d 2c 7s');
const TURN = BOARD.slice(0, 4);
// narrow = the lab sample ranges before QA P4-1 P-2 (kept so the grid stays comparable across rounds); wide = typical BTN-vs-BB single-raised-pot river ranges
const NARROW: [string, string] = [
  'K9s-K5s, KTo-K9o, 88-77, 55, A8s, A5s, Q8s, J8s, T8s, 98s, 87s, 76s, 65s, 64s, 43s, QJs, JTs, T9s, 99, 66',
  'AA, KK, AKs, AKo, KQs, KQo, KJs, KJo, KTs, K8s, 88, 77, 55, A8s, A5s, 98s, 64s, 43s, QJs, JTs, T9s, Q9s, J9s, 96s, 86s',
];
const WIDE: [string, string] = [
  '22-QQ, A2s-AQs, K2s-KQs, Q2s+, J4s+, T6s+, 95s+, 85s+, 74s+, 63s+, 53s+, 43s, A2o-AQo, K5o-KQo, Q8o+, J8o+, T8o+, 97o+, 86o+, 76o, 65o',
  '22-AA, A2s-AKs, K2s-KQs, Q5s+, J7s+, T7s+, 96s+, 86s+, 75s+, 64s+, 54s, A2o-AKo, K8o-KQo, Q9o+, J9o+, T9o, 98o, 87o',
];
// the lab's turn sample since QA P4-1 P-2 (PostflopLab.tsx PRESETS.turn): BB check-call vs BTN c-bet ranges, turn 7c
const LAB: [string, string] = [
  'KQs, KJs, KTs, K9s, KQo, KJo, K7s-K3s, A8s, Q8s, J8s, T8s, 98s, 87s, 86s, A5s, 65s, TT, 99, 77, 66, 55, 22, 76s, 64s, 43s, A4s',
  'AA, KK, QQ, JJ, AKs, AKo, KQs, KJs, KTs, K9s, KQo, 88, 55, A8s, 76s, 64s, 43s, 97s, QJs, QTs, JTs, J9s, T9s, A4s-A2s, AQo',
];
const LAB_TURN = parseCards('Ks 8h 5d 7c');
const SIZES: Record<number, number[]> = { 1: [0.75], 2: [0.33, 0.75], 3: [0.33, 0.75, 1.5] };

// P4-2: the lab's flop sample (PostflopLab.tsx PRESETS.flop) and the same spot with narrow ranges on a two-tone flop
const FLOP: [string, string] = [PRESETS.flop.oop, PRESETS.flop.ip];
const FLOP_NARROW: [string, string] = ['88, KTs, QJs, JTs, 98s, 76s, KJo, A5s', 'AA, AKs, AQs, KQs, QQ, T9s, 65s'];
const flopConfig = (r: [string, string], board: string): PostflopConfig => ({
  pot: 5.9, stack: 32.8, board: parseCards(board), betSizes: [[0.66], [0.66]], raiseSizes: [[0.5], [0.5]], maxRaises: 0,
  streets: { flop: { betSizes: [[0.5], [0.5]], raiseSizes: [[0.5], [0.5]], maxRaises: 1 } }, allinThreshold: 0.1, addAllin: false, donk: false,
  ranges: [classesToCombos(parseRange(r[0])), classesToCombos(parseRange(r[1]))],
});

function config(r: [string, string], nSizes: number, maxRaises: number, stack: number, board = BOARD, lab = false): PostflopConfig {
  return {
    pot: 12, stack, board,
    betSizes: lab ? [[0.33], [0.5, 1]] : [SIZES[nSizes], SIZES[nSizes]], raiseSizes: [[1], [1]],
    allinThreshold: 0.1, maxRaises, addAllin: true,
    ranges: [classesToCombos(parseRange(r[0])), classesToCombos(parseRange(r[1]))],
  };
}

// grid at SPR 5 (pot 12, stack 60: a 40-60bb MTT single-raised pot on the river; at the lab default SPR 1.5 most sizes
// and every raise collapse to all-in, so the trees stay tiny); plus the lab default spot and an SPR 10 stress case
const spots: { id: string; r: [string, string]; s: number; m: number; stack: number; turn?: boolean; lab?: boolean; flop?: string }[] = [
  { id: 'labDefault', r: NARROW, s: 2, m: 2, stack: 18 },
];
for (const [name, r] of [['narrow', NARROW], ['wide', WIDE]] as const)
  for (const s of [1, 2, 3]) for (const m of [0, 1, 2, 3]) spots.push({ id: `${name}.s${s}.r${m}`, r, s, m, stack: 60 });
spots.push({ id: 'wide.s3.r3.spr10', r: WIDE, s: 3, m: 3, stack: 120 });
// P4-1 turn + river (board Ks8h5d2c, 48 rivers), solved like the lab's turn mode (target 0.3 % pot): stack 30 = the lab's
// turn sample (SPR 2.5), stack 60 = SPR 5
for (const [name, r] of [['narrow', NARROW], ['wide', WIDE]] as const)
  for (const s of [1, 2]) for (const stack of [30, 60]) spots.push({ id: `${name}.s${s}.r1.st${stack}`, r, s, m: 1, stack, turn: true });
// P4-1 perf: the lab's turn sample exactly (PostflopLab.tsx PRESETS.turn: board Ks8h5d7c, OOP bets 33, IP 50 / 100,
// raise 100, 1 raise, stack 30, LAB ranges)
spots.push({ id: 'labDefault', r: LAB, s: 0, m: 1, stack: 30, turn: true, lab: true });
spots.push({ id: 'narrow', r: FLOP_NARROW, s: 1, m: 1, stack: 32.8, flop: 'Ks 8s 5d' });
spots.push({ id: 'labDefault', r: FLOP, s: 1, m: 1, stack: 32.8, flop: PRESETS.flop.board });

const rows: string[] = [];
for (const sp of spots) {
  if (only && !`${sp.flop ? 'flop' : sp.turn ? 'turn' : 'river'}.${sp.id}`.includes(only)) continue;
  const eng = new PostflopEngine(mod);
  const mem0 = (eng as unknown as { x: { memory: WebAssembly.Memory } }).x.memory.buffer.byteLength;
  const cfg = sp.flop ? flopConfig(sp.r, sp.flop) : config(sp.r, sp.s, sp.m, sp.stack, sp.lab && sp.turn ? LAB_TURN : sp.turn ? TURN : BOARD, sp.lab);
  const street = sp.flop ? 'flop' : sp.turn ? 'turn' : 'river';
  let ms = 0, sol;
  try {
    const t = performance.now();
    sol = solvePostflop(eng, cfg, { maxIterations: 2000, targetExploitability: sp.flop ? 0.5 : sp.turn ? 0.3 : 0.1, step: sp.flop ? 10 : 25 });
    ms = performance.now() - t;
  } catch (e) {
    rows.push(`${sp.id}: ${(e as Error).message}`);
    continue;
  }
  const mem = (eng as unknown as { x: { memory: WebAssembly.Memory } }).x.memory.buffer.byteLength / 2 ** 20;
  const nh = [sol.hands[0].length, sol.hands[1].length];
  // pure CFR cost (no exploitability checks): 50 iterations on a fresh handle
  const h = eng.create(cfg);
  const entries = h.entries();
  const t1 = performance.now(); h.run(50); const cfrMs = (performance.now() - t1) / 50;
  const t2 = performance.now(); h.exploitability(); const brMs = performance.now() - t2;
  h.dispose();
  const line = `${street}.${sp.id}: hands ${nh.join('/')} nodes ${sol.nodeCount} entries ${entries} | ${sol.iterations} it, expl ${sol.exploitability.toFixed(3)}% | ${ms.toFixed(0)} ms | cfr ${cfrMs.toFixed(2)} ms/it, BR ${brMs.toFixed(2)} ms | wasm mem ${mem.toFixed(1)} MB (start ${(mem0 / 2 ** 20).toFixed(1)})`;
  rows.push(line);
  console.log(line);
  record({ id: `postflop.${street}.${sp.id}`, value: ms, unit: 'ms', better: 'lower', note: `${sol.iterations} it to ${sol.exploitability.toFixed(3)}% pot; ${sol.nodeCount} nodes, ${entries} entries; cfr ${cfrMs.toFixed(2)} ms/it` });
  record({ id: `postflop.${street}.${sp.id}.wasmMemory`, value: mem, unit: 'MB', better: 'lower', note: 'WASM linear memory after solve + export (fresh instance)' });
}
flush(new URL(only || process.env.PF_WASM ? './results/postflop.partial.json' : './results/postflop.json', import.meta.url).pathname);
