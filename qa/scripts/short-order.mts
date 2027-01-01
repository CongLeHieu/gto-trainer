// Order of the hands for a short all-in: equity against two hands of the best third (shortRanges.ts ALLIN_ORDER): npx vite-node qa/scripts/short-order.mts [deals per class]
import { rng } from '../../src/lib/cards';
import { evaluate } from '../../src/lib/evaluator';
import { HAND_CLASSES } from '../../src/lib/hands';
import { PRE_RANK } from '../../src/lib/preRank';
const D = +(process.argv[2] ?? 30000), rand = rng(5);
let order = PRE_RANK as readonly number[];
for (let round = 0; round < 2; round++) { // the second round takes the best third by the first one's own order
  const pool = HAND_CLASSES.flatMap((c, h) => (order[h] < 0.33 ? c.combos : []));
  const eq = HAND_CLASSES.map((c) => {
    let got = 0, n = 0;
    while (n < D) {
      const me = c.combos[n % c.combos.length], a = pool[Math.floor(rand() * pool.length)], b = pool[Math.floor(rand() * pool.length)], used = new Set([...me, ...a, ...b]);
      if (used.size < 6) continue;
      const board: number[] = [];
      while (board.length < 5) { const x = Math.floor(rand() * 52); if (!used.has(x)) { used.add(x); board.push(x); } }
      const s = [me, a, b].map((x) => evaluate([...x, ...board])), top = Math.max(...s);
      if (s[0] === top) got += 1 / s.filter((x) => x === top).length;
      n++;
    }
    return got / D;
  });
  const by = eq.map((_, h) => h).sort((x, y) => eq[y] - eq[x]), out = new Array<number>(169);
  let before = 0;
  for (const h of by) { out[h] = before / 1326; before += HAND_CLASSES[h].combos.length; }
  order = out;
  if (round) console.log(by.map((h) => HAND_CLASSES[h].label).join(' '));
}
