// Reviewer round-1 repro script. Run: npx vite-node qa/scripts/reviewer-repro.ts
import { parseCards } from '../../src/lib/cards';
import { evaluate } from '../../src/lib/evaluator';
import { parseRange, rangePercent, rangeToString, HAND_BY_LABEL } from '../../src/lib/hands';
import { calcEquity } from '../../src/lib/equity';
import { rng } from '../../src/lib/cards';

const tryParse = (s: string) => { try { const r = parseRange(s); return `ok ${rangePercent(r).toFixed(2)}% -> "${rangeToString(r)}"`; } catch (e) { return 'THROWS: ' + (e as Error).message; } };
console.log('--- parseRange dash ranges');
for (const s of ['ATs-A6s', 'A6s-ATs', 'ats-a6s', 'KQo-K9o', 'AJo-A9o', '55-88', 'A5s', 'A2s+']) console.log(s.padEnd(10), tryParse(s));
console.log('--- parseRange frequencies');
for (const s of ['AA:5', 'AA:-1', 'AA:', 'AA:Infinity', 'AA:1e9']) console.log(s.padEnd(12), tryParse(s));

console.log('--- equity with out-of-range weight');
try { const r = calcEquity([{ range: parseRange('AA:Infinity, KK') }, { cards: parseCards('QsQh') as any }], [], [], 2000, 1); console.log('equity', r.equity, 'samples', r.samples); } catch (e) { console.log('THROWS', (e as Error).message); }

console.log('--- equity impossible deal timing');
let t = performance.now();
try { calcEquity([{ cards: parseCards('AsAh') as any }, { cards: parseCards('AsKd') as any }], [], [], 100000, 1); } catch (e) { console.log('throws', (e as Error).message); }
console.log('ms', (performance.now() - t).toFixed(0));
t = performance.now();
try { calcEquity([{ range: parseRange('AA') }, { range: parseRange('AA') }, { range: parseRange('AA') }], [], [], 100000, 1); } catch (e) { console.log('throws', (e as Error).message); }
console.log('ms (3x AA)', (performance.now() - t).toFixed(0));

console.log('--- evaluator: 7-card vs best 5-of-7, random');
const rand = rng(7);
let mismatches = 0;
for (let n = 0; n < 200000; n++) {
  const deck = Array.from({ length: 52 }, (_, i) => i);
  for (let i = 0; i < 7; i++) { const j = i + ((rand() * (52 - i)) | 0); [deck[i], deck[j]] = [deck[j], deck[i]]; }
  const h = deck.slice(0, 7);
  let best = -1;
  for (let a = 0; a < 7; a++) for (let b = a + 1; b < 7; b++) {
    const five = h.filter((_, k) => k !== a && k !== b);
    best = Math.max(best, evaluate(five));
  }
  if (best !== evaluate(h)) { if (mismatches++ < 3) console.log('mismatch', h, best, evaluate(h)); }
}
console.log('mismatches', mismatches);
