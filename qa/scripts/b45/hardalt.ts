// poker-critic B-45: share of hard-mode deals the solver plays purely (>= 99%) with the shipped rule (mixed or gap < 0.5bb)
// vs alternatives (gap < 0.15bb; gap < 0.15bb or < 5% of the stake), over every usable node of 8-max 15-60bb.
import { readFileSync } from 'node:fs';
import { loadEquityMatrix } from '../../../src/lib/pushfold';
import { withTies } from '../../../src/lib/pushfoldMulti';
import matrixData from '../../../src/lib/equity-matrix.json';
import tieData from '../../../src/lib/equity-ties.json';
import { preflopService } from '../../../src/lib/preflopService';
import { PREFLOP_GRID_ID } from '../../../src/lib/preflopGridId';
import { HAND_CLASSES } from '../../../src/lib/hands';
import { nodesOfKind, PFD_KINDS, reached, usableReport } from '../../../src/lib/drillPreflop';
const m = withTies(loadEquityMatrix(matrixData as any), tieData as any);
const DIR = new URL(`../../../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
const svc = preflopService({ m: m as any, fetchFile: async (n: string) => JSON.parse(readFileSync(new URL(`${n}.json`, DIR), 'utf8')), warn: () => undefined });
const C = HAND_CLASSES.map((h) => h.combos.length);
(async () => {
  const n = 8;
  for (const [kind] of PFD_KINDS) {
    const acc: Record<string, [number, number, number]> = {}; // rule -> [hard weight, pure weight, share of reach]
    for (const S of [15, 20, 25, 30, 40, 50, 60]) for (const node of nodesOfKind(n, kind)) {
      const res: any = await svc.get({ n, stackBb: S, ante: { type: 'bb', amount: 1 }, openBb: 2 }, node.opener);
      const u = usableReport(res, node, res.equities); if (!u) continue;
      const r = u.r;
      const rules: Record<string, (h: number) => boolean> = {};
      const gap = (h: number) => { const e = r.evVsFold.map((x) => x[h]).sort((a, b) => b - a); return [e[0] - e[1], e[0] - e[e.length - 1]]; };
      const mixed = (h: number) => r.freq.every((f) => f[h] < 0.9);
      rules['shipped 0.5bb'] = (h) => mixed(h) || gap(h)[0] < 0.5;
      rules['0.15bb'] = (h) => mixed(h) || gap(h)[0] < 0.15;
      rules['0.15bb|5%stake'] = (h) => mixed(h) || gap(h)[0] < 0.15 || gap(h)[0] < 0.05 * gap(h)[1];
      for (const [name, f] of Object.entries(rules)) {
        const a = (acc[name] ??= [0, 0, 0]);
        let tot = 0, hw = 0, pw = 0;
        for (let h = 0; h < 169; h++) {
          if (!reached(r, h)) continue;
          const w = C[h] * (r.reach ? r.reach[h] : 1); tot += w;
          if (!f(h)) continue;
          hw += w; if (r.freq.some((x) => x[h] >= 0.99)) pw += w;
        }
        a[0] += hw; a[1] += pw; a[2] += hw / tot;
      }
    }
    console.log(kind.padEnd(10), Object.entries(acc).map(([k, [h, p]]) => `${k}: pure ${(100 * p / h).toFixed(0)}% of hard`).join(' | '));
  }
})();
