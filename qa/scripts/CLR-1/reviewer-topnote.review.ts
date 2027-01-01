// Reviewer CLR-1: how often does pfdTopNote fire on dealable classes, and with what EV edge (shipped grid)?
import { readFileSync } from 'node:fs';
import { it } from 'vitest';
import { nodesOfKind, PFD_KINDS, scorePreflop, usableReport, dealable, pfdTopNote, actionLabels } from '../../../src/lib/drillPreflop';
import { decodeOpener, evaluateDecoded } from '../../../src/lib/preflopGrid';
import { PREFLOP_GRID_ID } from '../../../src/lib/preflopGridId';
import { preflopEquities } from '../../../src/lib/preflopStudy';
import { HAND_CLASSES } from '../../../src/lib/hands';
import { m } from '../../../tests/helpers';
it('sweep', () => {
  const dir = new URL(`../../../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
  const FILES = ['pf-bb1-ring-o2-s15', 'pf-bb1-ring-o2-s25', 'pf-bb1-ring-o2-s40', 'pf-bb1-ring-o2-s60'];
  let deal = 0, notes = 0, zero = 0, tiny = 0; const ex: string[] = [];
  for (const f of FILES) {
    let file; try { file = JSON.parse(readFileSync(new URL(`${f}.json`, dir), 'utf8')); } catch { continue; }
    for (const o of file.openers) {
      const res = evaluateDecoded(m, decodeOpener(file, o.k, undefined, o.limp));
      const eqs = preflopEquities(m, res);
      for (const [kind] of PFD_KINDS) for (const node of nodesOfKind(res.n, kind).filter((x) => x.opener === res.k)) {
        const u = usableReport(res, node, eqs); if (!u) continue;
        const r = u.r; const labels = actionLabels(r);
        for (let h = 0; h < 169; h++) {
          if (!dealable(r, h)) continue; deal++;
          const s = scorePreflop(r, h, r.best[h]);
          if (s.top === undefined) continue; notes++;
          const d = s.ev[s.top] - s.ev[s.best];
          if (d < 0.005) zero++; else if (d < 0.01) tiny++;
          if (d < 0.005 && ex.length < 5) ex.push(`${f} ${kind} ${HAND_CLASSES[h].label}: ${pfdTopNote(s, labels, r.actions)}`);
        }
      }
    }
  }
  require('node:fs').writeFileSync('/tmp/topnote.txt', JSON.stringify({ deal, notes, zero, tiny }) + '\n' + ex.join('\n'));
});
