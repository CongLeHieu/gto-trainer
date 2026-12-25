// T-7 poker-critic: simulate whole runs with the real chipEV solver (hero plays the solver's frequency), and measure
// hero-table bust rate vs the field bust model, avg stack trajectory, how many hero hands are asked / auto, run length.
import { shippedTieMatrix } from '../../tests/helpers';
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { studyReport } from '../../src/lib/study';
import { pushFoldSkip } from '../../src/lib/drill';
import { bustRate, dealPlan, defaultRunConfig, finishHand, heroTurn, playersLeft, resolveHand, startRun, RunConfig } from '../../src/lib/tourneyRun';
import { sitePreset, withEventType, withFieldSize } from '../../src/lib/tournament';

const m = shippedTieMatrix();
const fieldSize = +(process.argv[2] ?? 200);
const runs = +(process.argv[3] ?? 2);
const start = (process.argv[4] ?? 'mid') as RunConfig['start'];
const avgBb = +(process.argv[5] ?? 15);
const base = withEventType(withFieldSize(sitePreset('gg'), fieldSize), 'freezeout');
const tally = { hands: 0, tableBusts: 0, expTableRate: 0, asked: 0, autoReasons: {} as Record<string, number>, heroNodes: 0, deepCallShortHero: 0, villainDeepShoves: 0 };
const bins: Record<string, { hands: number; busts: number; model: number }> = {};
for (let r = 0; r < runs; r++) {
  let st = startRun(base, { ...defaultRunConfig(base), start, avgBb, model: 'chipEV', autoFold: true }, 1000 + r);
  const traj: string[] = [];
  const t0 = Date.now();
  while (!st.finish) {
    const plan = dealPlan(st);
    const n = plan.stacks.length;
    const res = solveMultiPushFold(m, plan.game, { evs: true, maxIterations: 300 });
    const first = resolveHand(plan, res);
    let done = first;
    if (first.stop) {
      tally.heroNodes++;
      const node = first.stop;
      const rep = studyReport(m, plan.game, res, node);
      const turn = heroTurn(plan, first, rep, true);
      if (node.action === 'call' && pushFoldSkip(plan.game.stacks, node) === 'deep' && plan.stacks[plan.heroPos] <= 12) tally.deepCallShortHero++;
      if (turn.fold) done = resolveHand(plan, res, 'fold');
      else {
        tally.asked++;
        if (turn.free !== null) tally.autoReasons[turn.free] = (tally.autoReasons[turn.free] ?? 0) + 1; // asked, not scored
        done = resolveHand(plan, res, plan.u[plan.heroPos] < rep.freq[plan.cls[plan.heroPos]] ? 'play' : 'fold');
      }
    }
    if (done.stop) throw new Error('x');
    if (done.shover !== null && done.shover !== plan.heroPos && plan.stacks[done.shover] > 20) tally.villainDeepShoves++;
    const avg = st.total / playersLeft(st) / st.bb;
    const busts = done.final.filter((x) => x <= 1e-9).length;
    const key = `${n}h A${Math.min(30, Math.round(avg / 5) * 5)}`;
    const b = (bins[key] ??= { hands: 0, busts: 0, model: 0 });
    b.hands++; b.busts += busts; b.model += bustRate(avg);
    tally.hands++; tally.tableBusts += busts;
    if (st.no % 20 === 0) traj.push(`#${st.no} L${st.level + 1} left ${playersLeft(st)} A=${avg.toFixed(1)} hero=${(st.seats.find((x) => x?.id === 0)!.chips / st.bb).toFixed(1)} n=${n}`);
    st = finishHand(st, plan, done, {});
  }
  console.log(`run ${r}: ${st.no} hands, finish`, st.finish, `${((Date.now() - t0) / 1000).toFixed(0)}s`);
  console.log(traj.join('\n'));
}
console.log(JSON.stringify(tally, null, 1));
console.log('bin: hands, table busts/hand (solver), field model busts/table/hand');
for (const [k, b] of Object.entries(bins).sort()) if (b.hands >= 15) console.log(k, b.hands, (b.busts / b.hands).toFixed(3), (b.model / b.hands).toFixed(3));
