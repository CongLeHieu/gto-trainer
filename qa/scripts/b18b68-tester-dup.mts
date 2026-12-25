// T-1: outcomes of the next hands that share an ICM cache key (toFixed(9)) but differ in the last bits: the inline solve reuses
// the first one's equity across games, futureValue (pool) starts each game with an empty cache. Run: npx vite-node <this file>
import * as pf from '../../src/lib/pushfoldMulti';
for (const stacks of [[0.1, 8, 14, 0.4, 9], [4, 9, 14, 7]]) {
  const top: any = { stacks, ante: { type: 'bb', amount: 1 }, mode: 'icm', payouts: [0.4, 0.25, 0.15, 0.1, 0.06, 0.04], field: [], fgs: 1 };
  const by = new Map<string, Set<string>>();
  for (const g of [top, ...pf.futureGames(top)]) {
    const n = g.stacks.length, pg = pf.posts(g);
    const add = (f: number[]) => { const s = f.map((x) => (x > 1e-9 ? x : 0)).sort((a, b) => a - b); const k = s.map((x) => x.toFixed(9)).join(); if (!by.has(k)) by.set(k, new Set()); by.get(k)!.add(s.join()); };
    for (let k = 0; k < n; k++) add(pf.stealStacks(g, k, pg));
    for (let k = 0; k < n - 1; k++) for (let j = k + 1; j < n; j++) { add(pf.showdownStacks(g, k, j, k, pg)); add(pf.showdownStacks(g, k, j, j, pg)); add(pf.tieStacks(g, k, j, pg)); }
  }
  const dup = [...by.values()].filter((s) => s.size > 1);
  console.log(stacks.join('/'), 'keys', by.size, 'shared by different stacks', dup.length, dup[0] ? [...dup[0]].join('  |  ') : '');
}
