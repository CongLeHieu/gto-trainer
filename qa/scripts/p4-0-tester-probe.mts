// P4-0 tester probe: behaviour of the committed postflop WASM on edge configs.
import { readFileSync } from 'node:fs';
import { parseCards } from '../../src/lib/cards';
import { HAND_BY_LABEL } from '../../src/lib/hands';
import { classesToCombos, NUM_COMBOS, PostflopEngine, PostflopConfig, solvePostflop, comboIndex } from '../../src/lib/postflop/postflop';
const engine = new PostflopEngine(new WebAssembly.Module(readFileSync(new URL('../../src/lib/postflop/solver.wasm', import.meta.url))));
const cls = (l: string[]) => { const r = new Array(169).fill(0); for (const x of l) r[HAND_BY_LABEL.get(x)!.index] = 1; return r; };
const base: PostflopConfig = { pot: 10, stack: 10, board: parseCards('2c 7d 9h Ks 3c'), betSizes: [[1], [1]], raiseSizes: [[], []], allinThreshold: 0, maxRaises: 0, addAllin: true,
  ranges: [classesToCombos(cls(['QQ', 'AA'])), classesToCombos(cls(['KK', 'JTs']))] };
const show = (name: string, c: Partial<PostflopConfig>) => {
  try { const s = solvePostflop(engine, { ...base, ...c }, { maxIterations: 200 });
    console.log(name, 'nodes', s.nodes.length, s.nodes.map((n) => n.type === 'decision' ? `D${n.player}[${n.actions.map((a) => a.kind + a.to).join(',')}]` : n.type).join(' '), 'ev', s.ev.map((x) => x.toFixed(3)), 'expl', s.exploitability.toFixed(4));
  } catch (e) { console.log(name, 'ERR', (e as Error).message, (e as Error).constructor.name); }
};
show('stack0', { stack: 0 });
show('allin-only', { betSizes: [[], []] });
for (let r = 0; r <= 4; r++) show('maxRaises' + r, { stack: 100, raiseSizes: [[1], [1]], maxRaises: r });
show('maxRaises9', { maxRaises: 9 });
show('maxRaises1.5', { maxRaises: 1.5 });
show('maxRaises-1', { maxRaises: -1 });
show('pot0', { pot: 0 });
show('potNaN', { pot: NaN });
show('stackNeg', { stack: -1 });
show('stackInf', { stack: Infinity });
show('bet0', { betSizes: [[0], [1]] });
show('bet9', { betSizes: [[1, 2, 3, 4, 5, 6, 7, 8, 9], [1]] });
show('thrNeg', { allinThreshold: -0.1 });
show('board4', { board: parseCards('2c 7d 9h Ks') });
show('board6', { board: parseCards('2c 7d 9h Ks 3c 4c') });
show('board52', { board: [52, 1, 2, 3, 4] });
show('board-1', { board: [-1, 1, 2, 3, 4] });
show('board1.5', { board: [1.5, 8, 2, 3, 4] });
const nan = new Float64Array(NUM_COMBOS); nan[0] = NaN; nan.set(base.ranges[0] as Float64Array); nan[comboIndex(0,4)] = NaN;
show('rangeNaN', { ranges: [nan, base.ranges[1]] });
const neg = Float64Array.from(base.ranges[0]); neg[comboIndex(0, 4)] = -0.5;
show('rangeNeg', { ranges: [neg, base.ranges[1]] });
show('rangeShort', { ranges: [new Float64Array(10).fill(1), base.ranges[1]] });
show('rangeLong', { ranges: [new Float64Array(2000).fill(1), base.ranges[1]] });
const blocked = new Float64Array(NUM_COMBOS); for (const [a, b] of [[0, 21], [0, 30]]) blocked[comboIndex(a, b)] = 1; // board-blocked combos
show('blocked', { ranges: [blocked, base.ranges[1]] });
const one = new Float64Array(NUM_COMBOS); one[comboIndex(48, 44)] = 1;
show('sameCombo', { ranges: [one, one] });
show('half', { ranges: [Float64Array.from(base.ranges[0], (x) => x * 0.5), base.ranges[1]] });
show('over1', { ranges: [Float64Array.from(base.ranges[0], (x) => x * 3), base.ranges[1]] });
const s = engine.create(base); try { s.run(0); console.log('run0 expl', s.exploitability(), s.result().iterations); } finally { s.dispose(); }
let calls = 0; const r = solvePostflop(engine, base, { maxIterations: 100, step: 0, targetExploitability: -1, onProgress: () => (++calls < 20 ? undefined : false) });
console.log('step0 calls', calls, 'iterations', r.iterations);
