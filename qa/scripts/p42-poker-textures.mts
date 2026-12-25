// Medium ranges (~150-200 combos), BTN vs BB single-raised pot at 35 bb, different textures; c-bet 33 / 75.
import { P, engine, R, parseCards, freq, cats } from './p42-poker-common.mts';
const BB = '22-99, A2s-ATs, K7s-KJs, Q8s+, J8s+, T8s+, 97s+, 86s+, 75s+, 64s+, 54s, ATo, KTo, QTo, JTo';
const BTN = '22+, A2s+, K8s+, Q9s+, J9s+, T8s+, 98s, 87s, 76s, AJo+, KQo, A5o';
for (const b of process.argv.slice(2)) {
  const board = parseCards(b);
  const s = engine.create({ pot: 5.9, stack: 32.8, board, allinThreshold: 0.1, addAllin: false, donk: false, betSizes: [[0.66], [0.66]], raiseSizes: [[0.5], [0.5]], maxRaises: 0, streets: { flop: { betSizes: [[], [0.33, 0.75]], raiseSizes: [[0.5], [0.5]], maxRaises: 1 } }, ranges: [R(BB), R(BTN)] });
  const t = Date.now(); P.runSolve(s, { maxIterations: 300, step: 10, targetExploitability: 0.5, maxMs: 90000 }); const sol = s.result();
  const ch = (path: number[], i: number) => [...path, (sol.nodes[path.at(-1)!] as any).actions[i].child]; const ip = ch([0], 0);
  const eq = sol.hands[1].reduce((q, h) => q + h.weight * h.equity, 0) / sol.hands[1].reduce((q, h) => q + h.weight, 0);
  console.log(`\n### ${b}: combos ${sol.hands.map((h) => h.length)} it ${sol.iterations} expl ${sol.exploitability.toFixed(2)} ${Date.now() - t}ms EV ${sol.ev.map((x) => x.toFixed(2))} IP eq ~${(100 * eq).toFixed(1)}%`);
  console.log(freq(sol, ip)); console.log(cats(sol, ip, board)); for (const i of [1, 2]) { const f = ch(ip, i); console.log(freq(sol, f)); console.log(cats(sol, f, board)); }
  s.dispose();
}
