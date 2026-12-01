// poker-critic: range-notation parser coverage.
import { parseRange, rangeToString, rangePercent } from '../../src/lib/hands';
const cases = [
  '22+', 'A2s+', 'KTo+', '55-88', '88-55', 'A5s-A2s', 'A2s-A5s', 'AK', 'AKs', 'AKo', 'aks', 'kto+', 'T9s', 't9s',
  'AA:0.5', 'A5o:0.5', 'QQ+:0.5', 'AK:0.25', 'A5s:50%', '[50]A5s[/50]', 'A5s:', 'A5s:1.5', 'A5s:-1',
  'KQ+', 'K9+', 'KJs-KTs', 'KTo-K7o', 'AKs+', 'JTs-54s', 'A5s - A2s', 'AhKh', 'random', '100%', 'XX', '22-AA', '99+, 22:0.5',
  'AJs+ ATo+', 'AJs+;ATo+', 'Q9s+,', 'K2s-K5s',
];
for (const c of cases) {
  try { const r = parseRange(c); console.log(JSON.stringify(c).padEnd(18), '->', rangeToString(r) || '(empty)', `(${rangePercent(r).toFixed(2)}%)`); }
  catch (e) { console.log(JSON.stringify(c).padEnd(18), '-> ERROR', (e as Error).message); }
}
// round-trip
const r = parseRange('22+, A2s+, KTo+, A5o:0.5');
console.log('roundtrip equal', JSON.stringify(parseRange(rangeToString(r))) === JSON.stringify(r));
const r2 = parseRange('A5o:0.333');
console.log('roundtrip 0.333 ->', rangeToString(r2), parseRange(rangeToString(r2))[0] , 'orig idx val');
