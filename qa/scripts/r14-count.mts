// How often the second turn comes with an earlier caller who has folded to the over (his chips are missing in overcallEv).
import { CLS, game, HAND_CLASSES, rng, strat } from './r14-lib.mts';
import { resolveHand } from '../../src/lib/tourneyRun';
import { overcallEv } from '../../src/lib/overcall';
const rand = rng(11), T = Date.now(); let hands = 0, second = 0, cf = 0, flip = 0; const err: number[] = [];
while (Date.now() - T < 45000) {
  const n = 8, stacks = Array.from({ length: n }, () => (rand() < .35 ? 2 + 3 * rand() : 8 + 4 * rand())), g = game(stacks), s = strat(g);
  for (let d = 0; d < 60000; d++) {
    const used = new Uint8Array(52), cd = () => { for (;;) { const x = Math.floor(rand() * 52); if (!used[x]) { used[x] = 1; return x; } } }, cards = stacks.map(() => [cd(), cd()]), cls = cards.map((c) => CLS[c[0] * 52 + c[1]]), hero = Math.floor(rand() * n);
    const plan = { no: d, seat: stacks.map((_, p) => p), heroPos: hero, labels: stacks.map(String), stacks, game: g, cards, cls, u: stacks.map(() => rand()), board: [0, 1, 2, 3, 4], left: n, settings: {} } as any;
    hands++; const a = resolveHand(plan, s) as any; if (!a.stop || a.stop.action !== 'call' || a.acts.includes('over') || !(s.call[a.stop.opener][hero][cls[hero]] > .5)) continue;
    const t = resolveHand(plan, s, ['play']) as any; if (!t.stop) continue; second++; if (!t.acts.includes('callFold')) continue; cf++;
  }
}
console.log({ hands, second, calledThenFolded: cf });
