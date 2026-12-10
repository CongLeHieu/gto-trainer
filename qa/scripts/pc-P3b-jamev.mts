// poker-critic P3-1b: |ΔEV| grid vs fresh solve (build target + cap, i.e. the AC 7 comparison) at the SHOWN facing nodes
// (opener freq ≥ RARE_NODE), for actions with fresh freq ≥ 5%, against the opener's range size. Exhaustive over a
// family list. Usage: npx vite-node qa/scripts/pc-P3b-jamev.mts
import { readFileSync } from 'node:fs';
import { shippedTieMatrix } from '../../tests/helpers';
import { HAND_CLASSES, rangeWeight } from '../../src/lib/hands';
import { PreflopGame, solvePreflopOpener } from '../../src/lib/preflop';
import { PREFLOP_GRID_ID } from '../../src/lib/preflopGridId';
import { preflopService } from '../../src/lib/preflopService';
import { RARE_NODE } from '../../src/lib/chips';

const m = shippedTieMatrix();
const DIR = new URL(`../../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
const svc = preflopService({ m, fetchFile: async (n) => JSON.parse(readFileSync(new URL(`${n}.json`, DIR), 'utf8')) });
const BB = { type: 'bb' as const, amount: 1 }, NONE = { type: 'none' as const, amount: 0 }, CL = { type: 'classic' as const, amount: 0.125 };
const fams: PreflopGame[] = [
  { n: 7, stackBb: 20, ante: BB, openBb: 2.5 }, { n: 2, stackBb: 20, ante: NONE, openBb: 2 }, { n: 8, stackBb: 25, ante: BB, openBb: 2 },
  { n: 8, stackBb: 40, ante: BB, openBb: 2 }, { n: 9, stackBb: 30, ante: CL, openBb: 2.2 }, { n: 6, stackBb: 15, ante: NONE, openBb: 2.5 },
  { n: 2, stackBb: 30, ante: BB, openBb: 2.5 },
];
const buckets: Record<string, { n: number; over: number; max: number; ex: string }> = {};
for (const g of fams) for (let k = 0; k < g.n - 1; k++) {
  const gr = await svc.get(g, k);
  const fr = solvePreflopOpener(m, g, k, { target: 0.001, maxIterations: 4000 });
  for (const kind of ['vsJam', 'vsRaise'] as const) {
    const a = fr.open.actions.indexOf(kind === 'vsJam' ? 'allin' : 'raise');
    const of = rangeWeight(fr.open.freq[a]), og = rangeWeight(gr.open.freq[a]);
    if (of < RARE_NODE || og < RARE_NODE) continue;
    const b = of < 0.01 ? '<1%' : of < 0.03 ? '1–3%' : of < 0.1 ? '3–10%' : '≥10%';
    const B = (buckets[`${kind} ${b}`] ??= { n: 0, over: 0, max: 0, ex: '' });
    for (let j = k + 1; j < g.n; j++) {
      const s = gr[kind][j], f = fr[kind][j]; if (!s || !f) continue;
      B.n++;
      let mx = 0, ex = '';
      for (let i = 0; i < f.actions.length; i++) for (let h = 0; h < 169; h++) if (f.freq[i][h] >= 0.05) {
        const d = Math.abs((s.ev[i][h] - s.ev[0][h]) - (f.ev[i][h] - f.ev[0][h])); // EV vs fold, as shown
        if (d > mx) { mx = d; ex = `${g.n}max ${g.ante.type} ${g.stackBb}bb o${g.openBb} k${k} j${j} ${HAND_CLASSES[h].label} ${f.actions[i]} grid ${(s.ev[i][h] - s.ev[0][h]).toFixed(3)} fresh ${(f.ev[i][h] - f.ev[0][h]).toFixed(3)} (opener ${(of * 100).toFixed(2)}%)`; }
      }
      if (mx > 0.05) B.over++;
      if (mx > B.max) { B.max = mx; B.ex = ex; }
    }
  }
}
for (const [k, v] of Object.entries(buckets).sort()) console.log(`${k.padEnd(14)} nodes ${v.n}, |ΔEV vs fold| > 0.05bb: ${v.over}, max ${v.max.toFixed(3)} — ${v.ex}`);
