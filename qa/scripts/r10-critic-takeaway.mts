// The sentence "bet nhiều nhất / ít nhất" per spot with its flop counts, and bet share of paired / straight / mono against all. npx vite-node qa/scripts/r10-critic-takeaway.mts
import raw from '../../src/lib/play/flop-report.json';
import { unpackReport, byType, average, leadLine } from '../../src/lib/play/flopLookup';
import { FLOP_SPOTS } from '../../src/lib/play/spots';
for (const s of FLOP_SPOTS) for (const pot of s.pots) { const p = (raw.pots as any)[`${s.id}-${pot}`]; if (!p) continue;
  const r = unpackReport(p), i = r.lines.findIndex((l) => l.key === leadLine(s, pot)), ag = (f: number[]) => 1 - f[0], rows = byType(r, i), big = rows.filter((x) => x.n >= 4).sort((a, b) => ag(b.freq) - ag(a.freq));
  const g = (k: string) => { const x = rows.find((y) => y.key === k); return x ? `${k} ${(100 * ag(x.freq)).toFixed(0)} (n${x.n})` : ''; };
  const sd = (k: string) => { const fl = r.flops.map((f) => ag(f.freq[i])); return fl; };
  console.log(`${s.id}-${pot}`.padEnd(20), 'all', (100 * ag(average(r, i, r.flops).freq)).toFixed(0), '|', ['paired', 'unpaired', 'mono', 'two', 'rainbow', 'straight', 'dry'].map(g).join(' '), '| most', big[0].label, big[0].n, 'least', big[big.length - 1].label, big[big.length - 1].n); }
