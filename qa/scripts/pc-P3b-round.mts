// poker-critic P3-1b: rounding artefacts at the Study nodes, grid vs live on the same keys.
//  - ★ on an action shown at 0% frequency (UI rounding: grid 0.5% steps; live 3 decimals), split by whether the 2-dp EV
//    shown makes the ★ visibly better than the most played action;
//  - ★ disagreement grid vs live where the EV gap (live) > 0.01bb;
//  - classes whose pure/mixed status (PF_PURE 0.9) differs grid vs live;
//  - aria/title text "Math.round(f*100)%" rows not summing to 100.
// Usage: npx vite-node qa/scripts/pc-P3b-round.mts [samples]
import { readFileSync } from 'node:fs';
import { shippedTieMatrix } from '../../tests/helpers';
import { HAND_CLASSES } from '../../src/lib/hands';
import { PreflopGame, solvePreflopOpener } from '../../src/lib/preflop';
import { PF_GRID } from '../../src/lib/preflopGrid';
import { PREFLOP_GRID_ID } from '../../src/lib/preflopGridId';
import { preflopService } from '../../src/lib/preflopService';
import { PF_PURE, PreflopNode, preflopReport, PreflopReport } from '../../src/lib/preflopStudy';
import { RARE_NODE } from '../../src/lib/chips';

const m = shippedTieMatrix();
const DIR = new URL(`../../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
const svc = preflopService({ m, fetchFile: async (n) => JSON.parse(readFileSync(new URL(`${n}.json`, DIR), 'utf8')) });
const SAMPLES = Number(process.argv[2] ?? 24);
let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
const shown = (x: number) => +x.toFixed(2) || 0;
const zeroStar = (r: PreflopReport) => {
  let any = 0, visible = 0; const ex: string[] = [];
  for (let h = 0; h < 169; h++) {
    const b = r.best[h];
    if (r.freq[b][h] > 0) continue;
    any++;
    let top = 0; for (let a = 1; a < r.actions.length; a++) if (r.freq[a][h] > r.freq[top][h]) top = a;
    if (shown(r.evVsFold[b][h]) > shown(r.evVsFold[top][h])) { visible++; if (ex.length < 2) ex.push(`${HAND_CLASSES[h].label} ★${r.actions[b]} 0% ${shown(r.evVsFold[b][h])} vs ${r.actions[top]} ${(r.freq[top][h] * 100).toFixed(1)}% ${shown(r.evVsFold[top][h])}`); }
  }
  return { any, visible, ex };
};
const aria = (r: PreflopReport) => { let bad = 0; for (let h = 0; h < 169; h++) { const s = r.actions.reduce((t, _, a) => t + (r.freq[a][h] > 0 ? Math.round(r.freq[a][h] * 100) : 0), 0); if (s !== 100) bad++; } return bad; };
const tot = { nodes: 0, gZ: 0, gZv: 0, lZ: 0, lZv: 0, starDis: 0, starDisBig: 0, mixDiff: 0, ariaG: 0, ariaL: 0 };
const exs: string[] = [];
for (let i = 0; i < SAMPLES; i++) {
  const n = pick(PF_GRID.tables), a = pick(PF_GRID.antes), o = pick(PF_GRID.opens), S = pick(PF_GRID.stacks);
  const g: PreflopGame = { n, stackBb: S, ante: { type: a.type, amount: a.amount }, openBb: o };
  const k = Math.floor(rnd() * (n - 1));
  const gr = await svc.get(g, k);
  const lr = process.env.BUILD ? solvePreflopOpener(m, g, k, { target: 0.001, maxIterations: 4000 }) : solvePreflopOpener(m, g, k); // app on-demand target (BUILD=1: build target)
  const nodes: PreflopNode[] = [{ kind: 'rfi', hero: k, opener: k }];
  for (let j = k + 1; j < n; j++) { nodes.push({ kind: 'vsRaise', hero: j, opener: k }); nodes.push({ kind: 'vsJam', hero: j, opener: k }); }
  for (const node of nodes) {
    const G = preflopReport(gr, node), L = preflopReport(lr, node);
    if (G.rare || L.rare) continue;
    tot.nodes++;
    const zg = zeroStar(G), zl = zeroStar(L);
    tot.gZ += zg.any; tot.gZv += zg.visible; tot.lZ += zl.any; tot.lZv += zl.visible;
    if (zg.visible && exs.length < 8) exs.push(`${a.tag} ${n}max o${o} ${S}bb ${node.kind} hero ${G.labels[node.hero]} vs ${G.labels[node.opener]}: ${zg.ex.join(' | ')}`);
    tot.ariaG += aria(G); tot.ariaL += aria(L);
    const lsol = node.kind === 'rfi' ? lr.open : (node.kind === 'vsRaise' ? lr.vsRaise : lr.vsJam)[node.hero]!;
    for (let h = 0; h < 169; h++) {
      if (G.best[h] !== L.best[h]) { tot.starDis++; const gap = lsol.ev[L.best[h]][h] - lsol.ev[G.best[h]][h]; if (gap > 0.01) { tot.starDisBig++; if (exs.length < 14) exs.push(`★ gap ${gap.toFixed(3)} ${a.tag} ${n}max o${o} ${S}bb ${node.kind} ${G.labels[node.hero]} ${HAND_CLASSES[h].label}: grid ${G.actions.map((x, i) => `${x} ${(G.freq[i][h] * 100).toFixed(1)}% ${shown(G.evVsFold[i][h])}`).join(', ')} | live ${L.actions.map((x, i) => `${x} ${(L.freq[i][h] * 100).toFixed(1)}% ${shown(L.evVsFold[i][h])}`).join(', ')}`); } }
      const pg = G.freq.some((f) => f[h] >= PF_PURE), pl = L.freq.some((f) => f[h] >= PF_PURE);
      if (pg !== pl) tot.mixDiff++;
    }
  }
}
console.log(`shown nodes: ${tot.nodes} (${tot.nodes * 169} class rows)`);
console.log(`★ on a 0% action — grid: ${tot.gZ} (visibly better at 2dp than the played action: ${tot.gZv}); live: ${tot.lZ} (${tot.lZv})`);
console.log(`★ differs grid vs live: ${tot.starDis} rows; live EV gap > 0.01bb: ${tot.starDisBig}`);
console.log(`pure/mixed (≥ ${PF_PURE}) differs grid vs live: ${tot.mixDiff} rows`);
console.log(`aria/title % (Math.round) not summing to 100 — grid: ${tot.ariaG} rows; live: ${tot.ariaL}`);
console.log(exs.join('\n'));
