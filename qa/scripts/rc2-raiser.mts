// Every dealt node of the shipped 8-max grid (open 2bb, BB ante): (1) "ok" by modelDoubt though the shown EV gap is large, (2) folds of trash graded wrong
// in the BB behind an open and a call, (3) best-action badge that differs from the highest shown EV. npx vite-node qa/scripts/rc2-grades.mts
import { readFileSync } from 'node:fs';
import { m, BB_ANTE } from '../../tests/helpers';
import { HAND_CLASSES } from '../../src/lib/hands';
import { PREFLOP_GRID_ID } from '../../src/lib/preflopGridId';
const sq = (res: any, nd: any, r: any) => { if (!nd.kind.includes('queeze')) return +(100 * r.openerFreq).toFixed(2); const x = res.calls.vsCall[nd.caller][nd.responder], f = x.freq[x.actions.indexOf('raise')]; let s = 0; for (let h = 0; h < 169; h++) s += HAND_CLASSES[h].combos.length * f[h]; return +(100 * s / 1326).toFixed(2); };
import { decodeOpener, evaluateDecoded, preflopGridRef, remapOpenerResult, PREFLOP_GRID_FINGERPRINT } from '../../src/lib/preflopGrid';
import { preflopReport, nodeTitle } from '../../src/lib/preflopStudy';
import { scorePreflop, dealable, usableReport, pfdUnits, defaultPfdConfig, pfLosses } from '../../src/lib/drillPreflop';
const tot: Record<string, number[]> = {}, ac: Record<string, string> = {}; const n = 8, c = defaultPfdConfig(), at = (S: number) => ({ n, stackBb: S, ante: { ...BB_ANTE }, openBb: 2, sbLimp: true }) as never;
const units = pfdUnits(n, c, at), out: Record<string, { v: number; t: string }[]> = {}, cnt: Record<string, number> = {};
const add = (k: string, v: number, t: string) => { (out[k] ??= []).push({ v, t }); cnt[k] = (cnt[k] ?? 0) + 1; };
for (const S of [15, 20, 25, 40, 60]) for (let k = 0; k < 7; k++) {
  const ref = preflopGridRef(at(S), k); if (!ref) { console.log('no ref', S, k); continue; }
  const res = remapOpenerResult(evaluateDecoded(m, decodeOpener(JSON.parse(readFileSync(new URL(`../../public/preflop/${PREFLOP_GRID_ID}/${ref.file}.json`, import.meta.url), 'utf8')), ref.kFile, PREFLOP_GRID_FINGERPRINT)), n);
  for (const u of units) {
    if (u.stackBb !== S || u.node.opener !== k) continue;
    const used = usableReport(res, u.node); if (!used) continue;
    const r = used.r; if (['vsSqueeze','callVsSqueeze','vs3bet','vsIso'].includes(u.node.kind)) { const q = S + ' ' + u.node.kind; (tot[q] ??= []).push(sq(res, u.node, r)); ac[q] = r.actions.join('/'); } continue;
    for (let h = 0; h < 169; h++) {
      if (!dealable(r, h)) continue;
      const top = Math.max(...r.evVsFold.map((e) => e[h])), l = pfLosses(r, h), b = r.best[h];
      const t = (a: number) => `${nodeTitle(r)} ${HAND_CLASSES[h].label} ${r.actions[a]} ${r.evVsFold.map((e, i) => `${r.actions[i]} ${e[h].toFixed(2)}`).join(' ')} best=${r.actions[b]}`;
      for (const i of l.ok) if (r.evVsFold[b][h] - r.evVsFold[i][h] > 0.3) add(`ok-with-gap ${u.node.kind}`, r.evVsFold[b][h] - r.evVsFold[i][h], t(i));
      if (top - r.evVsFold[b][h] > 0.3) add(`badge-below-top ${u.node.kind}`, top - r.evVsFold[b][h], t(b));
      const f = r.actions.indexOf('fold');
      if (u.node.kind === 'vsCall' && f >= 0) { const s = scorePreflop(r, h, f); if (s.grade !== 'correct' && s.grade !== 'good') add(`vsCall fold ${s.grade} ${u.node.caller === 6 ? 'SB caller' : 'other'}`, -r.evVsFold[b][h], t(f)); }
      r.actions.forEach((a, i) => { const s = scorePreflop(r, h, i); if ((s.grade === 'mistake' || s.grade === 'blunder') && a !== 'fold' && a !== 'allin') add(`marked wrong: ${u.node.kind} ${a}`, s.lossBb, t(i)); });
    }
  }
}
for (const [k, v] of Object.entries(tot)) { v.sort((a, b) => a - b); console.log(k, ac[k], 'nodes', v.length, 'raiser range % min', v[0], 'median', v[v.length >> 1], 'max', v.at(-1), 'under 4%:', v.filter((x) => x < 4).length, 'under 1.5%:', v.filter((x) => x < 1.5).length); }
