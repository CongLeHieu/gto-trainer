// Realism 4 checker: the BB behind an SB that is all-in on its post. How often does he call a shove, and with what? (post.json from rc4-post.mts)
import { readFileSync, writeFileSync } from 'fs';
import { shippedTieMatrix } from '../../tests/helpers';
import { solveMultiPushFold, DEFAULT_TARGET } from '../../src/lib/pushfoldMulti';
import { dealPlan, resolveHand } from '../../src/lib/tourneyRun';
import { HAND_CLASSES } from '../../src/lib/hands';
const m = shippedTieMatrix(), P = JSON.parse(readFileSync('/tmp/rc4/post.json', 'utf8')); let kept: any = null;
for (const i of [2, 10, 26, 36]) {
  const st = P[i].state, sol = solveMultiPushFold(m, dealPlan(structuredClone(st)).game, { evs: true, target: DEFAULT_TARGET });
  let faced = 0, called = 0, junk: string[] = [], price = 0;
  for (let k = 0; k < 6000; k++) {
    const s = { ...structuredClone(st), rng: (st.rng + 104729 * k) >>> 0 }, before = structuredClone(s), plan = dealPlan(s), n = plan.stacks.length;
    const a: any = resolveHand(plan, sol), r: any = a.stop ? resolveHand(plan, sol, 'fold') : a;
    if (r.shover === null || r.shover >= n - 2 || plan.stacks[r.shover] < 8 || r.acts.some((x: any, p: number) => x === 'call' && p < n - 2) || plan.heroPos >= n - 2) continue;
    faced++; const c = Math.min(plan.stacks[r.shover], plan.stacks[n - 1] - 1) - 1; price += c;
    if (r.acts[n - 1] === 'call') { called++; const l = HAND_CLASSES[plan.cls[n - 1]].label; junk.push(l); if (!kept && a.stop && ['72o', '82o', '32o', '83o', '42o', '92o', '73o'].includes(l) && c > 9) kept = { state: before, hand: l, stacks: plan.stacks }; }
  }
  console.log(P[i].mode, P[i].state.seats.filter(Boolean).length + ' seats', 'BB faces a lone shove of 8bb+', faced, 'times, calls', (100 * called / faced).toFixed(0) + '%', 'for', (price / faced).toFixed(1) + 'bb on average; e.g.', junk.slice(0, 14).join(' '));
}
writeFileSync('/tmp/rc4/bb50.json', JSON.stringify(kept)); console.log('kept', kept?.hand, kept?.stacks.map((x: number) => x.toFixed(1)).join(' '));
