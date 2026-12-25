// Lab flop sample ranges vs the repo's own preflop grid: BTN open (2.2x, BB ante) and BB response, 30 / 40 bb.
import { readFileSync } from 'node:fs';
import { decodeOpener } from '../../src/lib/preflopGrid.ts';
import { PREFLOP_GRID_ID } from '../../src/lib/preflopGridId.ts';
import { HAND_CLASSES, parseRange } from '../../src/lib/hands';
import { PRESETS } from '../../src/components/PostflopLab';
const n = (h: any) => h.combos.length; const tot = (f: ArrayLike<number>) => HAND_CLASSES.reduce((t, h) => t + n(h) * f[h.index], 0);
const oop = parseRange(PRESETS.flop.oop), ip = parseRange(PRESETS.flop.ip);
console.log('preset BTN', tot(ip), (tot(ip) / 13.26).toFixed(1) + '%', 'BB flat', tot(oop), (tot(oop) / 13.26).toFixed(1) + '%');
for (const s of [30, 40]) {
  const d = decodeOpener(JSON.parse(readFileSync(`public/preflop/${PREFLOP_GRID_ID}/pf-bb1-ring-o2.2-s${s}.json`, 'utf8')), 6); const j = 8;
  const raise = d.profile.open[1], a = d.actions.vsRaise[j]!; const call = d.profile.vsRaise[j]![a.indexOf('call')];
  console.log(`\n${s}bb grid: BTN raise ${(tot(raise) / 13.26).toFixed(1)}% jam ${(tot(d.profile.open[2]) / 13.26).toFixed(1)}% | BB`, a.map((x, i) => `${x} ${(tot(d.profile.vsRaise[j]![i]) / 13.26).toFixed(1)}%`).join(' '));
  const diff = (f: ArrayLike<number>, p: ArrayLike<number>) => ['missing', 'extra'].map((w) => w + ': ' + HAND_CLASSES.filter((h) => w === 'missing' ? f[h.index] > 0.6 && p[h.index] === 0 : f[h.index] < 0.3 && p[h.index] > 0).map((h) => h.label + ' ' + Math.round(100 * f[h.index])).join(', ')).join('\n   ');
  console.log(' BTN ', diff(raise, ip)); console.log(' BB call ', diff(call, oop));
}
