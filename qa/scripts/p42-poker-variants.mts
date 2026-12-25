// K85r with medium ranges: how much the flop depends on the stop target, later-street raises, raise size, donk.
import { P, engine, R, parseCards, freq, mix } from './p42-poker-common.mts';
const BB = '22-99, A8s-ATs, A5s-A2s, K7s-KJs, Q8s+, J8s+, T8s+, 97s+, 86s+, 75s+, 64s+, KTo, QTo';
const BTN = '55+, A8s+, A5s-A2s, K8s+, QTs+, JTs, T9s, 98s, 87s, 76s, AJo+, KQo';
const run = (label: string, o: any) => {
  const s = engine.create({ pot: 5.9, stack: 32.8, board: parseCards(o.board ?? 'Ks 8h 5d'), allinThreshold: 0.1, addAllin: false, donk: !!o.donk, betSizes: [[0.66], [0.66]], raiseSizes: [[0.5], [0.5]], maxRaises: o.later ?? 0, streets: { flop: { betSizes: [o.donk ? [0.33] : [], [0.5]], raiseSizes: [[o.raise ?? 1], [o.raise ?? 1]], maxRaises: 1 } }, ranges: [R(BB), R(BTN)] });
  const t = Date.now(); P.runSolve(s, { maxIterations: 600, step: 10, targetExploitability: o.t ?? 0.5, maxMs: o.ms ?? 100000 }); const sol = s.result(); s.dispose();
  const ch = (p: number[], i: number) => [...p, (sol.nodes[p.at(-1)!] as any).actions[i].child]; const ip = ch([0], 0), f = ch(ip, 1);
  console.log(`\n${label}: ${sol.hands.map((h) => h.length)} it ${sol.iterations} expl ${sol.exploitability.toFixed(2)} ${Date.now() - t}ms EV ${sol.ev.map((x) => x.toFixed(3))}\n root ${freq(sol, [0])}\n ${freq(sol, ip)}\n ${freq(sol, f)}`);
  const n: any = sol.nodes[ip.at(-1)!]; return [ip, f].map((p) => { const m = P.classMix(sol, p.at(-1)!, P.reachAlong(sol, p)[(sol.nodes[p.at(-1)!] as any).player as 0 | 1]); return m; });
};
const cmp = (a: any, b: any) => [0, 1].map((k) => { let t = 0, w = 0, mx = 0; a[k].forEach((m: any, i: number) => { if (m.weight > 0) { const d = m.freqs.reduce((q: number, f: number, j: number) => q + Math.abs(f - b[k][i].freqs[j]) / 2, 0); t += d * m.weight; w += m.weight; mx = Math.max(mx, d); } }); return `avg ${(100 * t / w).toFixed(1)}pp max ${(100 * mx).toFixed(0)}pp`; }).join(' | ');
if (process.argv[2] !== '765') {
  const A = run('base 0.5%', {}); const B = run('tight 0.12%', { t: 0.12 }); console.log('class mix change base->tight [cbet | vs cbet]', cmp(A, B));
  run('raise 50%', { raise: 0.5 }); run('later 1 raise', { later: 1, ms: 120000 }); run('donk K85', { donk: 1 });
}
run('no donk 765tt', { board: '7h 6h 5c' }); run('donk 765tt', { donk: 1, board: '7h 6h 5c' });
