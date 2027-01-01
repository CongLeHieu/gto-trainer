// Ranges of chosen "Stack lệch" nodes at chosen stacks (8-max, 1bb BB ante, 2bb open). npx vite-node qa/scripts/poker-uneven-nodes.mts <opener> "<stacks UTG..BB>" <kind:hero[:responder]> ...
import { HAND_CLASSES } from '../../src/lib/hands';
import { usableReport, actionLabels } from '../../src/lib/drillPreflop';
import { preflopGameFromSettings, summaryText, preflopReport, nodeSolution } from '../../src/lib/preflopStudy';
import { preflopService } from '../../src/lib/preflopService';
import { sitePreset, withFieldSize, withStage } from '../../src/lib/tournament';
import { preflopIcmGame } from '../../src/lib/preflopIcm';
import { unevenSettings } from '../../src/lib/unevenStacks';
import { shippedTieMatrix } from '../../tests/helpers';
const [op, st, ...nodes] = process.argv.slice(2), stage = process.env.STAGE;
const svc = preflopService({ m: shippedTieMatrix(), fetchFile: async () => { throw new Error('no'); } });
const t = unevenSettings(withStage(withFieldSize(sitePreset('gg'), 1000), (stage ?? 'mid') as 'mid'), st.split(' ').map(Number)), g = preflopGameFromSettings(t, 0, true);
let res; if (stage) { const i = preflopIcmGame(t, 0, true); if ('reason' in i) throw i.reason; res = await svc.getIcm(g, +op, i.game, undefined, true); } else res = await svc.get(g, +op);
console.log('##', stage ?? 'chipEV', 'opener', op, st);
for (const x of nodes) { const [kind, hero, resp] = x.split(':'), node = { kind, hero: +hero, opener: +op, ...(resp ? { responder: +resp } : {}) } as never;
  if (!nodeSolution(res, node)) { console.log(x, 'not in tree'); continue; }
  const r = preflopReport(res, node, res.equities); console.log(x, usableReport(res, node, res.equities) ? '' : '(not asked)', summaryText(r));
  actionLabels(r).forEach((l, a) => { if (r.actions[a] !== 'fold') console.log('   ', l, HAND_CLASSES.filter((c) => r.freq[a][c.index] >= .5).map((c) => c.label).join(' ').slice(0, 520)); }); }
