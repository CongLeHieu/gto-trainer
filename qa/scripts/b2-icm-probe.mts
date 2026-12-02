// QA round B-2 (tester): numeric probes of src/lib/icm.ts edge cases. Run: npx tsx qa/scripts/b2-icm-probe.mts
import { icm, icmReport, bubbleFactor, bubbleFactorMatrix, icmInputErrors, MAX_OTHERS } from '../../src/lib/icm';
import { sitePreset, withEventType, withStage, withFieldSize } from '../../src/lib/tournament';
const show = (l: string, f: () => unknown) => { try { console.log(l, JSON.stringify(f())); } catch (e) { console.log(l, 'THROW', (e as Error).message); } };
show('huge 1e308 x2', () => icm([1e308, 1e308], [0.6, 0.4]));
show('huge 1e308 report', () => { const r = icmReport({ stacks: [1e308, 1e308], payouts: [0.6, 0.4] }); return [r.equity, r.chipShare, r.matrix.bf]; });
show('huge 1e200 x2', () => icm([1e200, 1e200], [0.6, 0.4]).equity);
show('tiny 1e-320', () => icm([1e-320, 1], [0.6, 0.4]).equity);
show('tiny both 5e-324', () => icm([5e-324, 5e-324], [0.6, 0.4]).equity);
show('field huge stack', () => icm([10, 10], [0.5, 0.3, 0.2], { count: 1, stack: 1e308 }));
show('field Infinity total', () => icm([1e308], [0.5, 0.3, 0.2], { count: 2, stack: 1e308 }));
show('others count 0 stack NaN', () => icm([10, 20], [0.6, 0.4], { count: 0, stack: NaN }).equity);
show('err: count MAX+1', () => icmInputErrors([1, 2], [1], { count: MAX_OTHERS + 1, stack: 1 }));
show('err: 1 stack, field 0', () => icmInputErrors([5], [1], { count: 0, stack: 1 }));
show('sum payouts>1', () => icmInputErrors([1, 2], [0.7, 0.4]));
show('bf equal stacks HU 2 paid', () => bubbleFactor([10, 10], [0.6, 0.4], 0, 1));
show('bf WTA', () => bubbleFactor([10, 20, 30], [1], 0, 1));
show('bf all paid equal (satellite 3 seats / 4 left)', () => bubbleFactorMatrix([10, 20, 30, 40], [1 / 3, 1 / 3, 1 / 3]).bf);
show('bf satellite 3 seats / 3 left', () => bubbleFactorMatrix([10, 20, 30], [1 / 3, 1 / 3, 1 / 3]).bf);
// Settings presets → report
for (const [name, s] of Object.entries({
  gg: sitePreset('gg'), stars: sitePreset('stars'), wpt: sitePreset('wpt'), live: sitePreset('live'),
  sat: withEventType(sitePreset('gg'), 'satellite'), sng: withEventType(sitePreset('gg'), 'sng'),
  bubble10k: withStage(withFieldSize(sitePreset('gg'), 10000), 'bubble'), itm100k: withStage(withFieldSize(sitePreset('gg'), 100000), 'itm'),
})) {
  const t0 = performance.now();
  const seats = Math.min(s.tableSize, s.playersLeft);
  try {
    const r = icmReport({ stacks: Array(seats).fill(s.avgStackBb), payouts: s.payouts, others: { count: s.playersLeft - seats, stack: s.avgStackBb } });
    console.log(name, s.fieldSize, s.playersLeft, s.payouts.length, r.method, r.matrix.method, r.equity[0].toFixed(6), r.groupEach[0].toFixed(6), (performance.now() - t0).toFixed(0) + 'ms');
  } catch (e) { console.log(name, 'THROW', (e as Error).message); }
}
