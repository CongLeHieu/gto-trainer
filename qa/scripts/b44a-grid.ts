// poker-critic B-44a: BB defence (call + 3-bet + jam) vs each opener in the shipped grid, 8-max BB ante 1bb, open 2bb.
import { readFileSync } from 'node:fs';
import { decodeOpener, evaluateDecoded, preflopGridRef } from '../../src/lib/preflopGrid';
import { HAND_CLASSES } from '../../src/lib/hands';
import { loadEquityMatrix } from '../../src/lib/pushfold';
import { withTies } from '../../src/lib/pushfoldMulti';
import matrixData from '../../src/lib/equity-matrix.json';
import tieData from '../../src/lib/equity-ties.json';
const m = withTies(loadEquityMatrix(matrixData as any), tieData as any);
const C = HAND_CLASSES.map((h) => h.combos.length);
const p = (f: ArrayLike<number>) => { let a = 0; for (let i = 0; i < 169; i++) a += C[i] * f[i]; return 100 * a / 1326; };
const dir = '/home/user/gto-trainer/public/preflop/' + process.argv[2];
const n = 8;
for (const S of [15, 20, 25]) {
  const out: string[] = [];
  for (let k = 0; k < n - 1; k++) {
    const g = { n, stackBb: S, ante: { type: 'bb' as const, amount: 1 }, openBb: 2 };
    const ref = preflopGridRef(g, k)!;
    const file = JSON.parse(readFileSync(`${dir}/${ref.file}.json`, 'utf8'));
    const d = decodeOpener(file, ref.kFile);
    const r = evaluateDecoded(m as any, d);
    const bb = r.vsRaise[r.n - 1]!;
    out.push(`${r.labels[r.k]} rfi ${(p(r.open.freq[1]) + p(r.open.freq[2] ?? [])).toFixed(1)} bbdef ${(100 - p(bb.freq[0])).toFixed(1)}`);
  }
  console.log(S, out.join(' | '));
}
