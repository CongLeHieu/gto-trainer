// P4-1 poker-critic probe: turn sample spot, river card removal, nuts / blockers, subgame consistency, labels.
// Run: npx vite-node qa/scripts/p41-poker-probe.mts
import { readFileSync } from 'node:fs';
import { evaluate } from '../../src/lib/evaluator';
import { parseCards, RANKS, SUIT_SYMBOLS, rankOf, suitOf } from '../../src/lib/cards';
import { HAND_CLASSES, parseRange } from '../../src/lib/hands';
import {
  actionFrequencies, classesToCombos, classMix, comboIndex, PostflopConfig, PostflopEngine, PostflopSolution, reachAlong, runSolve, withStreet,
} from '../../src/lib/postflop/postflop';

const engine = new PostflopEngine(new WebAssembly.Module(readFileSync('/home/user/gto-trainer/src/lib/postflop/solver.wasm')));
const OOP_RANGE = 'K9s-K5s, KTo-K9o, 88-77, 55, A8s, A5s, Q8s, J8s, T8s, 98s, 87s, 76s, 65s, 64s, 43s, QJs, JTs, T9s, 99, 66';
const IP_RANGE = 'AA, KK, AKs, AKo, KQs, KQo, KJs, KJo, KTs, K8s, 88, 77, 55, A8s, A5s, 98s, 64s, 43s, QJs, JTs, T9s, Q9s, J9s, 96s, 86s';
const cl = (c: number) => `${RANKS[rankOf(c)]}${SUIT_SYMBOLS[suitOf(c)]}`;

function preset(over: Partial<PostflopConfig> = {}): PostflopConfig {
  return {
    pot: 12, stack: 30, board: parseCards('Ks 8h 5d 2c'), betSizes: [[0.5], [0.5, 1]], raiseSizes: [[1], [1]],
    allinThreshold: 0.1, maxRaises: 1, addAllin: true,
    ranges: [classesToCombos(parseRange(OOP_RANGE)), classesToCombos(parseRange(IP_RANGE))], ...over,
  };
}

function countCombos(cfg: PostflopConfig) {
  return [0, 1].map((p) => {
    let n = 0;
    for (let a = 0, i = 0; a < 52; a++) for (let b = a + 1; b < 52; b++, i++) if (cfg.ranges[p][i] > 0 && !cfg.board.includes(a) && !cfg.board.includes(b)) n += cfg.ranges[p][i];
    return n;
  });
}

function showMix(sol: PostflopSolution, node: number, reach: Float64Array, labels: string[]) {
  const n = sol.nodes[node];
  if (n.type !== 'decision') return;
  const mix = classMix(sol, node, reach);
  const acts = n.actions.map((a) => `${a.kind}${a.kind === 'check' || a.kind === 'fold' ? '' : '@' + a.to.toFixed(1)}`);
  console.log(`   actions: ${acts.join(' | ')}   overall: ${actionFrequencies(sol, node, reach).map((f) => (f * 100).toFixed(0)).join('/')}`);
  for (const l of labels) {
    const hc = HAND_CLASSES.find((h) => h.label === l)!;
    const m = mix[hc.index];
    if (m.weight > 0) console.log(`   ${l.padEnd(4)} w=${m.weight.toFixed(2)} ${m.freqs.map((f) => (f * 100).toFixed(0)).join('/')}  ev=${m.ev.toFixed(2)}`);
    else console.log(`   ${l.padEnd(4)} (absent)`);
  }
}

/** EV of OOP in a river subtree from the solved strategies (TS evaluator), chips start-of-solve basis. */
function subtreeEv(sol: PostflopSolution, node: number, reach: [Float64Array, Float64Array], board: number[]): number {
  const h0 = sol.hands[0], h1 = sol.hands[1];
  let num = 0, den = 0;
  const pot = sol.nodes.length ? (sol as unknown as { _pot: number })._pot : 0;
  for (let i = 0; i < h0.length; i++) {
    if (reach[0][i] <= 0) continue;
    const [a, b] = h0[i].cards;
    const s0 = evaluate([...board, a, b]);
    for (let j = 0; j < h1.length; j++) {
      if (reach[1][j] <= 0) continue;
      const [c, d] = h1[j].cards;
      if (c === a || c === b || d === a || d === b) continue;
      const s1 = evaluate([...board, c, d]);
      const w = reach[0][i] * reach[1][j];
      const rec = (id: number, p: number): number => {
        const n = sol.nodes[id];
        if (n.type === 'fold') return n.folder === 0 ? -n.x[0] : pot + n.x[1];
        if (n.type === 'showdown') return s0 > s1 ? pot + n.x[1] : s0 < s1 ? -n.x[0] : pot / 2;
        if (n.type !== 'decision') throw new Error('unexpected');
        const nh = n.player === 0 ? h0.length : h1.length, h = n.player === 0 ? i : j;
        let v = 0;
        n.actions.forEach((act, k) => { const s = n.strategy![k * nh + h]; if (s > 0) v += s * rec(act.child, p * s); });
        return v;
      };
      num += w * rec(node, 1);
      den += w;
    }
  }
  return num / den;
}

