// B-46 poker-critic: what the shipped game teaches at the limp nodes (monotonicity, near ties, drill deal), and the stale-EV check.
import { withTies } from '../../src/lib/chips';
import { loadEquityMatrix } from '../../src/lib/pushfold';
import a from '../../src/lib/equity-matrix.json';
import b from '../../src/lib/equity-ties.json';
import { solvePreflopOpener } from '../../src/lib/preflop';
import { limpNode, preflopReport } from '../../src/lib/preflopStudy';
import { dealable, hardClassesPf, usableReport } from '../../src/lib/drillPreflop';
import { HAND_CLASSES as T } from '../../src/lib/hands';
const m: any = withTies(loadEquityMatrix(a as any), b as any);
const C = T.map((h) => h.combos.length), id = (l: string) => T.findIndex((x) => x.label === l);
const show = (r: any, ls: string[]) => ls.map((l) => { const h = id(l); return `${l} ${r.actions.map((x: string, i: number) => `${x[0]}${(100 * r.freq[i][h]).toFixed(0)}/${r.evVsFold[i][h].toFixed(2)}`).join(' ')}`; }).join(' ; ');
for (const n of [8, 2]) for (const S of [15, 20, 25, 30, 40, 50, 60]) {
  const res: any = solvePreflopOpener(m, { n, stackBb: S, ante: { type: 'bb', amount: 1 }, openBb: 2, sbLimp: true } as any, n - 2);
  const o = preflopReport(res, { kind: 'rfi', hero: n - 2, opener: n - 2 });
  console.log(`== n${n} ${S}bb conv ${res.converged} SB: ${o.actions.map((x: string, i: number) => x + ' ' + (T.reduce((s, _, h) => s + C[h] * o.freq[i][h], 0) / 13.26).toFixed(1)).join(' ')}`);
  for (const kind of ['vsLimp', 'vsIso', 'vsLimpJam', 'vsLimpRaise'] as const) {
    const node = limpNode(n, kind); const u = usableReport(res, node);
    const r: any = preflopReport(res, node);
    let t = 0, hard = 0, tie = 0, d = 0; const H = new Set(hardClassesPf(r));
    for (let h = 0; h < 169; h++) { const w = C[h] * (r.reach ? r.reach[h] : 1); t += w; if (!dealable(r, h)) continue; d += w; if (H.has(h)) hard += w;
      const e = r.evVsFold.map((x: number[]) => x[h]).sort((x: number, y: number) => y - x); if (e[0] - e[1] < 0.05) tie += w; }
    console.log(`  ${kind} usable ${!!u} rare ${r.rare} narrow ${r.narrow} | dealable ${(100 * d / t).toFixed(0)}% hard ${(100 * hard / t).toFixed(0)}% gap<0.05 ${(100 * tie / t).toFixed(0)}% | ${r.actions.map((x: string, i: number) => x + ' ' + (T.reduce((s, _, h) => s + C[h] * (r.reach ? r.reach[h] : 1) * r.freq[i][h], 0) / t * 100).toFixed(1)).join(' ')}`);
    if (kind === 'vsLimp') {
      console.log('    ', show(r, ['72o', '32o', '94o', 'J5o', 'Q8o', 'K9o', 'A2o', 'A9o', 'AJo', '76s', 'JTs', '22', '55', '88', 'QQ']));
      let flip = 0; const f: string[] = [];
      const rows = T.map((x, h) => ({ l: x.label, h, g: Math.max(...r.evVsFold.map((e: number[], i: number) => (r.freq[i][h] >= .5 ? Math.max(...r.evVsFold.map((q: number[]) => q[h])) - e[h] : 0))) })).filter((x) => x.g > 0.05);
      for (const x of rows) { flip += C[x.h]; f.push(`${x.l}:${x.g.toFixed(2)}`); }
      console.log(`     majority action loses > 0.05bb: ${f.join(' ') || 'none'}`);
    }
  }
  console.log('  SB rfi', show(o, ['AA', 'QQ', '88', '55', '22', 'AJo', 'A5s', 'A2o', 'K9o', 'Q8o', 'J5o', '76s', '54s', 'T8s', '94o', '32o']));
}
