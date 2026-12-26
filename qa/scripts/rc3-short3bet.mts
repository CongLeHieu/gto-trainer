// A short all-in behind a 3-bet or a called open: does "call" cost the price or the whole stack? Compares EVs in the solved tree. npx vite-node qa/scripts/rc3-short3bet.mts
import { solvePreflopOpener, tableDepth, preflopSizes } from '../../src/lib/preflop';
import { HAND_CLASSES } from '../../src/lib/hands';
import { shippedTieMatrix } from '../../tests/helpers';
const m = shippedTieMatrix(), hs = ['AA', 'QQ', 'AKs', 'AQs', '77', 'KQs', 'A5s', '87s', '72o'].map((l) => HAND_CLASSES.findIndex((c) => c.label === l));
const st = [60, 60, 60, 60, 60, 4], g: any = { n: 6, stackBb: tableDepth(st), stacks: st, ante: { type: 'bb', amount: 1 }, openBb: 2 };
const r: any = solvePreflopOpener(m, g, 2); console.log('CO opens 60bb, BB 4bb; sizes', JSON.stringify(preflopSizes(g, 2)));
const p = (n: string, d: any) => d && console.log(n, d.actions.join('/'), hs.map((h) => `${HAND_CLASSES[h].label} ${d.actions.map((_: any, i: number) => `${(100 * d.freq[i][h]).toFixed(0)}%:${(d.ev[i][h] - d.ev[0][h]).toFixed(1)}`).join(' ')}`).join(' | '));
p('BB vs CO open + BTN 3-bet', r.calls.cold3bet[3][5]); p('CO after BTN 3-bet, BB all-in 3 more', r.calls.vsCold4bet[3][5]); p('BTN when CO folds', r.calls.threeBetVsCold[3][5]); p('BTN when CO calls', r.calls.threeBetVsBoth[3][5]);
p('CO vs BTN 3-bet after BB fold', r.vs3bet[3]); p('CO after BTN call + BB all-in', r.calls.vsSqueezeJam[3][5]); p('BTN after CO called BB all-in', r.calls.callVsJamCalled[3][5]);
