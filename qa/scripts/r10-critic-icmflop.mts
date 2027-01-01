// One flop on chips and on the bubble / final table with the same tree. npx vite-node qa/scripts/r10-critic-icmflop.mts btn40 srp "Kc 7d 3h" bubble [fixed]
// `fixed`: the chip ranges in both (the postflop effect alone).
import { readFileSync } from 'node:fs';
import { nodeDeps } from '../../tests/playHelpers';
import { shippedTieMatrix } from '../../tests/helpers';
import { preflopService } from '../../src/lib/preflopService';
import { PREFLOP_GRID_ID } from "../../src/lib/preflopGridId";
import { parseCards } from '../../src/lib/cards';
import { stageGame, stageWorth, ownFlopConfig } from '../../src/lib/play/flopLookup';
import { PLAY_SPOTS, bbSeat, playGame } from '../../src/lib/play/spots';
import { preflopSpot } from '../../src/lib/postflop/preflopSpot';

import { defaultSettings } from '../../src/lib/tournament';
import { actionFrequencies, PostflopEngine, reachAlong, solvePostflop } from '../../src/lib/postflop/postflop';
const [id, pot, board, stage, fixed] = process.argv.slice(2), spot = PLAY_SPOTS.find((s) => s.id === id)!, game = playGame(spot);
const OWN = process.env.STACKS?.split(',').map(Number);
const engine = new PostflopEngine(new WebAssembly.Module(readFileSync(new URL('../../src/lib/postflop/solver.wasm', import.meta.url))));
const icmOf = (g: any, o: number, icm: any) => preflopService({ m: shippedTieMatrix(), fetchFile: async (name) => JSON.parse(readFileSync(new URL(`../../public/preflop/${PREFLOP_GRID_ID}/${name}.json`, import.meta.url), "utf8")) }).getIcm(g, o, icm, undefined, true);
const chip = await nodeDeps(() => 0).preflop(game, spot.opener), r = stageGame(defaultSettings(), spot, stage as any); if ('reason' in r) throw new Error(r.reason);
if (OWN) r.game = { ...r.game, stacks: OWN };
const show = (name: string, res: any, icm: boolean) => {
  const s = preflopSpot(game, res, bbSeat(spot), pot as any)!; const t0 = Date.now();
  const sum = (x: number[]) => x.reduce((a, b) => a + b, 0) / 169;
  const c = { ...ownFlopConfig(s, pot as any, parseCards(board)), utility: icm ? stageWorth(r.game, spot)(s.pot, s.stack) : undefined };
  const sol = solvePostflop(engine, c, { maxIterations: 60, targetExploitability: 0.6, step: 10 });
  console.log(`-- ${name} pot ${s.pot} stack ${s.stack} combos ${c.ranges.map((x) => x.reduce((a, b) => a + b, 0).toFixed(0))} expl ${sol.exploitability.toFixed(2)} it ${sol.iterations} ${Math.round((Date.now() - t0) / 1000)}s ev ${sol.ev.map((x: number) => x.toFixed(2))}`);
  const go = (path: number[], label: string, depth: number) => { const n = sol.nodes[path[path.length - 1]]; if (n.type !== 'decision') return; const f = actionFrequencies(sol, path[path.length - 1], reachAlong(sol, path)[n.player]);
    console.log(`  ${label || 'root'} P${n.player}: ${n.actions.map((a, i) => `${a.kind}${a.to ? a.to.toFixed(1) : ''} ${(100 * f[i]).toFixed(0)}`).join(' ')}`);
    if (depth < 3) n.actions.forEach((a) => { if ((depth === 0 && a.kind === 'check') || (depth > 0 && ['bet', 'raise', 'allin'].includes(a.kind))) go([...path, a.child], `${label}/${a.kind}${a.to ? a.to.toFixed(1) : ''}`, depth + 1); }); };
  go([0], '', 0);
};
show('chips', chip, false);
if (fixed) show(`${stage}, chip ranges`, chip, true);
else show(stage, await icmOf(game, spot.opener, r.game), true);
