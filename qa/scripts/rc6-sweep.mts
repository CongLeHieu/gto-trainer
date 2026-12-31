// Realism 5 checker: every play the new modelDoubt / bestDeep rules forgive, all seats and stacks. npx vite-node qa/scripts/rc6-sweep.mts
import { readFileSync } from 'node:fs';
import { pfdUnits, PFD_KINDS, PFD_STACKS, dealable, scorePreflop, usableReport } from '../../src/lib/drillPreflop';
import { preflopReport, callNode, nodeSolution } from '../../src/lib/preflopStudy';
import { HAND_CLASSES } from '../../src/lib/hands';
import { PREFLOP_GRID_ID } from '../../src/lib/preflopGridId';
import { preflopService } from '../../src/lib/preflopService';
import { idx, shippedTieMatrix } from '../../tests/helpers';
const dir = new URL(`../../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
const service = preflopService({ m: shippedTieMatrix(), fetchFile: async (n: string) => JSON.parse(readFileSync(new URL(`${n}.json`, dir), 'utf8')), saveData: () => true, warn: () => undefined } as any);
const g = (stackBb: number) => ({ n: 8, stackBb, ante: { type: 'bb' as const, amount: 1 }, openBb: 2, sbLimp: true });
const P = ['UTG', 'UTG1', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'];
const L = (h: number) => HAND_CLASSES[h].label;
const units = pfdUnits(8, { kinds: PFD_KINDS.map(([k]: any) => k), stacks: PFD_STACKS.slice(), model: 'chipEV', hardShare: 0.6 } as any, g as any);
const seen = new Set<string>();
for (const u of units as any[]) {
  if (seen.has(u.key)) continue; seen.add(u.key);
  const res = await service.get(g(u.stackBb), u.node.opener), x: any = usableReport(res, u.node, res.equities); if (!x) continue;
  const r = x.r, nd = u.node, tag = `${u.stackBb} ${nd.kind} hero=${P[nd.hero]} open=${P[nd.opener]}${nd.caller !== undefined ? ` cc=${P[nd.caller]}` : ''}${nd.responder !== undefined ? ` rsp=${P[nd.responder]}` : ''}`;
  const jam = r.actions.indexOf('allin'), rs = r.actions.indexOf('raise');
  for (let h = 0; h < 169; h++) {
    if (!dealable(r, h)) continue;
    const top = r.evVsFold.reduce((a: number, e: any, i: number) => (e[h] > r.evVsFold[a][h] ? i : a), 0);
    const f = r.actions.map((a: string, i: number) => `${a[0]}${(100 * r.freq[i][h]).toFixed(0)}/${r.evVsFold[i][h].toFixed(2)}`).join(' ');
    if ((nd.kind === 'vsRaise' || nd.kind === 'vsCall') && u.stackBb >= 25 && rs >= 0 && ['JJ', 'TT', 'AQs', 'AJs', 'KQs', 'AQo', 'ATs', 'KJs'].includes(L(h))) {
      const l = r.evVsFold[top][h] - r.evVsFold[rs][h], sc: any = scorePreflop(r, h, rs);
      console.log('3BET', tag, L(h), sc.grade, `raw=${l.toFixed(2)}`, `best=${r.actions[r.best[h]]}`, f);
    }
    if (/Jam$/.test(nd.kind) && u.stackBb >= 25) { const fo = r.actions.indexOf('fold'), l = r.evVsFold[top][h]; const sc: any = scorePreflop(r, h, fo); if (sc.soft === true && l > 0.5) console.log('SQF', tag, L(h), sc.grade, `raw=${l.toFixed(2)}`, `eq=${((r.equityVsOpener?.[h] ?? 0) * 100).toFixed(0)}`, `vill=${(r.openerFreq * 100).toFixed(1)}`); }
    if (nd.kind === 'vsSqueeze') { const c = r.actions.indexOf('call'), l = r.evVsFold[top][h] - r.evVsFold[c][h]; const sc: any = scorePreflop(r, h, c); if (sc.soft === true && l > 0.15) console.log('VSQ', tag, L(h), sc.grade, `raw=${l.toFixed(2)}`, `best=${r.actions[r.best[h]]}`, f); }
    if (jam >= 0 && r.best[h] === jam && u.stackBb >= 20) console.log(u.stackBb <= 30 && r.actions.some((a: string, i: number) => a !== 'allin' && a !== 'fold' && r.evVsFold[i][h] > 0 && r.evVsFold[top][h] - r.evVsFold[i][h] < (u.stackBb >= 30 ? 0.2 : 0.1)) ? 'FLIP' : 'JAM', tag, L(h), f);
  }
}
