// poker-critic dogfood 2026-12-10, B-60: satellite bubble drill spots (100 runners, 10 seats, bubble = 11 left).
// Prints hero stack vs the field, % played and AA's margin, and the hero-chip bb conversion; then a hand-built
// "safe big stack" spot.
import { shippedMatrix } from '../../tests/helpers';
import { sitePreset, withEventType, withFieldSize, withPayoutPreset } from '../../src/lib/tournament';
import { defaultDrillConfig, generateSpot } from '../../src/lib/drill';
import { solveMultiPushFold, MultiGame } from '../../src/lib/pushfoldMulti';
import { studyReport, STUDY_SOLVE, heroChipValue } from '../../src/lib/study';
import { HAND_CLASSES } from '../../src/lib/hands';
import { rng } from '../../src/lib/cards';
const m = shippedMatrix();
import { icm } from '../../src/lib/icm';
const icmEq = (g: MultiGame, h: number) => icm(g.stacks, g.payouts!, g.field).equity[h];
const AA = HAND_CLASSES.findIndex((h) => h.label === 'AA');
const pct = (f: ArrayLike<number>) => { let c = 0, t = 0; HAND_CLASSES.forEach((h, i) => { c += f[i] * h.combos.length; t += h.combos.length; }); return (100 * c / t).toFixed(1); };
let s = withFieldSize(withEventType(sitePreset('gg'), 'satellite'), 100);
s = withPayoutPreset(s, 'satellite', 10);
const cfg = { ...defaultDrillConfig(s), stage: 'bubble' as const, minBb: 5, maxBb: 20, model: 'icm' as const, pko: false };
console.log({ seats: s.seats, payouts: s.payouts.length, left: s.playersLeft, avg: s.avgStackBb, cfg });
const rand = rng(12345);
const nSpots = Number(process.argv[2] ?? 6);
for (let i = 0; i < nSpots; i++) {
  const sp = generateSpot(s, cfg, rand);
  const g = sp.game;
  const res = solveMultiPushFold(m, g, STUDY_SOLVE);
  const node = sp.candidates[0];
  const r = studyReport(m, g, res, node);
  const field = (g.field ?? []).map((f) => `${f.count}x${f.stack.toFixed(1)}`).join(' ');
  const heroSt = g.stacks[node.hero];
  const hc = r.heroChipValue, cv = r.chipValue;
  console.log(`spot ${i}: left=${sp.settings.playersLeft} stacks=${g.stacks.join(',')} field=[${field}] node=${node.action} hero=${sp.labels[node.hero]}(${heroSt}bb) opener=${sp.labels[node.opener]}(${g.stacks[node.opener]}bb)`);
  console.log(`   played ${pct(r.freq)}%  AA diff(table bb)=${r.diffBb[AA].toFixed(2)} hero-bb=${(r.diffBb[AA] * cv / hc).toFixed(2)}  AA seat-loss=${(r.diffBb[AA] * cv * s.seats!).toFixed(3)} seat; hero eq=${(icmEq(g, node.hero) * s.seats!).toFixed(3)} chipValue ratio hero/table=${(hc / cv).toFixed(3)}  worst diff hero-bb=${Math.min(...Array.from(r.diffBb).filter(Number.isFinite)).toFixed(2)}tbl → ${(Math.min(...Array.from(r.diffBb).filter(Number.isFinite)) * cv / hc).toFixed(2)}hero`);
}
// Hand-built safe-seat spot: 11 left, 10 seats, 8 at table. Hero BB 30bb, CO shoves 8bb, others 6..25, field 3 at 28.
const payouts = s.payouts;
const safe: MultiGame = { stacks: [12, 25, 6, 8, 18, 10, 9, 30], ante: { type: 'bb', amount: 1 }, mode: 'icm', payouts, field: [{ count: 3, stack: 28 }] };
const res = solveMultiPushFold(m, safe, STUDY_SOLVE);
const labels = ['UTG', 'UTG+1', 'MP', 'HJ', 'CO', 'BTN', 'SB', 'BB'];
for (const opener of [2, 4, 5, 6]) {
  const r = studyReport(m, safe, res, { action: 'call', hero: 7, opener });
  console.log(`safe BB 30bb vs ${labels[opener]} ${safe.stacks[opener]}bb shove: BB calls ${pct(r.freq)}% AA freq=${r.freq[AA].toFixed(2)} AA diff tbl-bb=${r.diffBb[AA].toFixed(2)} hero-bb=${(r.diffBb[AA] * r.chipValue / r.heroChipValue).toFixed(2)} heroChip/table=${(r.heroChipValue / r.chipValue).toFixed(3)} reach=${r.nodeReach?.toFixed?.(3)}`);
}
const rOpen = studyReport(m, safe, res, { action: 'open', hero: 1, opener: 1 });
console.log(`safe UTG+1 25bb open-shove: ${pct(rOpen.freq)}%; AA freq ${rOpen.freq[AA].toFixed(2)}`);
console.log('hero chip value of BB 30bb:', heroChipValue(safe, 7), 'of SB 9bb:', heroChipValue(safe, 6));
