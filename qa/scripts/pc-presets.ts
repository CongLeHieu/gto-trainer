// poker-critic: preset RFI range sizes + structural checks (monotonicity / holes).
import { RFI_RANGES, POSITIONS } from '../../src/lib/presets';
import { rangePercent, HAND_BY_LABEL } from '../../src/lib/hands';
import { RANKS } from '../../src/lib/cards';
for (const p of POSITIONS) console.log(p, rangePercent(RFI_RANGES[p]).toFixed(1) + '%');
const f = (p: string, l: string) => (RFI_RANGES as any)[p][HAND_BY_LABEL.get(l)!.index];
// Holes: within a suited/offsuit row (same high card), frequency should be non-increasing as kicker drops
for (const p of POSITIONS) {
  const holes: string[] = [];
  for (let hi = 12; hi >= 1; hi--) for (const t of ['s', 'o']) {
    for (let lo = hi - 2; lo >= 0; lo--) {
      const a = f(p, RANKS[hi] + RANKS[lo + 1] + t), b = f(p, RANKS[hi] + RANKS[lo] + t);
      if (b > a + 1e-9) holes.push(`${RANKS[hi]}${RANKS[lo]}${t}=${b} > ${RANKS[hi]}${RANKS[lo + 1]}${t}=${a}`);
    }
  }
  // pairs
  for (let r = 0; r < 12; r++) { const a = f(p, RANKS[r + 1].repeat(2)), b = f(p, RANKS[r].repeat(2)); if (b > a + 1e-9) holes.push(`${RANKS[r]}${RANKS[r]}=${b} > ${RANKS[r+1]}${RANKS[r+1]}=${a}`); }
  console.log(p, 'non-monotone cells:', holes.join('; ') || 'none');
}
// Position monotonicity: a hand opened at an earlier position should be opened at least as often later (UTG<=HJ<=CO<=BTN)
const order = ['UTG', 'HJ', 'CO', 'BTN'];
const viol: string[] = [];
for (const [lbl] of HAND_BY_LABEL) for (let i = 0; i < 3; i++) { const a = f(order[i], lbl), b = f(order[i + 1], lbl); if (a > b + 1e-9) viol.push(`${lbl} ${order[i]}=${a} > ${order[i + 1]}=${b}`); }
console.log('position monotonicity violations:', viol.join('; ') || 'none');
const sbVsBtn: string[] = [];
for (const [lbl] of HAND_BY_LABEL) { const a = f('BTN', lbl), b = f('SB', lbl); if (Math.abs(a - b) > 1e-9) sbVsBtn.push(`${lbl} BTN=${a} SB=${b}`); }
console.log('SB vs BTN differences:', sbVsBtn.join('; '));
for (const l of ['22', '33', '44', '87s', '76s', '65s', '54s', 'ATo', 'KJo', 'A5o', '64s', '75s', 'Q7s', 'Q6s', 'K9o', 'T9o', 'A9o', 'KTo', 'QJo', 'J9o', 'T8o', '98o'])
  console.log(l.padEnd(4), POSITIONS.map((p) => `${p}:${f(p, l)}`).join(' '));
