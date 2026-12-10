// poker-critic P3-1b: the full PREFLOP.md §5.4 bands (all stacks, not only 25/40) on the SHIPPED grid, plus extra
// trend checks over every family (RFI by position, BB defence vs BTN > vs UTG, jam share of RFI vs stack, reshove vs
// stack, open-size effect on RFI, AA/KK everywhere). No solving. Usage: npx vite-node qa/scripts/pc-P3b-bands.mts
import { readFileSync } from 'node:fs';
import { HAND_BY_LABEL } from '../../src/lib/hands';
import { PreflopGame, preflopSizes } from '../../src/lib/preflop';
import { PF_GRID } from '../../src/lib/preflopGrid';
import { gridFileSpecs, pctOfRows, servedOpeners, ServedOpener } from '../../src/lib/preflopGridBuild';
import { PREFLOP_GRID_ID } from '../../src/lib/preflopGridId';

const DIR = new URL(`../../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
const files = new Map<string, unknown>(gridFileSpecs().map((s) => [s.name, JSON.parse(readFileSync(new URL(`${s.name}.json`, DIR), 'utf8'))]));
const served = servedOpeners(files, PREFLOP_GRID_ID);
const idx = (l: string) => HAND_BY_LABEL.get(l)!.index;
const rfi = (o: ServedOpener) => 100 - pctOfRows(o.open[0]);
const jam = (o: ServedOpener) => pctOfRows(o.open[2]);
const def = (o: ServedOpener, j: number) => {
  const rows = o.vsRaise[j]; const acts = o.vsRaiseActions[j] ?? [];
  const p = (a: string) => (rows && acts.includes(a) ? pctOfRows(rows[acts.indexOf(a)]) : 0);
  return { all: rows ? 100 - pctOfRows(rows[0]) : 0, call: p('call'), tb: p('raise'), jam: p('allin') };
};
const G = (n: number, S: number, a: (typeof PF_GRID.antes)[number], o: number): PreflopGame => ({ n, stackBb: S, ante: { type: a.type, amount: a.amount }, openBb: o });
const ops = (g: PreflopGame) => Array.from({ length: g.n - 1 }, (_, k) => served(g, k));
const f1 = (x: number) => x.toFixed(1);
const fails: string[] = [];
const notes: string[] = [];

// --- §5.4 exact bands: 8-max, BB ante 1, open 2, every grid stack
const BB1 = PF_GRID.antes[0];
for (const S of PF_GRID.stacks) {
  const g = G(8, S, BB1, 2);
  const os = ops(g);
  os.forEach((o, k) => { for (const l of ['AA', 'KK']) if (100 * (1 - o.open[0][idx(l)]) < 99) fails.push(`§5.4 ${S}bb ${l} played <99% k=${k}`); });
  if (100 * (1 - os[0].open[0][idx('72o')]) > 1) fails.push(`§5.4 ${S}bb 72o UTG >1%`);
  const p = os.map(rfi);
  if (S >= 25 && S <= 40) {
    for (let k = 1; k < 6; k++) if (p[k] < p[k - 1] - 1) fails.push(`§5.4 ${S}bb RFI decreases k${k - 1}->${k}`);
    if (p[0] < 10 || p[0] > 25) fails.push(`§5.4 ${S}bb UTG RFI ${f1(p[0])}`);
    if (p[5] < 35 || p[5] > 65) fails.push(`§5.4 ${S}bb BTN RFI ${f1(p[5])}`);
  }
  const vb = def(os[5], 7).all, vu = def(os[0], 7).all;
  if ([20, 25, 40, 60].includes(S)) {
    if (vb < 55 || vb > 78) fails.push(`§5.4 ${S}bb BB def vs BTN ${f1(vb)} outside [55,78]`);
    if (!(vb > vu)) fails.push(`§5.4 ${S}bb BB def vs BTN ≤ vs UTG`);
  }
  if (S === 25) for (const l of ['72o', '32o', 'T2o']) if (os[5].vsRaise[7]![0][idx(l)] < 0.95) fails.push(`§5.4 25bb BB vs BTN folds ${l} <95%`);
  if (S === 60) {
    const r = [def(os[5], 7).jam, def(os[4], 5).jam, def(os[5], 6).jam];
    if (r[0] > 2 || r[1] > 2 || r[2] > 3) fails.push(`§5.4 60bb reshove ${r.map(f1)}`);
  }
  // small 3-bet availability (§5.4): 15bb none; 20bb IP yes OOP no; 25bb+ all
  for (let k = 0; k < 7; k++) {
    const sz = preflopSizes(g, k);
    for (let j = k + 1; j < 8; j++) {
      const has = sz.threeBet[j] !== null;
      const ip = j < 6; // non-blind responders are IP vs a non-blind opener
      const want = S <= 15 ? false : S < 25 ? ip && k < 6 : true;
      if (S === 15 && has) fails.push(`§5.4 15bb small 3-bet k${k} j${j}`);
      if (S >= 25 && !has) fails.push(`§5.4 ${S}bb no small 3-bet k${k} j${j}`);
      if (S === 20 && has !== want) notes.push(`20bb 3-bet availability k${k} j${j} has=${has}`);
    }
  }
  notes.push(`8max bb1 o2 ${S}bb: RFI ${p.map(f1).join('/')} · BBdef vs BTN ${f1(vb)} vs UTG ${f1(vu)}`);
}

// --- extra trends over every family
let checks = 0;
const warn: string[] = [];
for (const a of PF_GRID.antes) for (const o of PF_GRID.opens) for (const n of [9, 8, 7, 6]) for (const S of PF_GRID.stacks) {
  const os = ops(G(n, S, a, o));
  const p = os.map(rfi);
  for (let k = 1; k < n - 2; k++) { checks++; if (p[k] < p[k - 1] - 1) warn.push(`RFI decreases ${a.tag} o${o} ${n}max ${S}bb k${k - 1}->${k}: ${f1(p[k - 1])} -> ${f1(p[k])}`); }
  checks++; if (!(def(os[n - 3], n - 1).all > def(os[0], n - 1).all)) warn.push(`BB def vs BTN ≤ vs UTG ${a.tag} o${o} ${n}max ${S}bb`);
  os.forEach((x, k) => { for (const l of ['AA', 'KK', 'QQ', 'AKs']) { checks++; if (100 * (1 - x.open[0][idx(l)]) < 99) warn.push(`${l} not always played ${a.tag} o${o} ${n}max ${S}bb k${k}: ${f1(100 * (1 - x.open[0][idx(l)]))}`); } });
}
// jam SHARE of RFI non-increasing in stack (spec wording), 1 pt (share in % points)
for (const a of PF_GRID.antes) for (const o of PF_GRID.opens) for (const n of [9, 8, 7, 6, 2]) {
  const share = PF_GRID.stacks.map((S) => ops(G(n, S, a, o)).map((x) => (100 * jam(x)) / rfi(x)));
  for (let i = 1; i < share.length; i++) share[i].forEach((s, k) => { checks++; if (s > share[i - 1][k] + 1) warn.push(`jam share of RFI rises ${a.tag} o${o} ${n}max k${k} ${PF_GRID.stacks[i - 1]}->${PF_GRID.stacks[i]}: ${f1(share[i - 1][k])} -> ${f1(s)}`); });
}
// reshove (BB vs BTN jam) non-increasing in stack, every open
for (const a of PF_GRID.antes) for (const o of PF_GRID.opens) for (const n of [9, 8, 7, 6]) {
  const r = PF_GRID.stacks.map((S) => { const os = ops(G(n, S, a, o)); return [def(os[n - 3], n - 1).jam, def(os[n - 3], n - 2).jam, def(os[n - 4], n - 3).jam]; });
  for (let i = 1; i < r.length; i++) for (let c = 0; c < 3; c++) { checks++; if (r[i][c] > r[i - 1][c] + 1) warn.push(`reshove rises ${['BBvBTN', 'SBvBTN', 'BTNvCO'][c]} ${a.tag} o${o} ${n}max ${PF_GRID.stacks[i - 1]}->${PF_GRID.stacks[i]}: ${f1(r[i - 1][c])} -> ${f1(r[i][c])}`); }
}
// bigger open -> RFI no wider (1 pt)
for (const a of PF_GRID.antes) for (const n of [9, 8, 7, 6, 2]) for (const S of PF_GRID.stacks) {
  const ps = PF_GRID.opens.map((o) => ops(G(n, S, a, o)).map(rfi));
  for (let i = 1; i < ps.length; i++) ps[i].forEach((p, k) => { checks++; if (p > ps[i - 1][k] + 1) warn.push(`RFI wider with bigger open ${a.tag} ${n}max ${S}bb k${k} o${PF_GRID.opens[i - 1]}->o${PF_GRID.opens[i]}: ${f1(ps[i - 1][k])} -> ${f1(p)}`); });
}
console.log('§5.4 failures:', fails.length ? fails : 'none');
console.log(notes.join('\n'));
console.log(`extra trend checks: ${checks - warn.length}/${checks} pass`);
console.log(warn.slice(0, 80).join('\n'));
if (warn.length > 80) console.log(`... ${warn.length - 80} more`);
