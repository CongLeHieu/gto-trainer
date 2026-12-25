// What the betting options of a solved flop cost and change: time, OOP's EV, and how often each action is taken.
// node node_modules/vite-node/dist/cli.mjs qa/scripts/donk-flop.mts <on|off> <spot id> <flop> [IP bet sizes: 0.33,0.75]
import { readFileSync } from 'node:fs';
import { withTies } from '../../src/lib/chips';
import equityMatrix from '../../src/lib/equity-matrix.json';
import tieMatrix from '../../src/lib/equity-ties.json';
import { parseCards } from '../../src/lib/cards';
import { flopRanges } from '../../src/lib/play/bots';
import { FLOP_SPOTS, flopConfig, playGame } from '../../src/lib/play/spots';
import { PostflopEngine, reachAlong, runSolve } from '../../src/lib/postflop/postflop';
import { PREFLOP_GRID_ID } from '../../src/lib/preflopGridId';
import { preflopService } from '../../src/lib/preflopService';
import { loadEquityMatrix } from '../../src/lib/pushfold';

const [mode, id, flop, cbets] = process.argv.slice(2);
const m = withTies(loadEquityMatrix(equityMatrix as any), tieMatrix as any);
const service = preflopService({ m, fetchFile: async (n) => JSON.parse(readFileSync(`public/preflop/${PREFLOP_GRID_ID}/${n}.json`, 'utf8')) });
const spot = FLOP_SPOTS.find((s) => s.id === id)!, game = playGame(spot);
const covers = [];
for (const stackBb of spot.covers ?? []) covers.push(await service.get({ ...game, stackBb }, spot.opener));
const s = flopRanges(m, spot, await service.get(game, spot.opener), 'srp', covers)!.spot;
const t0 = Date.now();
const c = flopConfig(s, 'srp', parseCards(flop)), f = c.streets!.flop!;
if (cbets) f.betSizes = [f.betSizes[0], [...cbets.split(',').map(Number), ...f.betSizes[1].filter((x) => x > 2)]];
const solve = new PostflopEngine(new WebAssembly.Module(readFileSync('src/lib/postflop/solver.wasm'))).create({ ...c, oopRaised: mode !== 'off' });
runSolve(solve, { maxIterations: 150, targetExploitability: 0.3, step: 5 });
const r = solve.result();
const mix = (id: number) => {
  const n = r.nodes[id] as any, w = reachAlong(r, path.get(id)!)[n.player as 0 | 1], W = w.reduce((x, y) => x + y, 0);
  return n.actions.map((a: any, i: number) => `${a.kind} ${a.to.toFixed(1)} ${(100 * w.reduce((x, y, h) => x + y * n.strategy[i * w.length + h], 0) / W).toFixed(1)}%`).join(', ');
};
const path = new Map<number, number[]>([[0, [0]]]);
r.nodes.forEach((n, i) => { if (n?.type === 'decision') for (const a of n.actions) path.set(a.child, [...path.get(i)!, a.child]); });
const kids = (i: number) => (r.nodes[i] as any).actions;
console.log(`${id} ${flop} donk ${mode} ${cbets ?? ''}: ${r.iterations} it, ${r.exploitability.toFixed(2)}%, ${((Date.now() - t0) / 1000).toFixed(0)} s, OOP EV ${(100 * r.ev[0] / s.pot).toFixed(2)}% pot, pot ${s.pot} stack ${s.stack}\n  OOP: ${mix(0)}\n  IP after check: ${mix(kids(0)[0].child)}\n  OOP against its first bet: ${mix(kids(kids(0)[0].child)[1].child)}\n  IP against the raise: ${mix(kids(kids(kids(0)[0].child)[1].child)[2].child)}`);
