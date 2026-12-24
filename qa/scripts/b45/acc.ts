// poker-critic B-45: session accuracy (drillStats, EV-weighted by stake = EV(best) - EV(worst)) of naive students.
import { readFileSync } from 'node:fs';
import { loadEquityMatrix } from '../../../src/lib/pushfold';
import { withTies } from '../../../src/lib/pushfoldMulti';
import matrixData from '../../../src/lib/equity-matrix.json';
import tieData from '../../../src/lib/equity-ties.json';
import { preflopService } from '../../../src/lib/preflopService';
import { PREFLOP_GRID_ID } from '../../../src/lib/preflopGridId';
import { rng } from '../../../src/lib/cards';
import { drillStats } from '../../../src/lib/drill';
import { candidateNodes, dealPreflop, drawNode, drawStack, PFD_KINDS, scorePreflop, usableReport } from '../../../src/lib/drillPreflop';
const m = withTies(loadEquityMatrix(matrixData as any), tieData as any);
const DIR = new URL(`../../../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
const svc = preflopService({ m: m as any, fetchFile: async (n: string) => JSON.parse(readFileSync(new URL(`${n}.json`, DIR), 'utf8')), warn: () => undefined });
const n = 8, stacks = [15, 20, 25, 30, 40, 50, 60], kinds = PFD_KINDS.map(([k]) => k);
(async () => {
  const subs = new Map<string, any>();
  for (const S of stacks) for (let k = 0; k <= n - 2; k++) subs.set(`${S}|${k}`, await svc.get({ n, stackBb: S, ante: { type: 'bb', amount: 1 }, openBb: 2 }, k));
  for (const share of [0, 0.6]) {
    const rand = rng(5);
    const rows: Record<string, any[]> = { fold: [], callOrFold: [], noAllin: [], random: [] };
    let stakeSum = 0, stakeNoJam = 0, cnt = 0;
    for (let t = 0; t < 10000; t++) {
      const S = drawStack({ stacks }, rand);
      const first = drawNode(n, { kinds }, rand);
      const res = subs.get(`${S}|${first.opener}`);
      for (const node of candidateNodes(n, { kinds }, first, rand)) {
        const u = usableReport(res, node, res.equities); if (!u) continue;
        const r = u.r, h = dealPreflop(r, share, rand, u.hard).cls;
        const rec = (a: number) => { const s = scorePreflop(r, h, a); return { grade: s.grade, ev_loss_bb: s.lossBb, stake_bb: s.stakeBb, ev_loss_icm: null }; };
        rows.fold.push(rec(r.actions.indexOf('fold')));
        const c = r.actions.indexOf('call'); rows.callOrFold.push(rec(c >= 0 && r.evVsFold[c][h] > 0 ? c : r.actions.indexOf('fold')));
        // never all-in: best of the non-all-in actions
        let b = -1; r.actions.forEach((a, i) => { if (a !== 'allin' && (b < 0 || r.evVsFold[i][h] > r.evVsFold[b][h])) b = i; });
        rows.noAllin.push(rec(b));
        rows.random.push(rec((rand() * r.actions.length) | 0));
        const s = scorePreflop(r, h, 0); stakeSum += s.stakeBb; cnt++;
        break;
      }
    }
    console.log(`share ${share}: mean stake ${(stakeSum / cnt).toFixed(2)}bb`);
    for (const [k, v] of Object.entries(rows)) { const st = drillStats(v); console.log(`  ${k.padEnd(11)} accuracy ${st.accuracy.toFixed(1)}%  Best+Correct ${st.goodPct.toFixed(1)}%  bb/100 ${st.bbPer100.toFixed(0)}`); }
  }
})();
