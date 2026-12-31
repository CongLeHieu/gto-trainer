// Grades named in round 2 (R2-1, R2-4, P2-1..P2-6) from the drill's own scorer on the shipped grid. npx vite-node qa/scripts/rc3-round2.mts
import { readFileSync } from 'node:fs';
import { m, BB_ANTE } from '../../tests/helpers';
import { HAND_CLASSES } from '../../src/lib/hands';
import { PREFLOP_GRID_ID } from '../../src/lib/preflopGridId';
import { decodeOpener, evaluateDecoded, preflopGridRef, remapOpenerResult, PREFLOP_GRID_FINGERPRINT } from '../../src/lib/preflopGrid';
import { positionLabels } from '../../src/lib/chips';
import { scorePreflop, dealable, usableReport, pfdUnits, defaultPfdConfig } from '../../src/lib/drillPreflop';
import { solvePreflopOpener } from '../../src/lib/preflop';
import { preflopEquities } from '../../src/lib/preflopStudy';
const n = 8, L = positionLabels(n), c = defaultPfdConfig();
for (const sbLimp of [true, false]) {
  const at = (S: number) => ({ n, stackBb: S, ante: { ...BB_ANTE }, openBb: 2, ...(sbLimp ? { sbLimp: true } : {}) }) as never;
  const units = pfdUnits(n, c, at), tally: Record<string, Record<string, number>> = {};
  const add = (k: string, g: string) => { (tally[k] ??= {})[g] = (tally[k][g] ?? 0) + 1; };
  for (const S of [15, 20, 25, 30, 40, 50, 60]) for (let k = 0; k < 7; k++) {
    if (!sbLimp && k !== 6) continue;
    const ref = preflopGridRef(at(S), k); if (!ref && sbLimp) continue;
    const res: any = ref ? remapOpenerResult(evaluateDecoded(m, decodeOpener(JSON.parse(readFileSync(new URL(`../../public/preflop/${PREFLOP_GRID_ID}/${ref.file}.json`, import.meta.url), 'utf8')), ref.kFile, PREFLOP_GRID_FINGERPRINT)), n) : solvePreflopOpener(m, at(S), k);
    res.equities ??= (preflopEquities as any)(m, res);
    for (const u of units) {
      if (u.stackBb !== S || u.node.opener !== k) continue;
      const used = usableReport(res, u.node, res.equities); if (!used) continue; const r = used.r, bbSb = u.node.kind === 'vsRaise' && k === 6;
      const q = (key: string, hands: string[], act: string) => hands.forEach((lab) => { const h = HAND_CLASSES.findIndex((x) => x.label === lab), a = r.actions.indexOf(act as never); if (a < 0) return; add(`${key} ${lab} ${act}`, dealable(r, h) ? scorePreflop(r, h, a).grade : 'not dealt'); });
      if (bbSb && S >= 40) q('P2-1 BB vs SB 40-60' + (sbLimp ? '' : ' SB raise-only'), ['43o', '32o', '53o', '72o', '32s'], 'fold');
      if (u.node.kind === 'vsRaise' && u.node.hero !== 7 && S >= 40) { q('P2-2', ['54o', '43o', '32o'], 'raise'); q('P2-2', ['A5s', 'A4s'], 'raise'); }
      if (u.node.kind === 'vs3bet' && S >= 40) { q('P2-2 4bet', ['A5s'], 'raise'); q('P2-5', ['QQ'], 'raise'); }
      if (u.node.kind === 'vs3bet' && S <= 30) q('P2-3', ['AKs', 'AKo'], 'call');
      if ((u.node.kind === 'vsSqueeze' || u.node.kind === 'callVsSqueeze') && S <= 25) { q('R2-1 squeeze', ['AKs', 'AKo'], 'call'); q('R2-4 ' + S, ['AQs', 'AQo', '99'], 'allin'); }
      if (u.node.kind === 'rfi' && S === 25 && L[k] === 'BTN') q('P2-6', ['22'], 'raise');
    }
  }
  console.log('SB limp', sbLimp); for (const [k, v] of Object.entries(tally)) console.log(' ', k, JSON.stringify(v));
}
