// poker-critic P3-1b: composition of small open-jam ranges that the Study still shows (≥ RARE_NODE): how much of the
// range is made of classes jamming ≤ 1% (convergence residue) and what the facing node then shows.
// Usage: npx vite-node qa/scripts/pc-P3b-jamrange.mts
import { readFileSync } from 'node:fs';
import { shippedTieMatrix } from '../../tests/helpers';
import { HAND_CLASSES, rangeWeight } from '../../src/lib/hands';
import { PreflopGame } from '../../src/lib/preflop';
import { PF_GRID } from '../../src/lib/preflopGrid';
import { PREFLOP_GRID_ID } from '../../src/lib/preflopGridId';
import { preflopService } from '../../src/lib/preflopService';
import { RARE_NODE } from '../../src/lib/chips';
const m = shippedTieMatrix();
const DIR = new URL(`../../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
const svc = preflopService({ m, fetchFile: async (n) => JSON.parse(readFileSync(new URL(`${n}.json`, DIR), 'utf8')) });
const show = async (g: PreflopGame, k: number) => {
  const r = await svc.get(g, k);
  const f = r.open.freq[2];
  const w = rangeWeight(f);
  const parts = HAND_CLASSES.map((h) => ({ l: h.label, f: f[h.index], c: h.combos.length * f[h.index] })).filter((x) => x.f > 0).sort((a, b) => b.c - a.c);
  const resid = parts.filter((x) => x.f <= 0.01).reduce((t, x) => t + x.c, 0) / parts.reduce((t, x) => t + x.c, 0);
  const bb = r.vsJam[g.n - 1]!;
  const callPct = rangeWeight(bb.freq[1]);
  console.log(`${g.n}max ${g.ante.type} ${g.stackBb}bb o${g.openBb} ${r.labels[k]} jam ${(w * 100).toFixed(2)}%: ${(resid * 100).toFixed(0)}% of its combos from classes jamming ≤ 1%; top: ${parts.slice(0, 10).map((x) => `${x.l} ${(x.f * 100).toFixed(1)}`).join(' ')}; BB calls ${(callPct * 100).toFixed(1)}%`);
  return { w, resid };
};
await show({ n: 8, stackBb: 40, ante: { type: 'bb', amount: 1 }, openBb: 2 }, 6);
await show({ n: 8, stackBb: 25, ante: { type: 'bb', amount: 1 }, openBb: 2 }, 5);
// census over the grid: shown jam nodes (≥ RARE_NODE) whose range is mostly residue
let shown = 0, mostlyResid = 0; const ex: string[] = [];
for (const a of PF_GRID.antes) for (const o of PF_GRID.opens) for (const S of PF_GRID.stacks) for (const n of [9, 8, 7, 6, 2]) {
  if (a.type !== 'classic' && n !== 9 && n !== 2) continue; // ring: count each sub-game once
  const g: PreflopGame = { n, stackBb: S, ante: { type: a.type, amount: a.amount }, openBb: o };
  for (let k = 0; k < n - 1; k++) {
    const r = await svc.get(g, k);
    const f = r.open.freq[r.open.actions.indexOf('allin')];
    const w = rangeWeight(f);
    if (w < RARE_NODE) continue;
    shown++;
    let res = 0, tot = 0;
    for (const h of HAND_CLASSES) { const c = h.combos.length * f[h.index]; tot += c; if (f[h.index] <= 0.01) res += c; }
    if (res / tot >= 0.5) { mostlyResid++; if (ex.length < 10) ex.push(`${a.tag} ${n}max o${o} ${S}bb ${r.labels[k]} jam ${(w * 100).toFixed(2)}% (${((res / tot) * 100).toFixed(0)}% residue)`); }
  }
}
console.log(`shown open-jam nodes: ${shown}; ≥ 50% of the range from classes jamming ≤ 1%: ${mostlyResid}`);
console.log(ex.join('\n'));
