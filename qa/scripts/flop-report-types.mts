// Prints the averages of Tra cứu > Sau flop by type of board. npx vite-node qa/scripts/flop-report-types.mts
import raw from '../../src/lib/play/flop-report.json';
import { unpackReport, byType, average } from '../../src/lib/play/flopLookup';
import { cardToString } from '../../src/lib/cards';
const only = process.argv[2];
for (const [k, p] of Object.entries(raw.pots as any)) {
  if (only && !k.startsWith(only)) continue;
  const r = unpackReport(p as any);
  console.log('\n##', k, 'pot', r.pot, 'stack', r.stack, 'n', r.flops.length);
  r.lines.forEach((l, i) => {
    const a = average(r, i, r.flops);
    console.log(' line', l.key || '(root)', 'pl', l.player, l.acts.map((x) => x.kind + (x.share || '')).join(' '), a.freq.map((x) => (100 * x).toFixed(0)).join('/'), 'eq', a.equity.toFixed(3));
    if (only) for (const t of byType(r, i)) console.log('    ', t.key.padEnd(9), t.n, t.freq.map((x) => (100 * x).toFixed(0)).join('/'), 'eq', t.equity.toFixed(3));
    if (only && l.key === 'check') for (const f of r.flops) console.log('       ', f.flop.map(cardToString).join(' '), f.freq[i].join(' '), 'eqIP', (1 - f.equity).toFixed(3));
  });
}
