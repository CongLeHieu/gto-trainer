import { writeFileSync } from 'node:fs';
import { shippedTieMatrix } from '../../tests/helpers';
import { solvePreflopOpener, PreflopGame } from '../../src/lib/preflop';
import { preflopEquities } from '../../src/lib/preflopStudy';
const m = shippedTieMatrix();
const cases: [PreflopGame, number, any][] = [
  [{ n: 8, stackBb: 25, ante: { type: 'bb', amount: 1 }, openBb: 2 }, 5, {}],
  [{ n: 2, stackBb: 40, ante: { type: 'bb', amount: 1 }, openBb: 2 }, 0, {}],
  [{ n: 9, stackBb: 19, ante: { type: 'classic', amount: 0.5 }, openBb: 2 }, 0, {}],
  [{ n: 6, stackBb: 60, ante: { type: 'none', amount: 0 }, openBb: 2.5, flats: 'all' }, 2, { maxIterations: 200 }],
  [{ n: 8, stackBb: 15, ante: { type: 'bb', amount: 1 }, openBb: 2, allowRaise: false }, 2, { target: 0.0002 }],
  [{ n: 6, stackBb: 12, ante: { type: 'classic', amount: 0.2 }, openBb: 2.2 }, 4, {}],
];
const ser = (x: any): any => x instanceof Float64Array ? Array.from(x) : Array.isArray(x) ? x.map(ser) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, ser(v)])) : x;
const out = cases.map(([g, k, o]) => { const r = solvePreflopOpener(m, g, k, o); return { r: ser(r), eq: preflopEquities(m, r) }; });
writeFileSync(process.argv[2], JSON.stringify(out));
console.log('ok', out.map((o) => o.r.iterations + ':' + o.r.exploitability).join(' '));
