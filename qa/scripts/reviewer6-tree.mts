// Does the flop solved during play fit the solver's cap at every stack to pot? npx vite-node qa/scripts/reviewer6-tree.mts
import { liveFlop } from '../../src/lib/play/tableHand';
import { newEngine } from '../../tests/playHelpers';
const r = new Float64Array(1326).fill(1), pot = 3;
for (const lead of [true, false]) for (const x of [0.3, 0.6, 1, 1.5, 2, 2.4, 2.6, 3, 4, 5, 6, 7.9, 12, 30]) {
  try { const s = newEngine().create(liveFlop({ board: [0, 21, 42], pot, stack: x * pot, ranges: [r, r] }, lead)); console.log(lead ? 'lead' : 'no lead', 'stack', x, 'pots: entries', (s.entries() / 1e6).toFixed(0) + 'M'); }
  catch (e) { console.log(lead ? 'lead' : 'no lead', 'stack', x, 'pots: ERR', (e as Error).message); }
}
