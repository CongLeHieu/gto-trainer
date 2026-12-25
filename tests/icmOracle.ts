// Test oracle for icmField.ts: Malmuth–Harville by dynamic programming over "which table players are placed" × "how many
// of each field group are placed" (the app's engine until B-18; independent of the integral). Cost 2^table × the group
// counts below the paid places: small and medium fields only. Stacks > 0.
import type { FieldGroup } from '../src/lib/icm';

export function dpEquity(stacks: number[], payouts: number[], groups: FieldGroup[] = []): { table: number[]; each: number[] } {
  const t = stacks.length;
  const size = 1 << t;
  const k = Math.min(payouts.length, t + groups.reduce((a, g) => a + g.count, 0));
  const table = new Array<number>(t).fill(0);
  const total = groups.map(() => 0);
  const chips = new Float64Array(size);
  const placed = new Uint8Array(size);
  for (let mask = 1; mask < size; mask++) {
    const low = 31 - Math.clz32(mask & -mask);
    chips[mask] = chips[mask & (mask - 1)] + stacks[low];
    placed[mask] = placed[mask & (mask - 1)] + 1;
  }
  let level = new Map<string, { counts: number[]; p: Float64Array }>();
  const start = new Float64Array(size);
  start[0] = 1;
  level.set('', { counts: groups.map(() => 0), p: start });
  for (let fieldPlaced = 0; level.size; fieldPlaced++) {
    const next: typeof level = new Map();
    for (const { counts, p } of level.values()) {
      const rem = groups.map((g, i) => (g.count - counts[i]) * g.stack);
      const field = rem.reduce((a, b) => a + b, 0);
      const succ = groups.map((_, i) => {
        if (rem[i] <= 0 || fieldPlaced + 1 >= k) return null;
        const c = counts.slice();
        c[i]++;
        const key = c.join();
        let n = next.get(key);
        if (!n) next.set(key, (n = { counts: c, p: new Float64Array(size) }));
        return n.p;
      });
      for (let mask = 0; mask < size; mask++) {
        const place = placed[mask] + fieldPlaced;
        if (!p[mask] || place >= k) continue;
        const inPlay = chips[size - 1] - chips[mask] + field;
        for (let i = 0; i < t; i++) {
          if (mask & (1 << i)) continue;
          const q = (p[mask] * stacks[i]) / inPlay;
          table[i] += q * payouts[place];
          p[mask | (1 << i)] += q;
        }
        for (let g = 0; g < groups.length; g++) {
          if (rem[g] <= 0) continue;
          const q = (p[mask] * rem[g]) / inPlay;
          total[g] += q * payouts[place];
          const s = succ[g];
          if (s) s[mask] += q;
        }
      }
    }
    level = next;
  }
  return { table, each: groups.map((g, i) => (g.count ? total[i] / g.count : 0)) };
}
