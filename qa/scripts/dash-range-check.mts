import { parseRange, rangeToString } from '../../src/lib/hands';
for (const s of ['A2s-A5s', 'A5s-A2s', 'A2o-A4o', 'KTs+', 'aks', 'AA:2', 'AA:-1', 'AA:', 'AKs:0.5:0.9']) {
  try { console.log(JSON.stringify(s), '->', rangeToString(parseRange(s)) || '(empty)'); } catch (e) { console.log(JSON.stringify(s), 'THROWS', (e as Error).message); }
}
