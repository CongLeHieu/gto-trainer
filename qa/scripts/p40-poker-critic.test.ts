// P4-0 poker-critic probes for the river solver (read-only against src/lib).
import { readFileSync } from 'node:fs';
import { it } from 'vitest';
import { parseCards } from '../../src/lib/cards';
import { HAND_BY_LABEL, parseRange } from '../../src/lib/hands';
import { actionFrequencies, classesToCombos, classMix, PostflopEngine, reachAlong, PostflopConfig, solvePostflop } from '../../src/lib/postflop/postflop';

const engine = new PostflopEngine(new WebAssembly.Module(readFileSync(new URL('../../src/lib/postflop/solver.wasm', import.meta.url))));
const cls = (l: string[]) => { const r = new Array(169).fill(0); for (const x of l) r[HAND_BY_LABEL.get(x)!.index] = 1; return r; };
const log = (...a: unknown[]) => console.log('[probe]', ...a);
const acts = (sol: ReturnType<typeof solvePostflop>, n: number) => { const nd = sol.nodes[n]; return nd.type === 'decision' ? nd.actions.map((a) => `${a.kind}:${+a.to.toFixed(3)}`) : nd.type; };

it('default lab spot', () => {
  const cfg: PostflopConfig = {
    pot: 12, stack: 18, board: parseCards('Ks 8h 5d 2c 7s'),
    betSizes: [[0.33, 0.75], [0.33, 0.75, 1.5]], raiseSizes: [[1], [1]], allinThreshold: 0.1, maxRaises: 2,
    ranges: [classesToCombos(parseRange('K9s-K5s, KTo-K9o, 88-77, 55, A8s, A5s, Q8s, J8s, T8s, 98s, 87s, 76s, 65s, 64s, 43s, QJs, JTs, T9s, 99, 66')),
      classesToCombos(parseRange('AA, KK, AKs, AKo, KQs, KQo, KJs, KJo, KTs, K8s, 88, 77, 55, A8s, A5s, 98s, 64s, 43s, QJs, JTs, T9s, Q9s, J9s, 96s, 86s'))],
  };
  const t0 = Date.now();
  const sol = solvePostflop(engine, cfg, { maxIterations: 2000, targetExploitability: 0.1, step: 25 });
  log('default: iters', sol.iterations, 'expl', sol.exploitability.toFixed(3), 'ev', sol.ev.map((x) => x.toFixed(3)), 'ms', Date.now() - t0, 'nodes', sol.nodes.length, 'hands', sol.hands[0].length, sol.hands[1].length);
  log('root actions', acts(sol, 0));
  const r = reachAlong(sol, [0]);
  log('root freqs', actionFrequencies(sol, 0, r[0]).map((x) => x.toFixed(3)));
  const ipNode = (sol.nodes[0] as any).actions[0].child;
  log('IP after check actions', acts(sol, ipNode));
  const r2 = reachAlong(sol, [0, ipNode]);
  log('IP after check freqs', actionFrequencies(sol, ipNode, r2[1]).map((x) => x.toFixed(3)));
  const mix = classMix(sol, ipNode, r2[1]);
  for (const l of ['AA', 'KK', 'AKo', 'KJo', 'KTs', 'K8s', '88', '64s', '96s', 'QJs', 'JTs', 'Q9s', 'A5s', 'A8s', '98s', '43s'])
    { const m = mix[HAND_BY_LABEL.get(l)!.index]; log('IP', l, m.freqs.map((f) => f.toFixed(2)).join(' '), 'ev', m.ev.toFixed(2)); }
  const mo = classMix(sol, 0, r[0]);
  for (const l of ['88', '64s', '87s', 'K9s', 'KTo', 'K5s', '99', 'A8s', '43s', 'QJs', 'T9s'])
    { const m = mo[HAND_BY_LABEL.get(l)!.index]; log('OOP', l, m.freqs.map((f) => f.toFixed(2)).join(' '), 'ev', m.ev.toFixed(2)); }
  // equity check: OOP vs IP range overall
  const eqO = sol.hands[0].reduce((s, h) => s + h.weight * h.equity, 0) / sol.hands[0].reduce((s, h) => s + h.weight, 0);
  log('OOP mean equity (unweighted by compat)', eqO.toFixed(3));
});

it('half-pot polarised game: bluff 1/3 of value, call 2/3', () => {
  const cfg: PostflopConfig = { pot: 10, stack: 5, board: parseCards('2c 7d 9h Ks 3c'), betSizes: [[0.5], [0.5]], raiseSizes: [[], []], allinThreshold: 0, maxRaises: 0, addAllin: true,
    ranges: [classesToCombos(cls(['QQ'])), classesToCombos(cls(['KK', 'JTo', 'JTs']))] };
  const sol = solvePostflop(engine, cfg, { maxIterations: 5000, targetExploitability: 0.01 });
  const ip = (sol.nodes[0] as any).actions[0].child; const n = sol.nodes[ip] as any; const nh = sol.hands[1].length;
  let kk = 0, jt = 0; sol.hands[1].forEach((h, i) => { const b = n.strategy[nh + i]; if (h.cards[0] >> 2 === 11) kk += b; else jt += b; });
  const face = n.actions[1].child; const r = reachAlong(sol, [0, ip, face]);
  log('half-pot: iters', sol.iterations, 'expl', sol.exploitability.toFixed(4), 'KK bet', kk.toFixed(3), 'JT bet', jt.toFixed(3), '(theory 3, 1.0)', 'OOP call', actionFrequencies(sol, face, r[0]).map((x) => x.toFixed(3)), '(theory fold .333 call .667)');
  log('ev', sol.ev, 'theory IP = 10*(3+16..)?');
});

it('board plays: every hand ties', () => {
  const cfg: PostflopConfig = { pot: 10, stack: 50, board: parseCards('Ah Kh Qh Jh Th'), betSizes: [[0.5], [0.5]], raiseSizes: [[1], [1]], allinThreshold: 0.1, maxRaises: 2,
    ranges: [classesToCombos(cls(['22', '33', 'AKo'])), classesToCombos(cls(['44', '72o']))] };
  const sol = solvePostflop(engine, cfg, { maxIterations: 200, targetExploitability: 0.001 });
  log('tie board: ev', sol.ev, 'expl', sol.exploitability, 'equity sample', sol.hands[0][0].equity, 'hand ev', sol.hands[0][0].ev);
});

it('tree: all-in always added, min-raise legality, raise cap', () => {
  const base: PostflopConfig = { pot: 10, stack: 100, board: parseCards('2c 7d 9h Ks 3c'), betSizes: [[0.33], [1]], raiseSizes: [[0.1], [0.1]], allinThreshold: 0.1, maxRaises: 1,
    ranges: [classesToCombos(cls(['QQ', 'AA'])), classesToCombos(cls(['KK', 'JTo']))] };
  const sol = solvePostflop(engine, base, { maxIterations: 1 });
  log('root (OOP bet 33% only)', acts(sol, 0));
  const ip = (sol.nodes[0] as any).actions[0].child; log('IP after check (bet 100%)', acts(sol, ip));
  const face = (sol.nodes[ip] as any).actions[1].child; log('OOP facing 10 bet, raise 10% of pot-after-call', acts(sol, face));
  const rr = (sol.nodes[face] as any).actions[2].child; log('IP facing raise (cap 1)', acts(sol, rr));
});
