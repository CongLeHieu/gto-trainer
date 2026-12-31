// Realism 4 checker: villains' call frequencies behind a player who always calls (nodes the one-caller solution never reaches).
import { readFileSync } from 'fs';
import { shippedTieMatrix } from '../../tests/helpers';
import { solveMultiPushFold, DEFAULT_TARGET } from '../../src/lib/pushfoldMulti';
import { dealPlan, resolveHand } from '../../src/lib/tourneyRun';
import { overcallEv } from '../../src/lib/overcall';
import { HAND_CLASSES } from '../../src/lib/hands';
const m = shippedTieMatrix(), pct = (x: number[]) => (HAND_CLASSES.reduce((a, c, i) => a + x[i] * c.combos.length, 0) / 13.26).toFixed(1);
const show = (x: any, tag: string) => {
  const plan = dealPlan(structuredClone(x.state)), sol = solveMultiPushFold(m, plan.game, { evs: true, target: DEFAULT_TARGET }), t: any = resolveHand(plan, sol), op = t.stop.opener;
  console.log(tag, plan.stacks.map((s) => s.toFixed(1)).join(' '), 'hero', plan.heroPos, HAND_CLASSES[plan.cls[plan.heroPos]].label, 'op', op, 'call% by seat', sol.call[op].map((r: number[], p: number) => (p > op ? `${p}:${pct(r)}${sol.forced[op][p] ? 'F' : ''}` : '')).filter(Boolean).join(' '), '| 53o', sol.call[op].at(-1)![HAND_CLASSES.findIndex((h) => h.label === '53o')].toFixed(2));
  const clean = { ...sol, call: sol.call.map((byJ: number[][], k: number) => byJ.map((r, j) => (k === op && j > plan.heroPos ? r.map((f, c) => (HAND_CLASSES[c].label.length === 2 || HAND_CLASSES[c].combos[0].every((q) => q >> 2 >= 8) || HAND_CLASSES[c].label[0] === 'A' ? f : 0)) : r))) };
  const a = overcallEv(plan, sol, t), b = overcallEv(plan, clean as any, t);
  console.log('   EV app', a?.diff.toFixed(2), '| villains behind only pairs, aces, broadways', b?.diff.toFixed(2));
};
const L = (f: string) => JSON.parse(readFileSync(`/tmp/rc4/${f}.json`, 'utf8'));
const [post, a, b, c] = ['post', 'a', 'b', 'c'].map(L);
show(post[5], 'post5'); show(post[7], 'post7'); show(a.find((x: any) => x.seed === 7 && x.no === 3), 'a7/3 (natural)'); show(a.find((x: any) => x.seed === 1 && x.no === 2), 'a1/2');
show(b.find((x: any) => x.seed === 104 && x.no === 3), 'b104/3'); show(b.find((x: any) => x.seed === 105 && x.no === 2), 'b105/2'); show(b.find((x: any) => x.seed === 101 && x.no === 3), 'b101/3'); show(b.find((x: any) => x.seed === 108 && x.no === 1), 'b108/1');
