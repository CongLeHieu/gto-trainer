// poker-critic B-44a: SB open-jam share of RFI vs stack, for several commitSpr values.
import { solvePreflopOpener, PreflopGame } from '../../src/lib/preflop';
import { HAND_CLASSES } from '../../src/lib/hands';
import { loadEquityMatrix } from '../../src/lib/pushfold';
import { withTies } from '../../src/lib/pushfoldMulti';
import matrixData from '../../src/lib/equity-matrix.json';
import tieData from '../../src/lib/equity-ties.json';
const m = withTies(loadEquityMatrix(matrixData as any), tieData as any);
const C = HAND_CLASSES.map((h) => h.combos.length);
const p = (f: ArrayLike<number>) => { let a = 0; for (let i = 0; i < 169; i++) a += C[i] * f[i]; return 100 * a / 1326; };
const n = +(process.argv[2] ?? 8), k = +(process.argv[3] ?? 6);
for (const cs of process.argv.slice(4).map(Number)) {
  const row: string[] = [];
  for (const S of (process.env.STACKS ?? "15,18,20,22,24,25,27,30,35,40").split(",").map(Number)) {
    const g: PreflopGame = { n, stackBb: S, ante: { type: 'bb', amount: 1 }, openBb: 2, realization: { commitSpr: cs } };
    const r = solvePreflopOpener(m as any, g, k);
    const raise = p(r.open.freq[1]), jam = p(r.open.freq[2]);
    const bb = r.vsRaise[n - 1]!; const def = 100 - p(bb.freq[0]);
    row.push(`${S}:${(raise + jam).toFixed(0)}/${(100 * jam / (raise + jam)).toFixed(0)}%j/bbdef${def.toFixed(0)}`);
  }
  console.log(`commitSpr ${cs} opener ${k}: ${row.join('  ')}`);
}