function main() {
  const cfg = preset();
  console.log('combos OOP/IP', countCombos(cfg).map((x) => x.toFixed(0)));
  const s = engine.create(cfg);
  const t0 = Date.now();
  runSolve(s, { maxIterations: 2000, targetExploitability: 0.3, step: 25 });
  let sol = s.result();
  (sol as unknown as { _pot: number })._pot = cfg.pot;
  console.log(`turn preset: it=${sol.iterations} expl=${sol.exploitability.toFixed(3)}% ms=${Date.now() - t0} EV OOP=${sol.ev[0].toFixed(2)} IP=${sol.ev[1].toFixed(2)}`);
  const r0 = reachAlong(sol, [0]);
  console.log(' OOP turn root:');
  showMix(sol, 0, r0[0], ['KK', 'K8s', '88', '55', 'K9s', 'KTo', '99', '77', '66', 'A5s', '43s', '64s', '76s', 'QJs', 'JTs', 'A8s', '98s']);
  const root = sol.nodes[0];
  if (root.type !== 'decision') throw 0;
  const ipId = root.actions[0].child;
  const pathIp = [0, ipId];
  console.log(' IP after check:');
  showMix(sol, ipId, reachAlong(sol, pathIp)[1], ['AA', 'KK', 'AKo', 'KQo', 'KJo', 'K8s', '88', '55', 'A5s', '43s', '64s', 'QJs', 'JTs', 'T9s', 'Q9s', '96s', '86s', 'A8s']);
  // labels of every action on the turn->call->river line
  const ip = sol.nodes[ipId];
  if (ip.type !== 'decision') throw 0;
  // after check, IP bets 50% (first bet)
  const bet = ip.actions.find((a) => a.kind === 'bet')!;
  const oopFacing = sol.nodes[bet.child];
  if (oopFacing.type !== 'decision') throw 0;
  console.log(' OOP facing IP 50% bet:');
  showMix(sol, bet.child, reachAlong(sol, [0, ipId, bet.child])[0], ['K9s', 'KTo', '88', '55', 'A5s', '43s', '64s', '99', '77', '66', 'A8s', 'QJs', 'JTs']);
  const call = oopFacing.actions.find((a) => a.kind === 'call')!;
  const chanceAfterCall = sol.nodes[call.child];
  if (chanceAfterCall.type !== 'chance') throw 0;

  // check-check -> river cards
  const ccId = ip.actions[0].child;
  const cc = sol.nodes[ccId];
  if (cc.type !== 'chance') throw 0;
  for (const rc of ['6c', 'Kh', '8s', 'Ah', '2h']) {
    const card = parseCards(rc)[0];
    const k = cc.cards.indexOf(card);
    const rr = cc.children[k];
    sol = withStreet(sol, s.street(rr));
    (sol as unknown as { _pot: number })._pot = cfg.pot;
    const path = [0, ipId, ccId, rr];
    const reach = reachAlong(sol, path);
    // blocked hands absent
    let leak = 0;
    for (const p of [0, 1] as const) sol.hands[p].forEach((h, i) => { if (h.cards.includes(card) && reach[p][i] > 0) leak++; });
    console.log(`\n river ${rc} after check-check (blocked hands with reach>0: ${leak}) OOP:`);
    showMix(sol, rr, reach[0], ['K9s', 'KTo', '88', '55', '43s', '64s', '76s', 'A5s', '99', '66', 'A8s', 'JTs']);
    const rn = sol.nodes[rr];
    if (rn.type !== 'decision') throw 0;
    const ipr = rn.actions[0].child;
    console.log(`  IP after river check:`);
    showMix(sol, ipr, reachAlong(sol, [...path, ipr])[1], ['AA', 'KK', 'AKo', 'K8s', '88', '55', '43s', '64s', 'A5s', 'QJs', 'JTs', 'T9s', 'Q9s', '96s', '86s']);
    // label semantics: the "to" on a river node vs actual chips this street
    // subgame consistency: EV of OOP in this river from the solve vs a fresh river solve with the reaching ranges
    const board5 = [...cfg.board, card];
    const evBlue = subtreeEv(sol, rr, reach, board5);
    const rng = [0, 1].map((p) => {
      const w = new Float64Array(1326);
      sol.hands[p].forEach((h, i) => { w[comboIndex(h.cards[0], h.cards[1])] = reach[p][i]; });
      return w;
    }) as [Float64Array, Float64Array];
    const s2 = engine.create({ ...cfg, board: board5, ranges: rng });
    runSolve(s2, { maxIterations: 2000, targetExploitability: 0.05, step: 25 });
    const sub = s2.result();
    s2.dispose();
    console.log(`  subgame OOP EV: from turn solve ${evBlue.toFixed(3)} vs fresh river solve ${sub.ev[0].toFixed(3)} (expl ${sub.exploitability.toFixed(3)}%, pot 12)`);
  }
  // after turn bet-call, river: show labels (cumulative 'to')
  const k = chanceAfterCall.cards.indexOf(parseCards('3h')[0]);
  const rr = chanceAfterCall.children[k];
  sol = withStreet(sol, s.street(rr));
  const rn = sol.nodes[rr];
  if (rn.type !== 'decision') throw 0;
  console.log(`\n river 3h after turn check / IP bet 50% / call: x=${rn.x} pot now ${cfg.pot + rn.x[0] + rn.x[1]}`);
  for (const a of rn.actions) {
    const street = a.to - rn.x[0];
    console.log(`   OOP ${a.kind} to(total since turn)=${a.to.toFixed(2)} chips this street=${street.toFixed(2)}  -> lab label would say "${a.kind === 'bet' ? `Bet ${Math.round((street / (cfg.pot + rn.x[0] + rn.x[1])) * 100)}% · ${a.to} bb` : a.kind === 'allin' ? `All-in ${a.to} bb` : a.kind}"`);
  }
  const betR = rn.actions.find((a) => a.kind === 'bet');
  if (betR) {
    const ipn = sol.nodes[betR.child];
    if (ipn.type === 'decision') for (const a of ipn.actions) console.log(`   IP facing: ${a.kind} to=${a.to.toFixed(2)} (this street ${(a.to - ipn.x[1]).toFixed(2)})`);
  }
  s.dispose();
}
main();
