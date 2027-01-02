// Random short tables: figures shown at a turn behind an over and at the second turn; ties and ICM of a shared bust.
import { bubble, CLS, far, game, gameUtility, goesOver, HAND_CLASSES, rng, strat } from './r14-lib.mts';
import { overcallEv } from '../../src/lib/overcall';
import { bustPlaces, callPrice, finishHand, resolveHand } from '../../src/lib/tourneyRun';
import { posts } from '../../src/lib/chips';
const rand = rng(3), T = Date.now(), out: any[] = []; let second = 0, cf = 0, behind = 0, nul = 0, third = 0;
for (let t = 0; Date.now() - T < 50000; t++) {
  const n = 5 + Math.floor(rand() * 4), stacks = Array.from({ length: n }, () => Math.round(10 * (rand() < .35 ? 2 + 3 * rand() : 7 + 5 * rand())) / 10), icm = t % 3 === 1 ? far : t % 3 === 2 ? bubble(1) : undefined, g = game(stacks, icm), s = strat(g);
  for (let d = 0, got = 0; d < 20000 && got < 6; d++) {
    const used = new Set<number>(), cd = () => { for (;;) { const x = Math.floor(rand() * 52); if (!used.has(x)) { used.add(x); return x; } } }, cards = stacks.map(() => [cd(), cd()]), cls = cards.map((c) => CLS[c[0] * 52 + c[1]]), hero = 1 + Math.floor(rand() * (n - 1));
    const plan = { no: d, seat: stacks.map((_, p) => p), heroPos: hero, labels: stacks.map(String), stacks, game: g, cards, cls, u: stacks.map(() => rand()), board: [cd(), cd(), cd(), cd(), cd()], left: n + (icm === far ? 30 : icm ? 1 : 0), settings: {} } as any;
    let turn = resolveHand(plan, s) as any; if (!turn.stop || turn.stop.action !== 'call') continue;
    if (!turn.acts.includes('over')) { if (HAND_CLASSES[cls[hero]].label[0] < 'A' && rand() < .5) {} if (s.call[turn.stop.opener][hero][cls[hero]] < .3) continue; turn = resolveHand(plan, s, ['play']); if (!turn.stop) continue; second++; if (turn.acts.includes('callFold')) cf++; } else behind++;
    got++; const ev = overcallEv(plan, s, turn, 3000); if (!ev) { nul++; continue; }
    out.push({ h: HAND_CLASSES[cls[hero]].label, mode: icm ? (icm === far ? 'far' : 'bub') : 'chip', stacks: stacks.join('/'), hero, acts: turn.acts.join(), two: !!turn.before, cf: turn.acts.includes('callFold'), diff: ev.diff, se: ev.se, eq: ev.equity, need: ev.need, price: callPrice(turn) });
  }
}
const f = (r: any) => `${r.mode} ${r.h} seat ${r.hero} [${r.stacks}] ${r.acts}: diff ${r.diff.toFixed(2)}±${r.se.toFixed(2)} eq ${(100 * r.eq).toFixed(1)} need ${(100 * r.need).toFixed(1)} price ${(100 * r.price).toFixed(1)}`;
console.log({ turns: out.length, behind, second, calledThenFolded: cf, nul, hidden: out.filter((r) => r.need === undefined).length });
console.log('sign disagrees', out.filter((r) => r.need !== undefined && Math.sign(r.diff) !== Math.sign(r.eq - r.need)).length, 'rounded against the sign, |diff|>0.3', out.filter((r) => r.need !== undefined && Math.abs(r.diff) > .3 && Math.sign(Math.round(100 * r.eq) - Math.round(100 * r.need)) !== Math.sign(r.diff)).length);
for (const mode of ['chip', 'far', 'bub']) { const x = out.filter((r) => r.mode === mode && r.need !== undefined && !r.cf), g = x.map((r) => 100 * (r.need - r.price)).sort((a, b) => a - b); console.log(mode, x.length, 'need minus price, min/median/max', g[0]?.toFixed(1), g[g.length >> 1]?.toFixed(1), g[g.length - 1]?.toFixed(1)); [...x].sort((a, b) => (a.need - a.price) - (b.need - b.price)).filter((_, i, a) => i < 2 || i >= a.length - 2).forEach((r) => console.log('  ', f(r))); }
console.log('called-then-folded:'); out.filter((r) => r.cf && r.need).slice(0, 4).forEach((r) => console.log('  ', f(r)));
console.log('hidden:'); out.filter((r) => r.need === undefined).slice(0, 4).forEach((r) => console.log('  ', f(r)));
console.log('12+ bb overs by non-cover etc; biggest |diff|', Math.max(...out.map((r) => Math.abs(r.diff))).toFixed(1));
// equal stacks at the start of the hand, one of them in the BB (1bb ante): who finishes higher?
const st = [12, 10, 10], g3 = { stacks: st, ante: { type: 'bb', amount: 1 } } as any, L = posts(g3).live; console.log('start', st, 'live', L, bustPlaces(L, [32, 0, 0], 8), 'by chips at the start of the hand', bustPlaces(st, [32, 0, 0], 8));
