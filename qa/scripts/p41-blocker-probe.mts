// P4-1 poker-critic: blocker effect on a flush-completing river inside a turn solve.
// Run: npx vite-node qa/scripts/p41-blocker-probe.mts
import { readFileSync } from 'node:fs';
import { parseCards, RANKS, SUIT_SYMBOLS, rankOf, suitOf } from '../../src/lib/cards';
import { parseRange } from '../../src/lib/hands';
import { classesToCombos, PostflopEngine, reachAlong, runSolve, withStreet } from '../../src/lib/postflop/postflop';
const engine = new PostflopEngine(new WebAssembly.Module(readFileSync('/home/user/gto-trainer/src/lib/postflop/solver.wasm')));
const cl = (c: number) => `${RANKS[rankOf(c)]}${SUIT_SYMBOLS[suitOf(c)]}`;
const cfg = {
  pot: 12, stack: 30, board: parseCards('Ks 8h 5h 2c'), betSizes: [[0.5], [0.75]] as [number[], number[]], raiseSizes: [[1], [1]] as [number[], number[]],
  allinThreshold: 0.1, maxRaises: 1, addAllin: false,
  ranges: [classesToCombos(parseRange('AKo, KQo, KJo, KTo, 99, 77')), classesToCombos(parseRange('AQs, AJs, ATs, A9s, QJs, JTs, T9s, 76s, KK, 88, AQo, QJo'))] as [Float64Array, Float64Array],
};
const s = engine.create(cfg);
runSolve(s, { maxIterations: 2000, targetExploitability: 0.3, step: 25 });
let sol = s.result();
console.log('expl', sol.exploitability.toFixed(3), 'it', sol.iterations);
const root = sol.nodes[0]; if (root.type !== 'decision') throw 0;
const ipId = root.actions[0].child; const ip = sol.nodes[ipId]; if (ip.type !== 'decision') throw 0;
const cc = sol.nodes[ip.actions[0].child]; if (cc.type !== 'chance') throw 0;
const card = parseCards('3h')[0];
const rr = cc.children[cc.cards.indexOf(card)];
sol = withStreet(sol, s.street(rr));
const rn = sol.nodes[rr]; if (rn.type !== 'decision') throw 0;
const ipr = rn.actions[0].child; const ipn = sol.nodes[ipr]; if (ipn.type !== 'decision') throw 0;
const betId = ipn.actions.find((a) => a.kind === 'bet')!.child;
const path = [0, ipId, ip.actions[0].child, rr, ipr, betId];
const reach = reachAlong(sol, path);
const node = sol.nodes[betId]; if (node.type !== 'decision') throw 0;
console.log('OOP facing IP 75% river bet on 3h; actions', node.actions.map((a) => a.kind).join('/'));
const nh = sol.hands[0].length;
const acc: Record<string, [number, number]> = {};
sol.hands[0].forEach((h, i) => {
  if (reach[0][i] <= 0) return;
  const cls = RANKS[rankOf(Math.max(...h.cards))] + RANKS[rankOf(Math.min(...h.cards))];
  const key = `${cls} ${h.cards.some((c) => c === parseCards('Ah')[0]) ? 'with Ah' : 'no Ah'}`;
  const callIdx = node.actions.findIndex((a) => a.kind === 'call');
  acc[key] ??= [0, 0];
  acc[key][0] += reach[0][i] * node.strategy![callIdx * nh + i];
  acc[key][1] += reach[0][i];
});
for (const [k, [c, w]] of Object.entries(acc).sort()) console.log(` ${k.padEnd(12)} call ${(100 * c / w).toFixed(0)}% (w ${w.toFixed(2)})`);
s.dispose();
