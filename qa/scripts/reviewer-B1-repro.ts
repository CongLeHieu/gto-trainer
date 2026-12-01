// Reviewer B-1 repros. Run: npx tsx qa/scripts/reviewer-B1-repro.ts
import { parsePayoutTable, deserializeSettings, defaultSettings, serializeSettings, withEventType, withPayoutPreset, validateSettings, withFieldSize } from '../../src/lib/tournament';

console.log('R: $1,234,567 multi-line ->', JSON.stringify(parsePayoutTable('1. $1,234,567\n2. $800,000\n3. $500,000')));
console.log('R: single line 1,000 500 250 ->', JSON.stringify(parsePayoutTable('1,000 500 250')));

const proto = { ...defaultSettings(), payoutPreset: 'toString' as any };
const d = deserializeSettings(serializeSettings(proto));
console.log('R: payoutPreset "toString" accepted by deserialize ->', d !== null);
if (d) console.log('   withFieldSize(500).payouts.length ->', withFieldSize(d, 500).payouts.length, validateSettings(withFieldSize(d, 500)));

let s = withEventType(defaultSettings(), 'satellite');
console.log('R: satellite ok ->', validateSettings(s));
s = withPayoutPreset(s, 'custom');
console.log('R: satellite + custom payouts ->', validateSettings(s), 'seats=', s.seats);

// Clearing the satellite "Số ghế" input -> valueAsNumber = NaN
try {
  const sat = withEventType(defaultSettings(), 'satellite');
  withPayoutPreset(sat, 'satellite', NaN);
  console.log('R: seats NaN -> no throw');
} catch (e) { console.log('R: seats NaN -> THROWS', (e as Error).name, (e as Error).message); }
try {
  const sat = withEventType(defaultSettings(), 'satellite');
  const r = withPayoutPreset(sat, 'satellite', 1e9);
  console.log('R: seats 1e9 -> payouts', r.payouts.length);
} catch (e) { console.log('R: seats 1e9 -> THROWS', (e as Error).message); }
