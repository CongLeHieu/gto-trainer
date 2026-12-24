// T-7 reviewer repro: chip conservation over simulated runs (fake strategy) + parseRun robustness.
import { startRun, dealPlan, resolveHand, finishHand, defaultRunConfig, parseRun, runSummary, type RunState, type RunStrategy } from '../../src/lib/tourneyRun';
import { defaultSettings } from '../../src/lib/tournament';

const settings = defaultSettings();
const strat = (n: number): RunStrategy => ({
  push: Array.from({ length: n }, () => new Array(169).fill(0.35)),
  call: Array.from({ length: n }, () => Array.from({ length: n }, () => new Array(169).fill(0.3))),
  forced: Array.from({ length: n }, () => new Array(n).fill(false)),
});
const sum = (st: RunState) => st.seats.reduce((a, x) => a + (x?.chips ?? 0), 0) + st.fieldChips;
let leaks = 0, runs = 0, throws = 0, firstLeak = '';
for (const start of ['mid', 'nearBubble', 'bubble', 'ftBubble', 'finalTable'] as const) {
  for (let seed = 1; seed <= 150; seed++) {
    let st: RunState;
    try { st = startRun(settings, { ...defaultRunConfig(settings), start, model: 'chipEV', speed: 'hyper' }, seed); } catch (e) { console.log('startRun', start, (e as Error).message); break; }
    runs++;
    while (!st.finish) {
      const before = st.total;
      let plan;
      try { plan = dealPlan(st); } catch (e) { throws++; console.log('dealPlan throws', start, seed, (e as Error).message); break; }
      const s = strat(plan.stacks.length);
      const r0 = resolveHand(plan, s);
      const res = (r0.stop ? resolveHand(plan, s, plan.u[plan.heroPos] < 0.35 ? 'play' : 'fold') : r0) as any;
      const prevField = st.fieldCount;
      st = finishHand(st, plan, res, { auto: true });
      if (!st.finish && Math.abs(sum(st) - before) > 1e-6 * before) {
        leaks++;
        if (!firstLeak) firstLeak = `${start} seed ${seed} hand ${st.no}: field ${prevField}->${st.fieldCount}, chips ${sum(st).toFixed(2)} vs total ${before.toFixed(2)}; summary avgBb ${runSummary(st).avgBb.toFixed(2)}`;
        break;
      }
    }
  }
}
console.log({ runs, leaks, throws, firstLeak });

// parseRun robustness
const good = startRun(settings, defaultRunConfig(settings), 7);
const variants: Record<string, (s: any) => void> = {
  'finish: true': (s) => { s.finish = true; },
  'finish: {}': (s) => { s.finish = {}; },
  'trail missing': (s) => { delete s.trail; },
  'decisions [{}]': (s) => { s.decisions = [{}]; },
  'log [null]': (s) => { s.log = [null]; },
  'bb 0': (s) => { s.bb = 0; },
  'bb -1': (s) => { s.bb = -1; },
  'fieldCount -3': (s) => { s.fieldCount = -3; },
  'fieldCount 2.5': (s) => { s.fieldCount = 2.5; },
  'only hero seated': (s) => { s.seats = s.seats.map((x: any) => (x?.id === 0 ? x : null)); s.fieldCount = 0; },
  'settings.fieldSize missing': (s) => { delete s.settings.fieldSize; },
  'seats 20 long': (s) => { s.seats = [...s.seats, ...new Array(12).fill(null)]; },
  'two heroes': (s) => { const i = s.seats.findIndex((x: any) => x && x.id !== 0); s.seats[i].id = 0; },
};
for (const [k, f] of Object.entries(variants)) {
  const s = structuredClone(good) as any; f(s);
  const p = parseRun(JSON.parse(JSON.stringify(s)));
  let deal = '';
  if (p && !p.finish) { try { dealPlan(structuredClone(p)); deal = 'deal ok'; } catch (e) { deal = 'dealPlan throws: ' + (e as Error).message; } }
  console.log(k.padEnd(28), p ? 'ACCEPTED' : 'rejected', deal);
}
