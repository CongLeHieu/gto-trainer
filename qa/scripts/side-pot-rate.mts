// How often a push/fold hand of the run goes on for a side pot, with how many callers and which hands (B-135): npx vite-node qa/scripts/side-pot-rate.mts [avgBb] [hands] [seed]
import { HAND_CLASSES } from '../../src/lib/hands';
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { realStrategy } from '../../src/lib/shortRanges';
import { hasRaises } from '../../src/lib/play/tableHand';
import { PRE_RANK } from '../../src/lib/play/tableRules';
import { dealPlan, defaultRunConfig, finishHand, resolveHand, sideStart, startRun, type HandResult, type RunState } from '../../src/lib/tourneyRun';
import { sitePreset, withEventType, withFieldSize } from '../../src/lib/tournament';
import { shippedTieMatrix } from '../../tests/helpers';
const [avg = '10', hands = '200', seed = '1'] = process.argv.slice(2), m = shippedTieMatrix();
const base = withEventType(withFieldSize(sitePreset('live'), 1000), 'freezeout');
const fresh = (s: number) => startRun(base, { ...defaultRunConfig(base), start: 'mid' as never, avgBb: +avg as never }, s);
let st: RunState = fresh(+seed), s = +seed, pf = 0, called = 0, side = 0, heroSide = 0; const by: Record<number, number> = {};
for (let i = 0; i < +hands; i++) {
  if (st.finish) st = fresh(++s);
  const plan = dealPlan(structuredClone(st));
  if (hasRaises(plan.stacks)) { st = fresh(++s); continue; }
  const sol = realStrategy(plan.game, solveMultiPushFold(m, plan.game, { evs: false })) as never, first = resolveHand(plan, sol);
  const res = (first.stop ? resolveHand(plan, sol, PRE_RANK[plan.cls[plan.heroPos]] < 0.25 ? 'play' : 'fold') : first) as HandResult;
  pf++; if (res.inHand.length > 1) called++;
  const go = sideStart(plan, sol, res);
  if (go) {
    side++; if (res.inHand.includes(plan.heroPos)) heroSide++; by[res.inHand.length] = (by[res.inHand.length] ?? 0) + 1;
    console.log(plan.stacks.map((x) => x.toFixed(1)).join('/'), res.inHand.map((p) => `${plan.labels[p]}${p === plan.heroPos ? '*' : ''} ${HAND_CLASSES[plan.cls[p]].label} ${res.acts[p]} ${res.paid![p].toFixed(1)}`).join(', '));
  }
  st = finishHand(st, plan, res, { auto: true });
}
console.log({ pf, called, side, heroSide, by });
