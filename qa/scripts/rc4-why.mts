import { readFileSync } from 'fs';
import { shippedTieMatrix } from '/home/user/gto-trainer/tests/helpers';
import { solveMultiPushFold, DEFAULT_TARGET } from '/home/user/gto-trainer/src/lib/pushfoldMulti';
import { studyReport } from '/home/user/gto-trainer/src/lib/study';
import { dealPlan, resolveHand, runSkip, heroTurn, canOvercall } from '/home/user/gto-trainer/src/lib/tourneyRun';
import { HAND_CLASSES } from '/home/user/gto-trainer/src/lib/hands';
const m = shippedTieMatrix(); const c: any = {};
for (const f of ['a','b','c','d']) for (const x of JSON.parse(readFileSync(`/tmp/rc4/${f}.json`,'utf8'))) { if (x.can || x.turn.stop.action !== 'call') continue;
 const plan = dealPlan(structuredClone(x.state)), sol = solveMultiPushFold(m, plan.game, { evs: true, target: DEFAULT_TARGET }), t: any = resolveHand(plan, sol), r: any = studyReport(m, plan.game, sol, t.stop, { bf: false });
 const why = runSkip(plan.stacks, t.stop) ? 'deep' : r?.rare ? 'rare' : 'other'; c[why] = (c[why] ?? 0) + 1;
 const pc = HAND_CLASSES.reduce((a, h, i) => a + sol.push[t.stop.opener][i] * h.combos.length, 0) / 13.26;
 if (why !== 'deep') console.log(x.seed, x.no, why, plan.stacks.map(s=>s.toFixed(1)).join(' '), 'op', t.stop.opener, 'push%', pc.toFixed(1), 'rare', r?.rare, 'reach', r?.reach, (heroTurn(plan, t, r, false) as any).free);
}
console.log(c);
