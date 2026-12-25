// Independent evaluation (own evaluator scores, own tree walk) of the exported flop strategies: EV, best response, equity.
import { P, engine, R, parseCards, evaluate } from './p42-poker-common.mts';
const cases: [string, any][] = [
  ['rainbow donk+allin', { board: 'Ks 8h 5d', oop: '88, KTs, QJs, 76s', ip: 'AA, KQs, T9s, A5s', donk: true, addAllin: true, pot: 6, stack: 12 }],
  ['two-tone nodonk', { board: 'Ks 8s 5d', oop: '88, KTs, QJs, 76s', ip: 'AA, KQs, T9s, A5s', donk: false, addAllin: false, pot: 6, stack: 20 }],
  ['monotone', { board: '9s 6s 2s', oop: '99, KJs, 87s', ip: 'AA, KQs, A9s', donk: true, addAllin: false, pot: 6, stack: 20 }],
  ['paired', { board: '7s 7h 2d', oop: '87s, 55, KJs', ip: 'AA, KQs, 22', donk: false, addAllin: false, pot: 6, stack: 20 }],
];
for (const [label, c] of cases) {
  const board = parseCards(c.board);
  const cfg: any = { pot: c.pot, stack: c.stack, board, betSizes: [[0.66], [0.66]], raiseSizes: [[1], [1]], maxRaises: 0, allinThreshold: 0.1, addAllin: c.addAllin, donk: c.donk, ranges: [R(c.oop), R(c.ip)],
    streets: { flop: { betSizes: [[0.5], [0.5]], raiseSizes: [[0.5], [0.5]], maxRaises: 1 } } };
  const s = engine.create(cfg); P.runSolve(s, { maxIterations: 60, step: 10, targetExploitability: 0.3 });
  const sol = s.result(); const H = sol.hands; const n = [H[0].length, H[1].length];
  const nodes: any[] = sol.nodes.slice(); const loaded = new Set<number>();
  const cache = new Map<string, number[][]>();
  const scores = (cards: number[]) => { const k = [...cards].sort().join(); let v = cache.get(k); if (!v) { v = H.map((hs) => hs.map((h) => h.cards.some((x) => cards.includes(x)) ? -1 : evaluate([...board, ...cards, ...h.cards]))); cache.set(k, v); } return v; };
  const ok = H[0].map((a) => H[1].map((b) => !a.cards.some((x) => b.cards.includes(x))));
  const compat = (p: number, h: number, o: number) => (p ? ok[o][h] : ok[h][o]);
  const idx = H.map((hs) => new Map(hs.map((h, i) => [P.comboIndex(...h.cards), i])));
  // value per hand of p (cf. opponent reach), br = best response else average strategy; reaches both players'
  const show = (p: number, x: number[], dealt: number[], ro: number[]) => { const sc = scores(dealt); return H[p].map((_, h) => { if (sc[p][h] < 0) return 0; let v = 0; for (let o = 0; o < n[1 - p]; o++) if (ro[o] && sc[1 - p][o] >= 0 && compat(p, h, o)) { const a = sc[p][h], b = sc[1 - p][o]; v += ro[o] * (a > b ? cfg.pot + x[1 - p] : a < b ? -x[p] : cfg.pot / 2); } return v; }); };
  function walk(id: number, p: number, dealt: number[], ro: number[], br: boolean): number[] {
    const N = nodes[id];
    if (N.type === 'fold') return H[p].map((_, h) => { let t = 0; for (let o = 0; o < n[1 - p]; o++) if (compat(p, h, o)) t += ro[o]; return t * (N.folder === p ? -N.x[p] : cfg.pot + N.x[1 - p]); });
    if (N.type === 'showdown') return show(p, N.x, dealt, ro);
    const free = Array.from({ length: 52 }, (_, i) => i).filter((i) => !board.includes(i) && !dealt.includes(i));
    if (N.type === 'runout') {
      const out = new Array(n[p]).fill(0); const ways = dealt.length ? 44 : 990;
      const add = (d: number[]) => { const v = show(p, N.x, d, ro); for (let h = 0; h < n[p]; h++) out[h] += v[h] / ways; };
      if (dealt.length) for (const a of free) add([...dealt, a]); else free.forEach((a, i) => free.slice(i + 1).forEach((b) => add([a, b])));
      return out;
    }
    if (N.type === 'chance') {
      const out = new Array(n[p]).fill(0); const ways = dealt.length ? 44 : 45;
      N.cards.forEach((c: number, k: number) => {
        const ch = N.children[k], own = N.cards[N.children.indexOf(ch)];
        if (!loaded.has(ch)) { loaded.add(ch); for (const [i, nd] of s.street(ch)) nodes[i] = nd; }
        const A = c & 3, B = own & 3, sw = (x: number) => ((x & 3) === A ? x - A + B : (x & 3) === B ? x - B + A : x);
        const m = H.map((hs, q) => hs.map((h) => idx[q].get(P.comboIndex(sw(h.cards[0]), sw(h.cards[1])))!)); // hand -> owner-frame hand
        const r2 = new Array(n[1 - p]).fill(0); ro.forEach((r, o) => { if (r && !H[1 - p][o].cards.includes(c)) r2[m[1 - p][o]] = r; });
        const v = walk(ch, p, [...dealt, own], r2, br);
        for (let h = 0; h < n[p]; h++) if (!H[p][h].cards.includes(c)) out[h] += v[m[p][h]] / ways;
      });
      return out;
    }
    const nh = n[N.player];
    if (N.player !== p) { const out = new Array(n[p]).fill(0); N.actions.forEach((a: any, k: number) => { const v = walk(a.child, p, dealt, ro.map((r, o) => r * N.strategy[k * nh + o]), br); v.forEach((z, h) => (out[h] += z)); }); return out; }
    const vs = N.actions.map((a: any) => walk(a.child, p, dealt, ro, br));
    return H[p].map((_, h) => br ? Math.max(...vs.map((v: number[]) => v[h])) : vs.reduce((t: number, v: number[], k: number) => t + v[h] * N.strategy[k * nh + h], 0));
  }
  const w = H.map((hs) => hs.map((h) => h.weight)); let pairs = 0; w[0].forEach((a, i) => w[1].forEach((b, j) => { if (ok[i][j]) pairs += a * b; }));
  const ev = [0, 1].map((p) => { const v = walk(0, p, [], w[1 - p], false); let worst = 0; const t = v.reduce((q, z, h) => { let c = 0; for (let o = 0; o < n[1 - p]; o++) if (compat(p, h, o)) c += w[1 - p][o]; if (c) worst = Math.max(worst, Math.abs(z / c - H[p][h].ev)); return q + z * w[p][h]; }, 0); return [t / pairs, worst]; });
  const br = [0, 1].map((p) => walk(0, p, [], w[1 - p], true).reduce((t, z, h) => t + z * w[p][h], 0) / pairs);
  console.log(`${label}: it ${sol.iterations} nodes ${sol.nodeCount} | EV engine ${sol.ev.map((x) => x.toFixed(5))} mine ${ev.map((e) => e[0].toFixed(5))} max per-hand EV diff ${ev.map((e) => e[1].toExponential(1))} | expl engine ${sol.exploitability.toFixed(4)}% mine ${(100 * (br[0] + br[1] - cfg.pot) / 2 / cfg.pot).toFixed(4)}%`);
  s.dispose();
}
