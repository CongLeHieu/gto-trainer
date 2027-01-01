// ICM on the bubble (default 8-max MTT) against chipEV: ranges and who widens / tightens.
import { svc, pct, rng, nodeOf, preflopReport, usableReport, LAB } from './cc-critic-lib.mts';
import { defaultSettings, withStage } from '../../src/lib/tournament';
import { preflopGameFromSettings } from '../../src/lib/preflopStudy';
import { preflopIcmGame } from '../../src/lib/preflopIcm';
const L = LAB[8]; const s = withStage(defaultSettings(), 'bubble' as any); console.log('left', s.playersLeft, 'field', s.fieldSize, 'open', JSON.stringify(s.open));
for (const [bb, k, nodes] of [[25, 5, [['rfi', 7], ['vsRaise', 7], ['vsRaise', 6], ['vs3betJam', 7]]], [40, 5, [['rfi', 7], ['vsRaise', 7]]], [25, 6, [['rfi', 7], ['vsRaise', 7]]], [25, 4, [['rfi', 7], ['vsRaise', 5], ['vsRaise', 7]]]] as any[]) {
  const t0 = Date.now(); const g = { ...preflopGameFromSettings(s, bb), sbLimp: undefined } as any; delete g.sbLimp; const ig: any = preflopIcmGame(s, bb); if (!ig.game) { console.log(ig.reason); continue; }
  const icm = await (svc as any).getIcm(g, k, ig.game); const chip = await svc.get(g, k); console.log(`\n${bb}bb opener ${L[k]} ${Date.now() - t0} ms conv ${icm.converged}`);
  for (const [kind, j] of nodes) for (const [nm, res] of [['chip', chip], ['ICM', icm]] as any[]) { const r: any = preflopReport(res, nodeOf(kind, k, j), res.equities); console.log(`${kind}/${L[j]} ${nm}: ` + r.actions.map((a: string, i: number) => `${a} ${pct(r.freq[i], r.reach).toFixed(1)}%` + (nm === 'ICM' && a !== 'fold' ? ` {${rng((h) => (r.reach && r.reach[h] < 0.02 ? 0 : r.freq[i][h]))}}` : '')).join(' | ')); } }
