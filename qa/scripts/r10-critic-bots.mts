// How far each flawed bot is from the solver in the spots a player would notice it, on the shipped flops. npx vite-node qa/scripts/r10-critic-bots.mts
import { readFileSync, readdirSync } from 'node:fs';
import { decodeFlop, SUIT_MAPS } from '../../src/lib/play/flopSet';
import { realHands } from '../../src/lib/play/flopLookup';
import { BOTS, postOf } from '../../src/lib/play/bots';
import { priceAt, skewLead, skewStrategy } from '../../src/lib/postflop/skew';
import { reachAlong } from '../../src/lib/postflop/postflop';
const dir = 'public/flops/' + readdirSync('public/flops')[0];
for (const [key, pot] of [['btn40-srp', 'srp'], ['btn20-srp', 'srp'], ['btn40-3bp', 'threeBetPot']] as const) for (const b of BOTS) {
  const out: Record<string, number[]> = {}; 
  for (let i = 0; i < 30; i++) { const f = decodeFlop(JSON.parse(readFileSync(`${dir}/${key}-${String(i).padStart(2, '0')}.json`, 'utf8')), SUIT_MAPS[0]), sol = realHands(f.sol);
    const at = (path: number[], name: string) => { const n = sol.nodes[path[path.length - 1]]; if (n.type !== 'decision') return; const p = n.player, eq = sol.hands[p].map((h) => h.equity), kinds = n.actions.map((a) => a.kind), nh = eq.length;
      const st = skewStrategy((path.length === 1 && pot === 'srp' ? skewLead(postOf(b, pot).flop) : postOf(b, pot).flop), kinds, eq, n.strategy as Float64Array, priceAt(f.pot, n.x as any, p)), w = reachAlong(sol, path)[p], W = w.reduce((a, x) => a + x, 0);
      kinds.forEach((k, a) => { const v = w.reduce((t, y, h) => t + y * st[a * nh + h], 0) / W; const o = (out[`${name} ${k}`] ??= []); o[i] = (o[i] ?? 0) + v; });
      n.actions.forEach((a) => { if (path.length === 1 && a.kind === 'check') at([...path, a.child], 'IP after check'); else if (path.length === 2 && a.kind === 'bet' && Math.abs(a.to / f.pot - 0.33) < 0.05) at([...path, a.child], 'OOP vs 33%'); else if (path.length === 2 && a.kind === 'bet') at([...path, a.child], 'OOP vs 75%'); }); };
    at([0], 'OOP first'); }
  console.log(key, b.id.padEnd(10), Object.entries(out).map(([k, v]) => `${k} ${(100 * v.reduce((a, x) => a + (x ?? 0), 0) / 30).toFixed(0)}`).join(' | '));
}
