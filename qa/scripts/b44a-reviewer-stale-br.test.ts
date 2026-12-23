// QA B-44a reviewer: publishBestResponses fills vs-5-bet rows, then vs-3-bet rows from counterfactual values computed
// BEFORE the vs-5-bet fill. Is the published vs-3-bet action of a filled row the argmax of its (final) conditional EVs?
import { it } from 'vitest';
import { solvePreflopOpener, PreflopGame, PREFLOP_REACH_EPS } from '../../src/lib/preflop';
import { HAND_CLASSES } from '../../src/lib/hands';
import { m, NO_ANTE } from '../../tests/helpers';

it('vs3bet filled rows vs final EVs', () => {
  const cases: [number, number, number][] = [[6, 60, 0], [6, 60, 2], [6, 60, 3], [6, 50, 1], [9, 60, 0], [6, 45, 3]];
  for (const [n, S, k] of cases) {
    const g: PreflopGame = { n, stackBb: S, ante: { type: 'bb', amount: 1 } as any, openBb: 2.2 };
    const r = solvePreflopOpener(m, g, k);
    const raise = r.open.freq[1];
    let bad = 0, filled = 0; const ex: string[] = [];
    for (let j = k + 1; j < n; j++) {
      const v3 = r.vs3bet[j]; if (!v3 || !v3.actions.includes('raise')) continue;
      for (let h = 0; h < 169; h++) {
        if (!(raise[h] < PREFLOP_REACH_EPS)) continue;
        filled++;
        const pub = v3.freq.findIndex((f) => f[h] === 1);
        let bi = 0; for (let i = 1; i < v3.actions.length; i++) if (v3.ev[i][h] > v3.ev[bi][h]) bi = i;
        if (pub !== bi && v3.ev[bi][h] - v3.ev[pub][h] > 1e-9) {
          bad++;
          if (ex.length < 6) ex.push(`${r.labels[j]} ${HAND_CLASSES[h].label}: pub ${v3.actions[pub]} ${v3.ev[pub][h].toFixed(3)} best ${v3.actions[bi]} ${v3.ev[bi][h].toFixed(3)}`);
        }
      }
    }
    console.log(`n=${n} S=${S} k=${k} (${r.labels[k]}) expl=${r.exploitability.toFixed(4)} filledRows=${filled} nonBR=${bad}`, ex.join(' | '));
  }
}, 600000);
