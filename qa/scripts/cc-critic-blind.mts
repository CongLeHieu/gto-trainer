// Round 2: BB vs an SB open: what the model gives trash, share of the pot against its equity, grade of folding.
import { sub, nodeOf, preflopReport, usableReport, dealable, scorePreflop, H, HAND_CLASSES, pct } from './cc-critic-lib.mts';
const T = ['32o', '43o', '72o', '62o', '82o', 'T2o', 'J2o', '32s', '72s', '42s', '92s', 'J7o', 'Q5o', 'K5o', 'T8s'];
for (const [open, ex] of [[2, {}], [2.2, {}], [2.5, {}], [2, { sbLimp: true }], [2.2, { sbLimp: true }], [2.5, { sbLimp: true }]] as any[]) for (const s of [30, 40, 50, 60]) {
  const res = await sub(8, s, 6, open, ex), node = nodeOf('vsRaise', 6, 7), r: any = preflopReport(res, node, res.equities), u = usableReport(res, node, res.equities);
  const c = r.actions.indexOf('call'), f = r.actions.indexOf('fold'), a = r.actions.indexOf('raise'), o = open + 1, pot = 2 * o + 1; let bad = 0, tot = 0; const names: string[] = [];
  for (let h = 0; h < 169; h++) if (dealable(r, h)) { const w = HAND_CLASSES[h].combos.length; tot += w; const g = scorePreflop(r, h, f).grade; if ((g === 'mistake' || g === 'blunder') && r.equityVsOpener[h] < 0.42) { bad += w; names.push(HAND_CLASSES[h].label + g[0]); } }
  console.log(`\nopen ${open} ${ex.sbLimp ? 'limp' : 'raise-only'} ${s}bb dealt ${!!u} SB raises ${pct(res.open.freq[res.open.actions.indexOf('raise')]).toFixed(0)}% BB ` + r.actions.map((x: string, i: number) => `${x} ${pct(r.freq[i]).toFixed(1)}`).join('/') + `  fold graded M/B with equity < 42%: ${(100 * bad / tot).toFixed(1)}% of deals: ${names.join(' ')}`);
  console.log('  ' + T.map((l) => { const h = H(l); return `${l} eq${(100 * r.equityVsOpener[h]).toFixed(0)} sh${(100 * (r.evVsFold[c][h] + o - 1) / pot).toFixed(0)} c${r.evVsFold[c][h].toFixed(2)} r${a < 0 ? '-' : r.evVsFold[a][h].toFixed(2)} F:${scorePreflop(r, h, f).grade[0]}`; }).join(' | '));
}
// share / equity of the same trash against other openers at 60bb
for (const s of [40, 60]) for (const k of [0, 4, 5]) { const res = await sub(8, s, k), r: any = preflopReport(res, nodeOf('vsRaise', k, 7), res.equities), c = r.actions.indexOf('call'); console.log(`${s}bb BB vs ${k}: ` + T.map((l) => { const h = H(l); return `${l} eq${(100 * r.equityVsOpener[h]).toFixed(0)} sh${(100 * (r.evVsFold[c][h] + 1) / 5.5).toFixed(0)}`; }).join(' | ')); }
