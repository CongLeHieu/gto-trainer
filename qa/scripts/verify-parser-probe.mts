// One-off probe of parser/serializer quirks (round-1 verify). Run: npx vite-node qa/scripts/verify-parser-probe.mts
import { parseRange, rangeToString, HAND_BY_LABEL } from '../../src/lib/hands';
const AA = HAND_BY_LABEL.get('AA')!.index;
for (const s of ['AA:0x1', 'AA:1e0', 'AA:+0.5', 'AA:.5', 'AA:-0', 'AA:0b1', 'AKs-AAs', 'AA-', ',,;', 'AKs+', 'A5s-A5s', 'AA:0.004', 'AA:0.9995', 'AA:50%%', 'QQ+:50%']) {
  try { const r = parseRange(s); console.log(JSON.stringify(s), '->', JSON.stringify(rangeToString(r)), 'AA=', r[AA], 'reparse=', JSON.stringify(rangeToString(parseRange(rangeToString(r))))); }
  catch (e) { console.log(JSON.stringify(s), 'THROWS', (e as Error).message); }
}
