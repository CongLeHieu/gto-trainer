// poker-critic P3-1a: list the hands per action at a node (shipped solver or prototype with a realization override).
// usage: vite-node qa/scripts/pc-P3-hands.ts <stack> <opener k> <responder j> [realization json] [proto|ship] [n] [ante json]
import { HAND_CLASSES } from '../../src/lib/hands';
import { loadEquityMatrix, EquityMatrixData } from '../../src/lib/pushfold';
import { withTies, TieMatrixData } from '../../src/lib/pushfoldMulti';
import * as ship from '../../src/lib/preflop';
import * as proto from './pc-P3-proto-preflop';
import matrixData from '../../src/lib/equity-matrix.json';
import tieData from '../../src/lib/equity-ties.json';
const m = withTies(loadEquityMatrix(matrixData as EquityMatrixData), tieData as TieMatrixData);
const [S, k, j] = process.argv.slice(2, 5).map(Number);
const rz = JSON.parse(process.argv[5] ?? '{}');
const lib = process.argv[6] === 'proto' ? proto : ship;
const n = Number(process.argv[7] ?? 8);
const ante = JSON.parse(process.argv[8] ?? '{"type":"bb","amount":1}');
const r = lib.solvePreflopOpener(m, { n, stackBb: S, ante, openBb: 2, realization: rz }, k);
const node = j < 0 ? r.open : r.vsRaise[j]!;
console.log(`${S}bb ${r.labels[k]} open${j >= 0 ? ' -> ' + r.labels[j] : ''} conv ${r.converged} expl ${r.exploitability.toFixed(4)} it ${r.iterations}`);
node.actions.forEach((a, i) => {
  const hs = HAND_CLASSES.filter((h) => node.freq[i][h.index] >= 0.05).map((h) => `${h.label}${node.freq[i][h.index] < 0.95 ? ':' + node.freq[i][h.index].toFixed(2) : ''}`);
  console.log(`  ${a} ${node.sizes[i] || ''}: ${hs.length > 90 ? hs.length + ' classes' : hs.join(' ')}`);
});
