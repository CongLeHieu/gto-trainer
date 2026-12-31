// poker-critic CLR-1: best != top EV on the shipped grid; how big is the gap, and would measuring the loss vs top EV change grades?
import { readFileSync } from 'node:fs';
import { it } from 'vitest';
import { nodesOfKind, PFD_KINDS, scorePreflop, usableReport, dealable, pfdTopNote, actionLabels } from '../../../src/lib/drillPreflop';
import { gradeOf } from '../../../src/lib/drill';
import { decodeOpener, evaluateDecoded } from '../../../src/lib/preflopGrid';
import { PREFLOP_GRID_ID } from '../../../src/lib/preflopGridId';
import { preflopEquities } from '../../../src/lib/preflopStudy';
import { HAND_CLASSES } from '../../../src/lib/hands';
import { m } from '../../../tests/helpers';
it('gap', () => {
  const dir = new URL(`../../../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
  const out: string[] = [];
  for (const s of [15, 20, 25, 30, 40, 50, 60]) {
    const f = `pf-bb1-ring-o2-s${s}`;
    let file; try { file = JSON.parse(readFileSync(new URL(`${f}.json`, dir), 'utf8')); } catch { out.push('missing ' + f); continue; }
    let deal = 0, notes = 0, jam = 0, maxGap = 0, gradeChange = 0, wrongChoices = 0; const ex: string[] = [];
    for (const o of file.openers) {
      const res = evaluateDecoded(m, decodeOpener(file, o.k, undefined, o.limp));
      const eqs = preflopEquities(m, res);
      for (const [kind] of PFD_KINDS) for (const node of nodesOfKind(res.n, kind).filter((x) => x.opener === res.k)) {
        const u = usableReport(res, node, eqs); if (!u) continue;
        const r = u.r; const labels = actionLabels(r);
        for (let h = 0; h < 169; h++) {
          if (!dealable(r, h)) continue; deal++;
          const s0 = scorePreflop(r, h, r.best[h]);
          if (s0.top === undefined) continue; notes++;
          const gap = s0.ev[s0.top] - s0.ev[s0.best]; maxGap = Math.max(maxGap, gap);
          if (r.actions[s0.top] === 'allin') jam++;
          for (let a = 0; a < r.actions.length; a++) {
            if (a === s0.best || a === s0.top) continue;
            const sc = scorePreflop(r, h, a); if (sc.lossBb <= 0 || sc.grade === 'correct') continue; wrongChoices++;
            const lossTop = sc.lossBb + gap; // same caps aside
            const gTop = gradeOf(lossTop, sc.freq[a]);
            if (gTop !== sc.grade) { gradeChange++; if (ex.length < 6) ex.push(`  ${kind} ${HAND_CLASSES[h].label} chose ${labels[a]}: vs best ${sc.lossBb.toFixed(2)} (${sc.grade}) vs top ${lossTop.toFixed(2)} (${gTop}) |${pfdTopNote(sc, labels, r.actions)}`); }
          }
          if (s0.ev[s0.top] - s0.ev[s0.best] > 0.15 && ex.length < 9) ex.push(`  big gap ${kind} ${HAND_CLASSES[h].label}: best ${labels[s0.best]} top ${labels[s0.top]} gap ${gap.toFixed(3)}`);
        }
      }
    }
    out.push(`${s}bb: dealable ${deal}, best!=top ${notes} (${(100 * notes / deal).toFixed(1)}%), top=jam ${jam}, max gap ${maxGap.toFixed(3)}, wrong non-tied choices ${wrongChoices}, grade would change ${gradeChange}\n${ex.join('\n')}`);
  }
  require('node:fs').writeFileSync('/tmp/pc-gap.txt', out.join('\n'));
});
