// Realism 4 checker: finds tournament hands where someone is in before the hero; stores the run state before each hand.
// npx vite-node qa/scripts/rc4-scan.mts <chipEV|icm> <start> <seed0> <runs> <out.json> [maxHands]
import { writeFileSync } from 'fs';
import { shippedTieMatrix } from '../../tests/helpers';
import { solveMultiPushFold, DEFAULT_TARGET } from '../../src/lib/pushfoldMulti';
import { studyReport } from '../../src/lib/study';
import { canOvercall, dealPlan, defaultRunConfig, finishHand, resolveHand, startRun, onPost } from '../../src/lib/tourneyRun';
import { overcallEv } from '../../src/lib/overcall';
import { rng } from '../../src/lib/cards';
import { HAND_CLASSES } from '../../src/lib/hands';
import { sitePreset, withEventType, withFieldSize } from '../../src/lib/tournament';
const [mode, start, seed0, runs, out, maxH = '60'] = process.argv.slice(2);
const m = shippedTieMatrix(), found: any[] = [];
for (let i = 0; i < +runs; i++) {
  const base = withEventType(withFieldSize(sitePreset('gg'), 100), 'freezeout');
  let st: any = startRun(base, { ...defaultRunConfig(base), start: start as any, model: mode as any }, +seed0 + i);
  const r = rng(+seed0 + i);
  while (!st.finish && st.no < +maxH) {
    const before = structuredClone(st), plan = dealPlan(st);
    const sol = solveMultiPushFold(m, plan.game, { evs: true, target: DEFAULT_TARGET });
    const a: any = resolveHand(plan, sol);
    let res = a;
    if (a.stop) {
      const h = plan.heroPos, c = plan.cls[h];
      if (a.others.length) {
        const rep = a.stop.action === 'call' ? studyReport(m, plan.game, sol, a.stop, { bf: false }) : undefined;
        const can = canOvercall(plan, a, rep), ev = can ? overcallEv(plan, sol, a) : null;
        const f = sol.call[a.stop.opener]?.[h]?.[c];
        found.push({ mode, start, seed: +seed0 + i, no: plan.no, can, ev, turn: a, stacks: plan.stacks, hero: h, hand: HAND_CLASSES[c].label, post: onPost(plan), freq: f, state: before });
        console.log(mode, start, 'seed', +seed0 + i, 'hand', plan.no, plan.stacks.map((x) => x.toFixed(1)).join(' '), 'hero', h, HAND_CLASSES[c].label, a.stop.action, 'op', a.stop.opener, 'others', a.others.join(), 'post', onPost(plan).map((x, q) => (x ? q : '')).join(''), 'pot', a.pot.toFixed(2), a.potAll.toFixed(2), 'toCall', a.toCall.toFixed(2), 'over', a.canOver, 'graded', can, ev && `${ev.diff.toFixed(2)}±${ev.se.toFixed(2)}`, 'f1', f?.toFixed(2));
        writeFileSync(out, JSON.stringify(found));
      }
      const freq = a.stop.action === 'open' ? sol.push[h][c] : sol.call[a.stop.opener][h][c];
      res = resolveHand(plan, sol, r() < freq && !a.others.length ? 'play' : 'fold');
    }
    st = finishHand(st, plan, res, { auto: true });
  }
}
