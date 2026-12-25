// Tournament run, options and rules over whole runs with the real solver (npx vite-node qa/scripts/realism-run.mts [runs]).
// The player takes the first offered action at random; every hand is checked: a player with chips and a turn is asked, chips add up.
import { shippedTieMatrix } from '../../tests/helpers';
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { studyReport } from '../../src/lib/study';
import { dealPlan, defaultRunConfig, finishHand, heroTurn, playersLeft, resolveHand, startRun, type HandResult, type RunStart, type RunState } from '../../src/lib/tourneyRun';
import { rng } from '../../src/lib/cards';
import { posts } from '../../src/lib/chips';
import { sitePreset, withEventType, withFieldSize } from '../../src/lib/tournament';

const m = shippedTieMatrix();
const n = { hands: 0, asked: 0, free: 0, over: 0, noTurn: 0, side: 0, multi: 0, walks: 0 };
const why: Record<string, number> = {};
const starts: RunStart[] = ['nearBubble', 'finalTable', 'bubble', 'ftBubble'];
for (let i = 0; i < +(process.argv[2] ?? 6); i++) {
  const base = withEventType(withFieldSize(sitePreset('gg'), [100, 45, 200][i % 3]), 'freezeout');
  const c = { ...defaultRunConfig(base), start: starts[i % 4], model: 'chipEV' as const, speed: (['regular', 'turbo', 'hyper'] as const)[i % 3] };
  let st: RunState = startRun(base, c, 100 + i);
  const r = rng(i + 1);
  const avgs: string[] = [];
  while (!st.finish && st.no < 250) {
    const level = st.level;
    const plan = dealPlan(st);
    const sol = solveMultiPushFold(m, plan.game, { evs: true, maxIterations: 150 });
    const a = resolveHand(plan, sol);
    n.hands++;
    let res: HandResult;
    if (a.stop) {
      const t = heroTurn(plan, a, a.others.length ? undefined : studyReport(m, plan.game, sol, a.stop, { bf: false }), false);
      n.asked++;
      if (!t.fold && t.free) { n.free++; why[t.free] = (why[t.free] ?? 0) + 1; }
      if (a.canOver) n.over++;
      if (a.others.length) n.multi++;
      const freq = a.stop.action === 'open' ? sol.push[a.stop.hero][plan.cls[plan.heroPos]] : sol.call[a.stop.opener][a.stop.hero][plan.cls[plan.heroPos]];
      res = resolveHand(plan, sol, r() < freq ? (a.canOver && r() < 0.5 ? 'over' : 'play') : 'fold') as HandResult;
    } else {
      res = a;
      n.noTurn++;
      const { blind, live } = posts({ stacks: plan.stacks, ante: plan.game.ante });
      const h = plan.heroPos;
      if (res.acts[h] === 'walk') n.walks++;
      else if (live[h] > blind[h] + 1e-9 && !(res.acts[h] === 'call')) console.log('NOT ASKED', plan.labels[h], res.acts);
    }
    if (res.pots.length > 1) n.side++;
    const d = res.final.reduce((x, y) => x + y, 0) - plan.stacks.reduce((x, y) => x + y, 0);
    if (Math.abs(d) > 1e-6) console.log('CHIPS', d);
    st = finishHand(st, plan, res, { auto: !a.stop, free: !!a.stop });
    if (st.level !== level) avgs.push(`${(st.total / playersLeft(st) / st.bb).toFixed(0)}bb/${st.levelLen}`);
  }
  console.log(c.start, c.speed, 'hands', st.no, 'place', st.finish?.place, 'avg/len by level', avgs.join(' '));
}
console.log(n, why);
