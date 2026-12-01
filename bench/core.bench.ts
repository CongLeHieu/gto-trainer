// Core maths benchmarks (Node, single thread, fixed seeds).
// Run: node --expose-gc node_modules/.bin/vite-node bench/core.bench.ts   (or `npm run bench`)
// Output: bench/results/core.json (consumed by bench/check.mjs).
import { rng } from '../src/lib/cards';
import { evaluate } from '../src/lib/evaluator';
import { calcEquity, Player } from '../src/lib/equity';
import { parseRange } from '../src/lib/hands';
import { loadEquityMatrix, solvePushFold, DEFAULT_ITERATIONS, EquityMatrixData } from '../src/lib/pushfold';
import {
  generatePayouts, PAYOUT_CURVES, validateSettings, serializeSettings, deserializeSettings, withFieldSize, sitePreset,
  parsePayoutTable,
} from '../src/lib/tournament';
import matrixData from '../src/lib/equity-matrix.json';
import { flush, record, retainedMB, timeMs } from './harness';

const OUT = new URL('./results/core.json', import.meta.url).pathname;

// --- Evaluator: 7-card hands/s on 200k pre-dealt random hands (seed 1) -----------------------
{
  const rand = rng(1);
  const N = 200_000;
  const hands = new Int32Array(N * 7);
  const deck = Array.from({ length: 52 }, (_, i) => i);
  for (let h = 0; h < N; h++) {
    for (let k = 0; k < 7; k++) {
      const j = k + ((rand() * (52 - k)) | 0);
      const t = deck[k];
      deck[k] = deck[j];
      deck[j] = t;
      hands[h * 7 + k] = deck[k];
    }
  }
  let sink = 0;
  const ms = timeMs(() => {
    for (let h = 0; h < N; h++) sink ^= evaluate(hands.subarray(h * 7, h * 7 + 7), 7);
  }, 7, 2);
  record({ id: 'evaluator.7card', value: (N / ms) * 1000, unit: 'ops/s', better: 'higher', note: `checksum ${sink & 0xff}` });
}

// --- Equity Monte Carlo (samples/s, seed 7) ---------------------------------------------------
{
  const S = 50_000;
  const twoWay: Player[] = [{ cards: [48, 45] }, { range: parseRange('22+, A2s+, K9s+, ATo+, KJo+') }];
  let ms = timeMs(() => calcEquity(twoWay, [], [], S, 7), 9, 2);
  record({ id: 'equity.2way.hand-vs-range', value: (S / ms) * 1000, unit: 'ops/s', better: 'higher', note: `${S} samples, ${ms.toFixed(1)} ms` });

  const wide = '22+, A2s+, K2s+, Q2s+, J2s+, T2s+, 92s+, 82s+, 72s+, 62s+, 52s+, 42s+, 32s, A2o+, K9o+';
  const sixWay: Player[] = [wide, '22+, A2s+, K9s+, ATo+', '55+, ATs+, KQs, AJo+', wide, '22+, A2s+, K9s+, ATo+', '22+, A2s+, K2s+, Q8s+, A2o+, K9o+']
    .map((t) => ({ range: parseRange(t) }));
  const S6 = 20_000;
  ms = timeMs(() => calcEquity(sixWay, [], [], S6, 7), 9, 2);
  record({ id: 'equity.6way.ranges', value: (S6 / ms) * 1000, unit: 'ops/s', better: 'higher', note: `${S6} samples, ${ms.toFixed(1)} ms` });
}

// --- Push/fold: matrix load + solve per stack -------------------------------------------------
{
  const data = matrixData as EquityMatrixData;
  record({ id: 'pushfold.matrix.load', value: timeMs(() => loadEquityMatrix(data), 5, 1), unit: 'ms', better: 'lower', note: '169x169 + blocking weights' });
  record({ id: 'pushfold.matrix.retained', value: retainedMB(() => loadEquityMatrix(data)), unit: 'MB', better: 'lower', note: 'needs --expose-gc' });
  const m = loadEquityMatrix(data);
  for (const stack of [5, 10, 20, 40]) {
    record({ id: `pushfold.solve.${stack}bb`, value: timeMs(() => solvePushFold(m, stack, DEFAULT_ITERATIONS), 3, 1), unit: 'ms', better: 'lower', note: `${DEFAULT_ITERATIONS} FP iterations` });
  }
}

// --- B-1 tournament settings: payout generation, validate, (de)serialize, paste parse --------
{
  for (const n of [10, 100, 1000, 10_000, 100_000]) {
    const places = generatePayouts(n, PAYOUT_CURVES.top20).length;
    record({ id: `payouts.generate.top20.N${n}`, value: timeMs(() => generatePayouts(n, PAYOUT_CURVES.top20), 9, 2), unit: 'ms', better: 'lower', note: `${places} places` });
  }
  for (const n of [10_000, 100_000]) {
    // Worst preset (top20 = most places) at a field size the user can type (MAX_FIELD_SIZE = 100k).
    const s = withFieldSize({ ...sitePreset('gg'), payoutPreset: 'top20' }, n);
    const json = JSON.stringify(serializeSettings(s));
    record({ id: `settings.json.size.N${n}`, value: json.length / 1024, unit: 'KB', better: 'lower', note: `${s.payouts.length} places` });
    record({ id: `settings.validate.N${n}`, value: timeMs(() => validateSettings(s), 9, 2), unit: 'ms', better: 'lower' });
    record({ id: `settings.serialize.N${n}`, value: timeMs(() => JSON.stringify(serializeSettings(s)), 9, 2), unit: 'ms', better: 'lower' });
    record({ id: `settings.deserialize.N${n}`, value: timeMs(() => deserializeSettings(json), 9, 2), unit: 'ms', better: 'lower', note: 'JSON.parse + validate (startup readLocal)' });
    // One keystroke in the custom field-size input = withFieldSize + validateSettings on the drawer render.
    record({ id: `settings.keystroke.N${n}`, value: timeMs(() => validateSettings(withFieldSize(s, n - 1)), 9, 2), unit: 'ms', better: 'lower' });
  }
  const pasted = Array.from({ length: 10_000 }, (_, i) => `${i + 1}. $${(1_000_000 / (i + 5) ** 1.2).toFixed(2)}`).join('\n');
  record({ id: 'payouts.parsePaste.10k-lines', value: timeMs(() => parsePayoutTable(pasted), 9, 2), unit: 'ms', better: 'lower', note: `${(pasted.length / 1024).toFixed(0)} KB text, per keystroke` });
}

flush(OUT);
