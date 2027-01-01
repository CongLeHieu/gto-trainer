// Summary of the shipped flops for "Tra cứu → Sau flop": src/lib/play/flop-report.json (lib/play/flopLookup.ts). Seconds; run after every
// `npm run build:flops` (tests/flop-lookup.test.ts compares it with the files).  node node_modules/vite-node/dist/cli.mjs scripts/flop-report.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { flopReport, lacks, type PackedReport, packReport, reportKey } from '../src/lib/play/flopLookup';
import { decodeFlop, flopFileName } from '../src/lib/play/flopSet';
import { FLOP_SET_ID } from '../src/lib/play/flopSetId';
import { bbSeat, FLOP_SPOTS, flopsOf } from '../src/lib/play/spots';
import { inPosition } from '../src/lib/preflop';
import { SAME_SUITS } from '../src/lib/postflop/postflop';

const root = fileURLToPath(new URL('..', import.meta.url)), pots: Record<string, PackedReport> = {};
for (const spot of FLOP_SPOTS) for (const pot of spot.pots) {
  const all = [];
  try {
    for (let i = 0; i < flopsOf(pot); i++) all.push(decodeFlop(JSON.parse(readFileSync(`${root}/public/flops/${FLOP_SET_ID}/${flopFileName(spot, pot, i)}.json`, 'utf8')), SAME_SUITS));
  } catch (e) { if (!process.argv.includes('--partial')) throw e; console.log('skipped', reportKey(spot, pot)); continue; }
  const rows = all.map(flopReport), { lines } = rows[0];
  for (const r of rows) if (JSON.stringify(r.lines) !== JSON.stringify(lines)) throw new Error(`${reportKey(spot, pot)}: flops with different trees`);
  pots[reportKey(spot, pot)] = packReport({ pot: all[0].pot, stack: all[0].stack, lines, flops: rows.map((r) => r.flop), bbLacks: lacks(all[0].sol, inPosition(spot.players ?? 9, spot.opener, bbSeat(spot)) ? 1 : 0) });
}
writeFileSync(`${root}/src/lib/play/flop-report.json`, `${JSON.stringify({ id: FLOP_SET_ID, pots })}\n`);
console.log(Object.entries(pots).map(([k, [, , lines, f]]) => `${k}: ${f.length} flops, ${lines.map((l) => l[0] || 'root').join(' | ')}`).join('\n'));
