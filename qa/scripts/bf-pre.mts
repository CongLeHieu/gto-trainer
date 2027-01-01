// Preflop ranges and flop inputs of the bot spots (new grid)
import { readFileSync } from 'node:fs';
import { withTies } from '../../src/lib/chips'; import em from '../../src/lib/equity-matrix.json'; import tm from '../../src/lib/equity-ties.json';
import { loadEquityMatrix } from '../../src/lib/pushfold'; import { preflopService } from '../../src/lib/preflopService'; import { PREFLOP_GRID_ID } from '../../src/lib/preflopGridId';
import { PLAY_SPOTS, playGame } from '../../src/lib/play/spots'; import { flopRanges } from '../../src/lib/play/bots'; import { preflopSpot } from '../../src/lib/postflop/preflopSpot';
import { HAND_CLASSES, rangeToString } from '../../src/lib/hands';
const m = withTies(loadEquityMatrix(em as any), tm as any);
const svc = preflopService({ m, fetchFile: async (n: string) => JSON.parse(readFileSync(`public/preflop/${PREFLOP_GRID_ID}/${n}.json`, 'utf8')) } as any);
const cb = HAND_CLASSES.map((h: any) => h.combos.length);
const cp = (h: string) => h;
for (const s of PLAY_SPOTS) { const g = playGame(s), r: any = await svc.get(g as any, s.opener); const j = 8;
  console.log(`\n##### ${s.id}`);
  const show = (nm: string, n: any, reach?: number[]) => { if (!n) return; const T = cb.reduce((a: number, c: number, h: number) => a + c * (reach ? reach[h] : 1), 0);
    console.log(`${nm}: ` + n.actions.map((a: string, i: number) => `${a} ${(100 * cb.reduce((x: number, c: number, h: number) => x + c * (reach ? reach[h] : 1) * n.freq[i][h], 0) / T).toFixed(1)}%`).join(' '));
    if (process.env.H) for (const l of process.env.H.split(' ')) { const h = HAND_CLASSES.findIndex((x: any) => x.label === l); if (reach && reach[h] < .02) continue; console.log(`   ${l}: ` + n.actions.map((a: string, i: number) => `${a} ${(100 * n.freq[i][h]).toFixed(0)}% ${n.ev[i][h].toFixed(2)}`).join(' | ')); } };
  const o = r.open; const ra = r.raiseReach[j];
  show('open', o); show('BB vsRaise', r.vsRaise[j]); show('opener vs3bet', r.vs3bet[j], ra); 
  if (g.sbLimp) { const li = Array.from(o.freq[1]) as number[]; show('BB vsLimp', r.vsLimp[j]); show('SB vsIso', r.vsIso[j], li); show('SB vsLimpJam', r.vsLimpJam[j], li); }
  for (const p of s.pots) { const x = preflopSpot(g, r, j, p)!, f = flopRanges(m, s, r, p)!; console.log(`-- ${p} pot ${x.pot} stack ${x.stack} shares ${x.shares.map((v) => (100 * v).toFixed(1))} raise ${x.oopRaised}\n   OOP ${rangeToString(x.ranges[0]).slice(0, 900)}\n   IP  ${rangeToString(x.ranges[1]).slice(0, 900)}`); }
}
