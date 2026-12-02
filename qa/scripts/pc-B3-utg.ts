// poker-critic B-3: list the UTG / BTN / SB shove ranges (9-max 10bb, classic 12.5% ante, chipEV).
import { loadEquityMatrix } from '../../src/lib/pushfold';
import data from '../../src/lib/equity-matrix.json';
import { HAND_CLASSES } from '../../src/lib/hands';
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
const m = loadEquityMatrix(data as any);
const r = solveMultiPushFold(m, { stacks: Array(9).fill(10), ante: { type: 'classic', amount: 0.125 }, mode: 'chipEV' });
for (const k of [0, 6]) console.log(r.labels[k], HAND_CLASSES.map((h, i) => [h.label, r.push[k][i]] as const).filter(([, p]) => p > 0.02).map(([l, p]) => (p > 0.98 ? l : `${l}:${p.toFixed(2)}`)).join(' '));
console.log('BB vs SB call', HAND_CLASSES.map((h, i) => [h.label, r.call[7][8][i]] as const).filter(([, p]) => p < 0.98 && p > 0.02).map(([l, p]) => `${l}:${p.toFixed(2)}`).join(' '));
