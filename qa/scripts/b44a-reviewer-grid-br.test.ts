// QA B-44a reviewer: on the SHIPPED grid (decodeOpener + evaluateDecoded), the unstored vs-3-bet rows (classes the
// opener never raises) are filled with "the best response" from counterfactual values computed while the unstored
// vs-5-bet rows were still all-zero. Is the published vs-3-bet action the argmax of the final conditional EVs?
import { it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { decodeOpener, evaluateDecoded } from '../../src/lib/preflopGrid';
import { HAND_CLASSES } from '../../src/lib/hands';
import { m } from '../../tests/helpers';
import { PREFLOP_GRID_ID } from '../../src/lib/preflopGridId';

// fixer B-44a: the shipped grid id (the grid was regenerated after the P-1 fix).
const dir = new URL(`../../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
it('grid vs3bet fill', () => {
  const files = readdirSync(dir).filter((f) => /-s(40|50|60)\.json$/.test(f) && true);
  let tot = 0, bad = 0;
  for (const f of files) {
    const file = JSON.parse(readFileSync(new URL(f, dir), 'utf8'));
    for (const o of file.openers) {
      const d = decodeOpener(file, o.k);
      const r = evaluateDecoded(m, d);
      for (let j = r.k + 1; j < r.n; j++) {
        const v3 = r.vs3bet[j]; if (!v3 || !v3.actions.includes('raise')) continue;
        const mask = d.unreached.vs3bet[j];
        for (let h = 0; h < 169; h++) {
          if (!mask?.[h]) continue;
          tot++;
          const pub = v3.freq.findIndex((x) => x[h] === 1);
          let bi = 0; for (let i = 1; i < v3.actions.length; i++) if (v3.ev[i][h] > v3.ev[bi][h]) bi = i;
          if (pub !== bi && v3.ev[bi][h] - v3.ev[pub][h] > 1e-6) {
            bad++;
            if (bad <= 3) console.log(`${f} k=${r.labels[r.k]} vs ${r.labels[j]} ${HAND_CLASSES[h].label}: published ${v3.actions[pub]} ${v3.ev[pub][h].toFixed(3)}bb, best ${v3.actions[bi]} ${v3.ev[bi][h].toFixed(3)}bb`);
          }
        }
      }
    }
  }
  console.log(`files=${files.length} unstoredRows=${tot} nonBestResponse=${bad}`);
}, 600000);
