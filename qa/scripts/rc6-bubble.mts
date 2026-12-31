// Realism 5 checker: hands until the money from the run's start points (hero always folds). npx vite-node qa/scripts/rc6-bubble.mts [start] [n] [field]
import { shippedTieMatrix } from '../../tests/helpers';
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { studyReport } from '../../src/lib/study';
import { dealPlan, defaultRunConfig, finishHand, heroTurn, playersLeft, resolveHand, startRun, paid, RUN_STARTS } from '../../src/lib/tourneyRun';
import { sitePreset, withEventType, withFieldSize } from '../../src/lib/tournament';
const m = shippedTieMatrix(), start: any = process.argv[2] ?? 'bubble', N = +(process.argv[3] ?? 30), field = +(process.argv[4] ?? 1000), avgBb = +(process.argv[5] ?? 10);
if (process.argv[2] === undefined) console.log(JSON.stringify(RUN_STARTS));
const base = withEventType(withFieldSize(sitePreset('gg'), field), 'freezeout'), hs: number[] = [], jumps: number[] = []; let heroOut = 0, byTable = 0;
for (let r = 0; r < N; r++) {
  let st = startRun(base, { ...defaultRunConfig(base), start, avgBb, model: process.argv[6] ?? 'auto', autoFold: true } as any, 500 + r), n = 0; const l0 = playersLeft(st), tr = [l0];
  while (!st.finish && playersLeft(st) > paid(st) && n < 80) {
    const plan = dealPlan(st), res = solveMultiPushFold(m, plan.game, { evs: true, maxIterations: 60 }); let d = resolveHand(plan, res);
    if (d.stop) d = resolveHand(plan, res, 'fold');
    const last = playersLeft(st), own = d.final.filter((x: number) => x <= 1e-9).length; st = finishHand(st, plan, d, {}); n++; tr.push(playersLeft(st)); if (playersLeft(st) <= paid(st)) { jumps.push(last - playersLeft(st)); if (own) byTable++; };
  }
  if (st.finish) heroOut++; hs.push(n); if (r < 4) console.log(tr.join(' '), 'paid', paid(st));
}
hs.sort((a, b) => a - b); console.log(start, 'field', field, 'avg', avgBb, 'hands to money', hs.join(','), 'mean', hs.reduce((a, b) => a + b, 0) / N, 'heroOut', heroOut, 'ended by a bust at the hero table', byTable, 'last jump', jumps.join(','));
