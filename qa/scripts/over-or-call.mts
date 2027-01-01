// B-137: a villain who goes in behind a short shove with chips and players behind him: what all-in over the top is worth against a flat call, by hand. npx vite-node qa/scripts/over-or-call.mts
import { HAND_CLASSES } from '../../src/lib/hands';
import { rng } from '../../src/lib/cards';
import { gameUtility, solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { realStrategy, rangeWidth } from '../../src/lib/shortRanges';
import { resolveHand } from '../../src/lib/tourneyRun';
import { shippedTieMatrix } from '../../tests/helpers';
const m = shippedTieMatrix(), ante = { type: 'bb', amount: 1 }, DEALS = +(process.argv[2] ?? 400);
const far = { mode: 'icm', payouts: Array.from({ length: 30 }, (_, i) => (30 - i) / 465), field: [{ count: 30, stack: 9 }] };
const spots: [string, object, number, number][] = [
  ['3bb UTG shove, HJ 10 behind 10s', { stacks: [3, 10, 10, 10, 10, 10, 10, 10], mode: 'chipEV' }, 0, 3],
  ['3bb CO shove, SB 10, BB 10', { stacks: [10, 10, 10, 10, 3, 10, 10, 10], mode: 'chipEV' }, 4, 6],
  ['5bb CO shove, BTN 12', { stacks: [12, 12, 12, 12, 5, 12, 12, 12], mode: 'chipEV' }, 4, 5],
  ['8bb CO shove, BTN 12', { stacks: [12, 12, 12, 12, 8, 12, 12, 12], mode: 'chipEV' }, 4, 5],
  ['2bb BTN shove, SB 8, BB 12', { stacks: [8, 8, 8, 8, 8, 2, 8, 12], mode: 'chipEV' }, 5, 6],
  ['ICM 3bb CO shove, BTN 10', { stacks: [10, 10, 10, 10, 3, 10, 10, 10], ...far }, 4, 5],
];
for (const [name, more, k, j] of spots) {
  const g = { ante, ...more } as never as { stacks: number[] }, n = g.stacks.length, s = realStrategy(g as never, solveMultiPushFold(m, g as never, { evs: false })), { util, chipValue } = gameUtility(g as never), rand = rng(5), rows: [string, number, number][] = [];
  HAND_CLASSES.forEach((h, c) => {
    if (s.call[k][j][c] < 0.5) return;
    let d = 0;
    for (let i = 0; i < DEALS; i++) {
      const used = new Set<number>(h.combos[0]), card = () => { for (;;) { const x = Math.floor(rand() * 52); if (!used.has(x)) { used.add(x); return x; } } }, cards: number[][] = [], cls: number[] = [], u: number[] = [];
      for (let p = 0; p < n; p++) {
        for (;;) {
          const two = p === j ? [...h.combos[0]] : [card(), card()], q = p === j ? c : HAND_CLASSES.findIndex((x) => x.combos.some(([a, b]) => (a === two[0] && b === two[1]) || (a === two[1] && b === two[0]))), v = p < k ? 2 : rand();
          if (p === k && v >= s.push[k][q]) { used.delete(two[0]); used.delete(two[1]); continue; }
          cards[p] = two; cls[p] = q; u[p] = p > k && p < j ? 2 : v; break;
        }
      }
      const plan = { no: 1, seat: g.stacks.map((_, p) => p), heroPos: j, labels: g.stacks.map(String), stacks: g.stacks, game: g, cards, cls, u, board: [card(), card(), card(), card(), card()], left: n, settings: {} } as never;
      d += util((resolveHand(plan, s as never, 'over') as never as { final: number[] }).final)[j] - util((resolveHand(plan, s as never, 'play') as never as { final: number[] }).final)[j];
    }
    rows.push([h.label, d / DEALS / chipValue, h.combos.length]);
  });
  rows.sort((a, b) => b[1] - a[1]);
  const all = rows.reduce((a, r) => a + r[2], 0), good = rows.filter((r) => r[1] > 0).reduce((a, r) => a + r[2], 0);
  console.log(`${name}: calls ${rangeWidth(s.call[k][j]).toFixed(0)} %, over better for ${Math.round(100 * good / all)} % of them, mean ${(rows.reduce((a, r) => a + r[1] * r[2], 0) / all).toFixed(2)}bb\n  best ${rows.slice(0, 10).map((r) => `${r[0]} ${r[1].toFixed(2)}`).join(', ')}\n  worst ${rows.slice(-12).map((r) => `${r[0]} ${r[1].toFixed(2)}`).join(', ')}`);
}
