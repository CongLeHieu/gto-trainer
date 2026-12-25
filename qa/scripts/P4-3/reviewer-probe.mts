import { readFileSync } from 'node:fs';
import { parseCards } from '../../../src/lib/cards.ts';
import { classOf, parseRange, HAND_CLASSES } from '../../../src/lib/hands.ts';
import * as P from '../../../src/lib/postflop/postflop.ts';
import { evaluate } from '../../../src/lib/evaluator.ts';
const eng = new P.PostflopEngine(new WebAssembly.Module(readFileSync('/home/user/gto-trainer/src/lib/postflop/solver.wasm')));
const r = (s: string) => P.classesToCombos(parseRange(s));
const s = eng.create({ pot: 6, stack: 20, board: parseCards('Kh 8h 5c 2s'), betSizes: [[0.66],[0.66]], raiseSizes: [[1],[1]], allinThreshold: .1, maxRaises: 0, addAllin: false,
  ranges: [r('88, KTs, QJs, 76s, A5s, AQs, JTs'), r('AA, KQs, T9s, 65s, QQ, AJs')] } as any);
s.run(400); let sol = s.result();
// 1. class table at the root: per-combo best vs best of class averages
const ev = s.actionEv(0, P.reachAlong(sol, [0])[1]), n = sol.hands[0].length, nd: any = sol.nodes[0];
for (const c of HAND_CLASSES) {
  const hs = sol.hands[0].map((h, i) => [h, i] as const).filter(([h]) => classOf(h.cards[0], h.cards[1]) === c.index).map(([, i]) => i);
  if (!hs.length) continue;
  const avg = P.classActionEv(sol, 0, P.reachAlong(sol, [0])[0], ev, c.index)!;
  const lossSolver = hs.reduce((x, h) => x + Math.max(ev[h], ev[n + h]) - nd.strategy[h] * ev[h] - nd.strategy[n + h] * ev[n + h], 0) / hs.length;
  const f1 = hs.reduce((x, h) => x + nd.strategy[n + h], 0) / hs.length;
  console.log(c.label, 'betfreq', f1.toFixed(2), 'class EV check/bet', avg.map((x) => x.toFixed(3)).join('/'), 'true solver loss', lossSolver.toFixed(3));
}
// 2. river node inside the turn tree: call EV vs brute force (evaluator.ts), for every river card incl. mapped ones
const N = (id: number) => sol.nodes[id] as any;
const ip = N(0).actions[0].child, ch = N(ip).actions[0].child;
let worst = 0, cnt = 0;
for (const k in N(ch).cards) {
  const card = N(ch).cards[k], d = P.dealCard(N(ch), P.SAME_SUITS, card)!;
  sol = P.withStreet(sol, s.street(d.child));
  const ip2 = N(d.child).actions[0].child, bet = N(ip2).actions.find((a: any) => a.kind === 'bet'); if (!bet) continue;
  const path = [0, ip, ch, d.child, ip2, bet.child], re = P.reachAlong(sol, path), v = s.actionEv(bet.child, re[1]);
  const board = [...parseCards('Kh 8h 5c 2s'), card], b = N(bet.child).x[1] - N(bet.child).x[0];
  for (let i = 0; i < n; i++) {
    const [a, c] = sol.hands[0][i].cards; if (board.includes(a) || board.includes(c)) continue;
    const h = P.handIndex(sol, 0, [a, c], d.suits); let w = 0, t = 0;
    sol.hands[1].forEach((o) => { if (o.cards.some((x) => x === a || x === c || board.includes(x))) return;
      const q = re[1][P.handIndex(sol, 1, o.cards as any, d.suits)]; t += q; const m = evaluate([a, c, ...board]), y = evaluate([...o.cards, ...board]); w += q * (m > y ? 1 : m === y ? .5 : 0); });
    if (Number.isNaN(v[n + h])) continue;
    worst = Math.max(worst, Math.abs(v[n + h] - (w / t * (6 + 2 * b) - b))); cnt++;
  }
}
console.log('river call EV worst diff', worst, 'over', cnt);
