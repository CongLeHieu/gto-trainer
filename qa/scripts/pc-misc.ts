// poker-critic: boundary-hand flips due to matrix noise + trainer spot difficulty distribution.
import { buildEquityMatrix, solvePushFold } from '../../src/lib/pushfold';
import { HAND_CLASSES } from '../../src/lib/hands';
import { RFI_RANGES, POSITIONS } from '../../src/lib/presets';
const ui = buildEquityMatrix(400), hi = buildEquityMatrix(4000, undefined, 999);
for (const S of [5, 10, 15, 20]) {
  const a = solvePushFold(ui, S, 500), b = solvePushFold(hi, S, 5000);
  const flips = (x: number[], y: number[]) => HAND_CLASSES.filter((h) => Math.abs(x[h.index] - y[h.index]) >= 0.5).map((h) => `${h.label}(${x[h.index]}->${y[h.index]})`);
  console.log(`S=${S} push flips UI vs accurate:`, flips(a.push, b.push).join(' ') || 'none', '| call flips:', flips(a.call, b.call).join(' ') || 'none');
  const frac = HAND_CLASSES.filter((h) => a.push[h.index] > 0.05 && a.push[h.index] < 0.95).map((h) => `${h.label}:${a.push[h.index]}`);
  console.log(`   UI fractional push cells: ${frac.join(' ')}`);
}
for (const p of POSITIONS) {
  let pure0 = 0, pure1 = 0, mixed = 0;
  for (const h of HAND_CLASSES) { const f = RFI_RANGES[p][h.index], c = h.combos.length; if (f === 0) pure0 += c; else if (f === 1) pure1 += c; else mixed += c; }
  console.log(`${p}: dealt spots pure fold ${(pure0 / 13.26).toFixed(1)}%, pure raise ${(pure1 / 13.26).toFixed(1)}%, mixed (any answer counts correct) ${(mixed / 13.26).toFixed(1)}%`);
}
