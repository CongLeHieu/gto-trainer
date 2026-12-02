// poker-critic B-6: average / spread of PKO bounties (starting-bounty units) by players left, progressive 50% KO,
// random eliminations (winner chosen uniformly among survivors). Compares to drill BOUNTY_RANGE.
import { rng } from '../../src/lib/cards';
import { BOUNTY_RANGE } from '../../src/lib/drill';
const field = 1000, runs = 20;
const checkpoints = [1000, 500, 151, 113, 9, 8];
const acc = new Map<number, number[]>();
for (let r = 0; r < runs; r++) {
  const rand = rng(100 + r);
  let alive = Array.from({ length: field }, () => 1);
  while (alive.length > 2) {
    if (checkpoints.includes(alive.length)) {
      const s = alive.slice().sort((a, b) => a - b);
      const q = (p: number) => s[Math.floor(p * (s.length - 1))];
      const row = acc.get(alive.length) ?? [];
      row.push(s.reduce((a, b) => a + b, 0) / s.length, q(0.1), q(0.5), q(0.9));
      acc.set(alive.length, row);
    }
    const i = Math.floor(rand() * alive.length);
    let j = Math.floor(rand() * (alive.length - 1)); if (j >= i) j++;
    alive[j] += alive[i] / 2;
    alive.splice(i, 1);
  }
}
for (const c of checkpoints) {
  const row = acc.get(c)!; const k = row.length / 4;
  const avg = (o: number) => (row.filter((_, x) => x % 4 === o).reduce((a, b) => a + b, 0) / k).toFixed(2);
  console.log(`left ${c}: mean ${avg(0)}  p10 ${avg(1)}  median ${avg(2)}  p90 ${avg(3)}`);
}
console.log('BOUNTY_RANGE', JSON.stringify(BOUNTY_RANGE));
