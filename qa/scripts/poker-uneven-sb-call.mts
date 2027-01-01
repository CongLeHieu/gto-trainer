// "Stack lệch": what folding costs with the SB's weakest calls (11bb vs a CO open, GTO Wizard's stacks), and how often a PKO question is one with an uncounted bounty. npx vite-node qa/scripts/poker-uneven-sb-call.mts
import { rng } from '../../src/lib/cards';
import { HAND_CLASSES } from '../../src/lib/hands';
import { dealable, pfLosses } from '../../src/lib/drillPreflop';
import { isCallVsJam, preflopGameFromSettings, preflopReport } from '../../src/lib/preflopStudy';
import { preflopService } from '../../src/lib/preflopService';
import { sitePreset, withEventType, withFieldSize, withStage } from '../../src/lib/tournament';
import { bountyOpen, drawUneven, pickUneven, unevenConfig, unevenSettings, unevenUnits } from '../../src/lib/unevenStacks';
import { shippedTieMatrix } from '../../tests/helpers';
const s = withStage(withFieldSize(sitePreset('gg'), 1000), 'mid'), svc = preflopService({ m: shippedTieMatrix(), fetchFile: async () => { throw new Error(''); } });
const g = preflopGameFromSettings(unevenSettings(s, [40, 30, 30, 35, 41, 23, 11, 34]), 0, true), res = await svc.get(g, 4), r = preflopReport(res, { kind: 'vsRaise', hero: 6, opener: 4 } as never, res.equities), f = r.actions.indexOf('fold');
let loose = 0, over = 0; const gtowFold = 'Q4s Q3s Q2s J6s J5s J4s T6s Q9o J9o T9o K8o Q8o J8o K7o Q7o K6o K5o K4o K3o K2o'.split(' ');
console.log('SB 11bb vs CO:', r.summary.map((x) => `${x.action} ${x.pct.toFixed(1)}`).join(' '));
console.log(gtowFold.map((l) => { const h = HAND_CLASSES.findIndex((c) => c.label === l), x = pfLosses(r, h).loss[f]; if (r.actions[r.best[h]] === 'call') { loose += HAND_CLASSES[h].combos.length; if (x >= .1) over += HAND_CLASSES[h].combos.length; } return `${l}:${r.actions[r.best[h]]}${dealable(r, h) ? '' : '(not dealt)'} fold loses ${x.toFixed(2)}`; }).join(' | '), '\ncombos called by us and folded by GTOW', loose, 'of these fold costs >=0.1bb', over);
const p = withEventType(s, 'pko'), q = rng(9); const c: Record<string, number[]> = {}; 
for (let i = 0; i < 3000; i++) { const t = drawUneven(p, q), G = preflopGameFromSettings(t, 0, true), u = pickUneven(unevenUnits(t, unevenConfig('chipEV').kinds, false), q); if (!u) continue; const st = G.stacks!, k = u.node.kind, cov = (x: number) => st[u.node.hero] >= st[x]; (c[k] ??= [0, 0]); c[k][1]++; if (!isCallVsJam(k) && bountyOpen({ node: u.node, labels: st.map(String) } as never, cov, st.map(() => 1))) c[k][0]++; }
console.log('PKO questions with an uncounted bounty [open, all] by kind', JSON.stringify(c));
