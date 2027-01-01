// the rank cache of deal(): same scores as evaluate for every combo on random boards
import { evaluate } from '../../src/lib/evaluator'; import { rng } from '../../src/lib/cards';
const rand = rng(3); let bad = 0, n = 0, cached = 0; const fl = [0, 0, 0, 0, 0, 0];
for (let t = 0; t < 4000; t++) { const B = new Set<number>(), want = t % 3; while (B.size < 5) { const c = Math.floor(rand() * 52); if (want && B.size < 2 + want && (c & 3) !== 1) continue; B.add(c); }
  const bd = [...B], suits = [0, 0, 0, 0]; bd.forEach((c) => suits[c & 3]++); const flush = suits.findIndex((x) => x > 2), need = flush < 0 ? 9 : 5 - suits[flush], by = new Int32Array(169).fill(-1); fl[Math.max(...suits)]++;
  for (let a = 0; a < 52; a++) for (let b = 0; b < 52; b++) { if (a === b || B.has(a) || B.has(b) || rand() > .5) continue; const key = (a >> 2) * 13 + (b >> 2), full = evaluate([a, b, ...bd]); let s;
    if ((+((a & 3) === flush)) + (+((b & 3) === flush)) >= need) s = full; else { s = by[key] < 0 ? (by[key] = full) : by[key]; cached++; } n++; if (s !== full) bad++; } }
console.log(`hands ${n}, by ranks ${cached}, wrong ${bad}; most cards of a suit on board 2/3/4/5: ${fl.slice(2)}`);
