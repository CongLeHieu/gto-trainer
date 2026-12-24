// T-7 reviewer repro: the field's busts can remove every field player (k = fieldCount): their chips vanish.
import { startRun, dealPlan, resolveHand, finishHand, defaultRunConfig, runSummary, playersLeft, type RunState, type RunStrategy } from '../../src/lib/tourneyRun';
import { defaultSettings } from '../../src/lib/tournament';
const settings = defaultSettings();
const base = startRun(settings, { ...defaultRunConfig(settings), start: 'ftBubble', model: 'chipEV' }, 3);
console.log('start: left', playersLeft(base), 'table', base.seats.filter(Boolean).length, 'field', base.fieldCount, 'fieldChips', base.fieldChips.toFixed(1));
const n = base.seats.filter(Boolean).length;
const fold: RunStrategy = { push: Array.from({ length: n }, () => new Array(169).fill(0)), call: [], forced: Array.from({ length: n }, () => []) };
const sum = (st: RunState) => st.seats.reduce((a, x) => a + (x?.chips ?? 0), 0) + st.fieldChips;
for (let r = 0; r < 2_000_000; r++) {
  const st = structuredClone(base); st.rng = r; st.bb = 20; // short field → max bust rate
  const plan = dealPlan(st);
  const res = resolveHand(plan, fold, 'fold') as any;
  const next = finishHand(st, plan, res, { auto: true });
  if (next.log.at(-1)?.text.startsWith(`${base.fieldCount} người`)) {
    console.log('rng', r, 'field', base.fieldCount, '-> 0; chips on table+field', sum(next).toFixed(2), 'vs total', next.total.toFixed(2),
      '; summary avgBb', runSummary(next).avgBb.toFixed(3), 'actual avg', (sum(next) / playersLeft(next) / next.bb).toFixed(3));
    console.log(next.log.at(-1));
    break;
  }
}
