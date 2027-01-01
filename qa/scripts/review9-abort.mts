// Review realism-9: a hand dropped at any question while solves run leaves no unhandled rejection; quick and slow answers give the same hand.
import { hasRaises, playTable } from '../../src/lib/play/tableHand';
import { dealPlan, defaultRunConfig, startRun } from '../../src/lib/tourneyRun';
import { sitePreset, withEventType, withFieldSize } from '../../src/lib/tournament';
import { nodeDeps, preflopOf } from '../../tests/playHelpers';
const base = withEventType({ ...withFieldSize(sitePreset('gg'), 1000), tableSize: 6 }, 'freezeout'), un: string[] = [], t0 = Date.now();
process.on('unhandledRejection', (e) => un.push(String(e)));
const nap = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const real = nodeDeps(() => 0, { iterations: 3 }).solve;
let drops = 0, other = 0, same = 0, diff = 0, failOk = 0;
for (let seed = 1; seed < 60 && Date.now() - t0 < 60_000; seed++) {
  const plan = dealPlan(startRun(base, { ...defaultRunConfig(base), start: 'mid', avgBb: 30, model: 'chipEV' }, seed));
  if (!hasRaises(plan.stacks)) continue;
  const run = (o: { lag: number; think: number; dropAt?: number; noPre?: boolean }) => {
    const ctl = new AbortController(), { signal } = ctl; let asked = 0;
    const live = async <T,>(p: Promise<T>) => { p.catch(() => {}); await Promise.race([nap(o.lag), new Promise((_, no) => { if (signal.aborted) no(signal.reason); signal.addEventListener('abort', () => no(signal.reason), { once: true }); })]); const x = await p; signal.throwIfAborted(); return x; };
    return playTable(plan, { openBb: 2, sbLimp: true }, {
      preflop: (g, k) => live(o.noPre && g.stacks ? Promise.reject(new Error('down')) : preflopOf(g, k)), solve: (c, l, s) => live(s?.aborted ? Promise.reject(s.reason) : real(c, l)), show: () => {},
      choose: async (v) => { if (++asked === o.dropAt) { ctl.abort(); throw signal.reason; } await nap(o.think); const k = v.ask!.options, up = k.findIndex((x) => x.kind === 'raise' || x.kind === 'bet'); return (seed + asked) % 2 && up >= 0 && v.ask!.toCall < 3 ? up : Math.max(0, k.findIndex((x) => x.kind === 'check' || x.kind === 'call')); },
    });
  };
  for (const dropAt of [1, 2, 3]) await run({ lag: 15, think: 0, dropAt }).then(() => {}, (e) => { if (e.name === 'AbortError') drops++; else { other++; console.log(seed, e); } });
  const a = await run({ lag: 15, think: 0 }), b = await run({ lag: 0, think: 15 });
  if (JSON.stringify([a.acts, a.result, a.decisions]) === JSON.stringify([b.acts, b.result, b.decisions])) same++; else { diff++; console.log('differs', seed); }
  await run({ lag: 5, think: 0, noPre: true }).then(() => failOk++, (e) => console.log('no preflop', seed, e));
}
await nap(50); console.log({ drops, other, same, diff, failOk, unhandled: un.length, un: un.slice(0, 3) });
