// Lab flop sample (arg 1: raise size %, default the preset's): convergence, equity vs own enumeration, flop / turn strategies.
import { P, engine, R, parseCards, evaluate, freq, mix, cats } from './p42-poker-common.mts';
import { PRESETS } from '../../src/components/PostflopLab';
import { actionLabel, potLabel } from '../../src/lib/postflop/labels';
const p = PRESETS.flop; const raise = Number(process.argv[2] ?? p.raises) / 100; const sz = (x: string) => [Number(x) / 100];
const board = parseCards(p.board); const pot = +p.pot, stack = +p.stack;
const s = engine.create({ pot, stack, board, allinThreshold: 0.1, addAllin: p.addAllin, donk: p.donk, betSizes: [sz(p.laterOopBets), sz(p.laterIpBets)], raiseSizes: [[raise], [raise]], maxRaises: +p.laterMaxRaises,
  streets: { flop: { betSizes: [sz(p.oopBets), sz(p.ipBets)], raiseSizes: [[raise], [raise]], maxRaises: +p.maxRaises } }, ranges: [R(p.oop), R(p.ip)] });
const t0 = Date.now(); P.runSolve(s, { maxIterations: 2000, step: 10, targetExploitability: 0.5, maxMs: 180000 });
let sol = s.result(); const H = sol.hands; const W = H.map((h) => h.reduce((t, x) => t + x.weight, 0));
console.log(`raise ${raise}: entries ${s.entries()} it ${sol.iterations} expl ${sol.exploitability.toFixed(3)} ${Date.now() - t0}ms combos ${W} EV ${sol.ev.map((x) => x.toFixed(3))}`);
if (!process.argv[2]) {
  const free = Array.from({ length: 52 }, (_, i) => i).filter((c) => !board.includes(c)); const win = new Float64Array(H[0].length * H[1].length);
  for (let i = 0; i < 49; i++) for (let j = i + 1; j < 49; j++) { const a = free[i], b = free[j]; const sc = H.map((hs) => hs.map((h) => h.cards.includes(a) || h.cards.includes(b) ? -1 : evaluate([...board, a, b, ...h.cards])));
    sc[0].forEach((x, h) => { if (x >= 0) sc[1].forEach((y, o) => { if (y >= 0) win[h * sc[1].length + o] += x > y ? 1 : x === y ? 0.5 : 0; }); }); }
  let num = 0, den = 0, worst = 0; H[0].forEach((h, i) => { let a = 0, d = 0; H[1].forEach((o, j) => { if (h.cards.some((c) => o.cards.includes(c))) return; a += o.weight * win[i * H[1].length + j] / 990; d += o.weight; }); worst = Math.max(worst, Math.abs(a / d - h.equity)); num += a * h.weight; den += d * h.weight; });
  console.log(`OOP range equity (own) ${(100 * num / den).toFixed(3)}% max per-hand diff ${worst.toExponential(2)}`);
}
const kid = (path: number[], i: number) => [...path, (sol.nodes[path.at(-1)!] as any).actions[i].child];
const N = (path: number[]) => sol.nodes[path.at(-1)!] as any;
const lab = (path: number[]) => potLabel(pot, stack, N(path).x) + ' :: ' + N(path).actions.map((a: any) => actionLabel(a, N(path).x, N(path).player, pot, P.streetStart(sol, path))).join(' | ');
const ip = kid([0], 0), fb = kid(ip, 1), vr = kid(fb, 2);
for (const [t, path] of [['root', [0]], ['IP cbet', ip], ['OOP vs cbet', fb], ['IP vs xr', vr]] as [string, number[]][]) console.log(`\n== ${t}: ${freq(sol, path)}\n${lab(path)}\n${cats(sol, path, board)}`);
console.log('\nIP cbet mix', mix(sol, ip)); console.log('\nOOP vs cbet mix', mix(sol, fb)); console.log('\nIP vs xr', mix(sol, vr));
const open = (path: number[], card: string) => { const ch = N(path); const k = ch.cards.indexOf(parseCards(card)[0]); const c = ch.children[k]; if (!sol.nodes[c]) sol = P.withStreet(sol, s.street(c)); return [...path, c]; };
const call = kid(fb, 1), xx = kid(ip, 0);
for (const c of ['7c', '2c', 'Ac', 'Kc', '6d', 'Jh']) {
  const t = open(call, c), t2 = kid(t, 0), tf = kid(t2, 1), y = open(xx, c), y2 = kid(y, 0);
  console.log(`\nturn ${c} after bet-call: OOP ${freq(sol, t)} / IP ${freq(sol, t2)} / OOP facing ${freq(sol, tf)} || ${lab(t2)}\n   after x-x: OOP ${freq(sol, y)} / IP ${freq(sol, y2)}`);
  if (c === '7c' || c === '2c') { const bd = [...board, ...parseCards(c)]; console.log(cats(sol, t2, bd)); const r = open(kid(tf, 1), '3h'); const r2 = kid(r, 0); console.log(' river 3h after b-c b-c:', freq(sol, r), '/', freq(sol, r2), '/', freq(sol, kid(r2, 1)), lab(r2));
    const reach = P.reachAlong(sol, t); // fresh turn solve with the reaching ranges
    if (c === '2c') { const mk = (raises: number, add: boolean) => { const w = [0, 1].map((q) => { const v = new Float64Array(1326); sol.hands[q].forEach((h, i) => { v[P.comboIndex(...h.cards)] = reach[q][i]; }); return v; }) as any;
      const x = N(t).x[0]; const f = P.solvePostflop(engine, { pot: pot + 2 * x, stack: stack - x, board: bd, betSizes: [[0.66], [0.66]], raiseSizes: [[0.5], [0.5]], maxRaises: raises, allinThreshold: 0.1, addAllin: add, donk: false, ranges: w }, { maxIterations: 200, targetExploitability: 0.2, step: 25, maxMs: 60000 });
      const q2 = [0, (f.nodes[0] as any).actions[0].child], q3 = [...q2, (f.nodes[q2[1]] as any).actions[1].child]; console.log(` fresh turn solve raises=${raises} allin=${add} expl ${f.exploitability.toFixed(2)} EV ${f.ev.map((z) => z.toFixed(2))}: ${freq(f, q2)} / ${freq(f, q3)}`); }; mk(0, false); mk(1, true); } }
}
