// What a flop donk bet costs and changes in the solved flops: tree size, time, OOP's EV and how often it leads.
// node node_modules/vite-node/dist/cli.mjs qa/scripts/donk-flop.mts <off|flop|all> <spot id> <flop> [donk size]
import { readFileSync } from 'node:fs';
import { withTies } from '../../src/lib/chips';
import equityMatrix from '../../src/lib/equity-matrix.json';
import tieMatrix from '../../src/lib/equity-ties.json';
import { parseCards } from '../../src/lib/cards';
import { flopRanges } from '../../src/lib/play/bots';
import { FLOP_SPOTS, flopConfig, playGame } from '../../src/lib/play/spots';
import { PostflopEngine, runSolve } from '../../src/lib/postflop/postflop';
import { PREFLOP_GRID_ID } from '../../src/lib/preflopGridId';
import { preflopService } from '../../src/lib/preflopService';
import { loadEquityMatrix } from '../../src/lib/pushfold';

const [mode, id, flop, size] = process.argv.slice(2);
const m = withTies(loadEquityMatrix(equityMatrix as any), tieMatrix as any);
const service = preflopService({ m, fetchFile: async (n) => JSON.parse(readFileSync(`public/preflop/${PREFLOP_GRID_ID}/${n}.json`, 'utf8')) });
const spot = FLOP_SPOTS.find((s) => s.id === id)!, game = playGame(spot);
const covers = [];
for (const stackBb of spot.covers ?? []) covers.push(await service.get({ ...game, stackBb }, spot.opener));
const s = flopRanges(m, spot, await service.get(game, spot.opener), 'srp', covers)!.spot;
const t0 = Date.now();
const base = flopConfig(s, 'srp', parseCards(flop));
if (size) base.streets!.flop!.betSizes = [[+size], base.streets!.flop!.betSizes[1]];
const solve = new PostflopEngine(new WebAssembly.Module(readFileSync('src/lib/postflop/solver.wasm'))).create({ ...base, donk: mode === 'all', oopRaised: mode !== 'off' });
runSolve(solve, { maxIterations: 150, targetExploitability: 0.3, step: 5 });
const r = solve.result(), root = r.nodes[0] as any, w = r.hands[0].map((h) => h.weight), W = w.reduce((a, b) => a + b, 0);
const freq = root.actions.map((a: any, i: number) => `${a.kind} ${(100 * w.reduce((x, y, h) => x + y * root.strategy[i * w.length + h], 0) / W).toFixed(1)}%`);
console.log(`${id} ${flop} donk ${mode} ${size ?? ''}: ${r.iterations} it, ${r.exploitability.toFixed(2)}%, ${((Date.now() - t0) / 1000).toFixed(0)} s, OOP EV ${(100 * r.ev[0] / s.pot).toFixed(2)}% pot, ${freq.join(', ')}`);
