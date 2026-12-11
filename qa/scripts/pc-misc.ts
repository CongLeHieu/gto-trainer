// poker-critic: boundary-hand flips due to matrix noise (the RFI preset part was removed with the presets, B-67).
import { buildEquityMatrix, solvePushFold } from '../../src/lib/pushfold';
import { HAND_CLASSES } from '../../src/lib/hands';
const ui = buildEquityMatrix(400), hi = buildEquityMatrix(4000, 999);
for (const S of [5, 10, 15, 20]) {
  const a = solvePushFold(ui, S, 500), b = solvePushFold(hi, S, 5000);
  const flips = (x: number[], y: number[]) => HAND_CLASSES.filter((h) => Math.abs(x[h.index] - y[h.index]) >= 0.5).map((h) => `${h.label}(${x[h.index]}->${y[h.index]})`);
  console.log(`S=${S} push flips UI vs accurate:`, flips(a.push, b.push).join(' ') || 'none', '| call flips:', flips(a.call, b.call).join(' ') || 'none');
  const frac = HAND_CLASSES.filter((h) => a.push[h.index] > 0.05 && a.push[h.index] < 0.95).map((h) => `${h.label}:${a.push[h.index]}`);
  console.log(`   UI fractional push cells: ${frac.join(' ')}`);
}
