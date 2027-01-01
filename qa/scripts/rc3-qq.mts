// P2-5: where the drill still calls a small 4-bet with QQ wrong, by opener; P2-1: folds of weak hands in the BB against the SB. npx vite-node qa/scripts/rc3-qq.mts
import { readFileSync } from 'node:fs';
import { m, BB_ANTE } from '../../tests/helpers';
import { HAND_CLASSES } from '../../src/lib/hands';
import { PREFLOP_GRID_ID } from '../../src/lib/preflopGridId';
import { decodeOpener, evaluateDecoded, preflopGridRef, remapOpenerResult, PREFLOP_GRID_FINGERPRINT } from '../../src/lib/preflopGrid';
import { positionLabels } from '../../src/lib/chips';
import { scorePreflop, dealable, usableReport, pfdUnits, defaultPfdConfig } from '../../src/lib/drillPreflop';
import { solvePreflopOpener } from '../../src/lib/preflop';
import { preflopEquities } from '../../src/lib/preflopStudy';
const n = 8, L = positionLabels(n);
for (const sbLimp of [true, false]) { const at = (S: number) => ({ n, stackBb: S, ante: { ...BB_ANTE }, openBb: 2, ...(sbLimp ? { sbLimp: true } : {}) }) as never, units = pfdUnits(n, defaultPfdConfig(), at);
  for (const S of [40, 50, 60]) for (let k = sbLimp ? 0 : 6; k < 7; k++) { const ref = preflopGridRef(at(S), k);
    const res: any = ref ? remapOpenerResult(evaluateDecoded(m, decodeOpener(JSON.parse(readFileSync(new URL(`../../public/preflop/${PREFLOP_GRID_ID}/${ref.file}.json`, import.meta.url), 'utf8')), ref.kFile, PREFLOP_GRID_FINGERPRINT)), n) : solvePreflopOpener(m, at(S), k);
    res.equities ??= (preflopEquities as any)(m, res);
    const bad: string[] = [], folds: string[] = []; let share = 0;
    for (const u of units) { if (u.stackBb !== S || u.node.opener !== k) continue; const used = usableReport(res, u.node, res.equities); if (!used) continue; const r = used.r;
      if (u.node.kind === 'vs3bet') { const h = HAND_CLASSES.findIndex((x) => x.label === 'QQ'), a = r.actions.indexOf('raise'); if (a >= 0 && dealable(r, h)) { const s = scorePreflop(r, h, a); if (/mistake|blunder/.test(s.grade)) bad.push(`${L[u.node.responder!]} ${s.lossBb.toFixed(2)}`); } }
      if (k === 6 && u.node.kind === 'vsRaise') HAND_CLASSES.forEach((c, h) => { if (!dealable(r, h) || !(r as any).equityVsOpener?.[h] || (r as any).equityVsOpener[h] >= 0.42) return; const s = scorePreflop(r, h, r.actions.indexOf('fold')); if (/mistake|blunder/.test(s.grade)) { share += c.combos.length / 13.26; folds.push(`${c.label} ${(100 * r.equity[h]).toFixed(0)}% ${s.lossBb.toFixed(2)}`); } });
    }
    if (bad.length) console.log('QQ 4-bet wrong', S, L[k], 'vs', bad.join(', ')); if (k === 6) console.log(`BB vs SB${sbLimp ? '' : ' raise-only'} ${S}bb, fold under 42% equity graded wrong: ${share.toFixed(1)}% of deals`, folds.join(', '));
  } }
