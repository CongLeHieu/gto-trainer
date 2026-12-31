// Realism 4 checker: app overcall EV beside the same with bust places by TDA (two bust: the bigger stack finishes higher), every graded ICM turn found.
import { readFileSync } from 'fs';
import { shippedTieMatrix } from '../../tests/helpers';
import { solveMultiPushFold, DEFAULT_TARGET } from '../../src/lib/pushfoldMulti';
import { dealPlan, resolveHand, scoreOvercall } from '../../src/lib/tourneyRun';
import { overcallEv } from '../../src/lib/overcall';
import { overcallEv as fixed } from './rc4-overcall-places';
import { HAND_CLASSES } from '../../src/lib/hands';
const m = shippedTieMatrix();
for (const f of process.argv.slice(2)) for (const x of JSON.parse(readFileSync(f, 'utf8'))) {
  if (!x.can) continue;
  const plan = dealPlan(structuredClone(x.state)), sol = solveMultiPushFold(m, plan.game, { evs: true, target: DEFAULT_TARGET }), t: any = resolveHand(plan, sol);
  const a = overcallEv(plan, sol, t)!, b = fixed(plan, sol, t)!, g = (e: any, act: any) => scoreOvercall(x.state, plan, t, e, act).score.grade;
  const s = (e: any) => `${g(e, 'play')}/${g(e, 'fold')}`;
  console.log(`${x.seed} h${x.no} ${HAND_CLASSES[plan.cls[plan.heroPos]].label} left ${plan.left} app ${a.diff.toFixed(2)} places ${b.diff.toFixed(2)} ${s(a) === s(b) ? '' : `GRADE ${s(a)} -> ${s(b)}`}`);
}
