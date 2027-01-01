// "Stack lệch": BB 14bb vs a CO open at GTO Wizard's stacks: what calling costs with hands GTO Wizard calls and we fold. npx vite-node qa/scripts/poker-uneven-bb.mts
import { HAND_CLASSES } from '../../src/lib/hands';
import { dealable, pfLosses } from '../../src/lib/drillPreflop';
import { preflopGameFromSettings, preflopReport, summaryText } from '../../src/lib/preflopStudy';
import { preflopService } from '../../src/lib/preflopService';
import { sitePreset, withFieldSize } from '../../src/lib/tournament';
import { unevenSettings } from '../../src/lib/unevenStacks';
import { shippedTieMatrix } from '../../tests/helpers';
const svc = preflopService({ m: shippedTieMatrix(), fetchFile: async () => { throw new Error(''); } });
const g = preflopGameFromSettings(unevenSettings(withFieldSize(sitePreset('gg'), 1000), [26, 34, 42, 30, 36, 10, 17.5, 14]), 0, true), res = await svc.get(g, 4);
console.log('CO open:', summaryText(preflopReport(res, { kind: 'rfi', hero: 4, opener: 4 } as never, res.equities)));
const r = preflopReport(res, { kind: 'vsRaise', hero: 7, opener: 4 } as never, res.equities), c = r.actions.indexOf('call'); console.log('BB:', summaryText(r)); let over = 0, all = 0;
console.log('K4o K3o K2o Q4o Q3o Q2o J6s J5o 97o 86o 76o 75o 65o 64o 54o 53o 43o 72s 62s 52s 43s 42s 32s'.split(' ').map((l) => { const h = HAND_CLASSES.findIndex((x) => x.label === l), x = pfLosses(r, h).loss[c], n = HAND_CLASSES[h].combos.length; if (r.actions[r.best[h]] === 'fold' && dealable(r, h)) { all += n; if (x >= .1) over += n; } return `${l}:${r.actions[r.best[h]]} call loses ${x.toFixed(2)}`; }).join(' | '), '\nfolded by us, called by GTOW (of these hands):', all, 'combos, call loses >= 0.1bb:', over);
