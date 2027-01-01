// Realism 4 checker: runs with a blind shortened to all-in on its post; keeps hands where the hero answers a shove with that blind in.
import { readFileSync, writeFileSync } from 'fs';
import { shippedTieMatrix } from '../../tests/helpers';
import { solveMultiPushFold, DEFAULT_TARGET } from '../../src/lib/pushfoldMulti';
import { studyReport } from '../../src/lib/study';
import { canOvercall, dealPlan, resolveHand, onPost, parseRun } from '../../src/lib/tourneyRun';
import { overcallEv } from '../../src/lib/overcall';
import { HAND_CLASSES } from '../../src/lib/hands';
const m = shippedTieMatrix(), out: any[] = [];
for (const f of ['a', 'b', 'c']) for (const x of JSON.parse(readFileSync(`/tmp/rc4/${f}.json`, 'utf8')).slice(0, 14)) for (const blind of [1, 2]) {
  const p0 = dealPlan(structuredClone(x.state)), seat = p0.seat[p0.stacks.length - blind];
  if (x.state.seats[seat].id === 0) continue;
  const st = structuredClone(x.state), old = st.seats[seat].chips; st.seats[seat].chips = (blind === 1 ? 0.8 : 0.4) * st.bb;
  st.total -= old - st.seats[seat].chips;
  let sol: any = null;
  for (let k = 0; k < 40; k++) {
    st.rng = (x.state.rng + 7919 * k) >>> 0;
    const plan = dealPlan(structuredClone(st)); sol ??= solveMultiPushFold(m, plan.game, { evs: true, target: DEFAULT_TARGET });
    const a: any = resolveHand(plan, sol);
    if (!a.stop || a.stop.action !== 'call' || !a.others.length) continue;
    const can = canOvercall(plan, a, studyReport(m, plan.game, sol, a.stop, { bf: false })); if (!can) continue;
    const ev = overcallEv(plan, sol, a);
    out.push({ mode: x.mode, seed: x.seed, no: plan.no, can, ev, turn: a, state: structuredClone(st), post: onPost(plan) });
    console.log(plan.game.mode, 'parse', !!parseRun(JSON.parse(JSON.stringify(st))), plan.stacks.map((s) => s.toFixed(1)).join(' '), 'hero', plan.heroPos, HAND_CLASSES[plan.cls[plan.heroPos]].label, 'op', a.stop.opener, 'others', a.others.join(), 'pot', a.pot.toFixed(2), a.potAll.toFixed(2), 'toCall', a.toCall.toFixed(2), 'over', a.canOver, ev && ev.diff.toFixed(2)); break;
  }
}
writeFileSync('/tmp/rc4/post.json', JSON.stringify(out));
