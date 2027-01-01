// Realism-6 probes: (A) villains' answers to an open of 2bb and of 6-10bb; (B) grade of a call of a jam after such an open against the real
// price; (C) villains under 15bb jam by the push/fold solution, the hero is graded against the jam range of the preflop solution.
import { posts } from '../../src/lib/chips';
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { vsRange } from '../../src/lib/chips';
import { HAND_CLASSES } from '../../src/lib/hands';
import { playTable } from '../../src/lib/play/tableHand';
import { dealPlan, defaultRunConfig, startRun } from '../../src/lib/tourneyRun';
import { sitePreset, withEventType, withFieldSize } from '../../src/lib/tournament';
import { nodeDeps, preflopOf } from '../../tests/playHelpers';
import { shippedTieMatrix } from '../../tests/helpers';
const m = shippedTieMatrix(), base = withEventType(withFieldSize(sitePreset('gg'), 1000), 'freezeout');
const W = (r: ArrayLike<number>) => HAND_CLASSES.reduce((a, c, h) => a + r[h] * c.combos.length, 0) / 1326;
const table = (stacks: number[], hero: number) => {
  const st = startRun(base, { ...defaultRunConfig(base), start: 'mid', avgBb: 10, model: 'chipEV' }, 5), plan0 = dealPlan(st);
  const g = { ...plan0.game, stacks: [...stacks] };
  return { ...plan0, stacks, heroPos: hero, game: g as typeof plan0.game };
};
const idx = (l: string) => HAND_CLASSES.findIndex((c) => c.label === l);
const memo = new Map<string, ReturnType<typeof preflopOf>>();
const pre: typeof preflopOf = (g, k) => { const key = JSON.stringify([g, k]); let r = memo.get(key); if (!r) memo.set(key, (r = preflopOf(g, k))); return r; };
// A
for (const size of [2, 6, 10]) {
  const n = 8, stacks = Array(8).fill(30), p0 = table(stacks, 2), cnt: Record<string, number> = {};
  for (let i = 0; i < 400; i++) {
    const st = startRun(base, { ...defaultRunConfig(base), start: 'mid', avgBb: 10, model: 'chipEV' }, 9000 + i), d = dealPlan(st), plan = { ...p0, cards: d.cards, cls: d.cls, u: d.u, board: d.board };
    let stop = false;
    try {
      await playTable(plan, { openBb: 2, sbLimp: true, strat: { push: [], call: [], forced: [] } }, { preflop: pre, solve: nodeDeps(() => 0).solve, show: (v) => { if (v.street !== 'preflop') throw new Error('enough'); const a = v.acts.filter((x) => x.seat === n - 1).pop(); if (!stop && a && v.acts.some((x) => x.seat === 2 && /Raise/.test(x.text)) && v.acts.filter((x) => /Raise|All-in|Call/.test(x.text) && x.seat !== n - 1).length === 1) { stop = true; const k = a.text.split(' ')[0]; cnt[k] = (cnt[k] ?? 0) + 1; cnt.n = (cnt.n ?? 0) + 1; throw new Error('enough'); } },
        choose: async (v) => { if (v.acts.some((x) => x.seat === 2 || x.text !== 'Fold')) throw new Error('enough'); return size === 2 ? v.ask!.options.findIndex((o) => o.kind === 'raise') : { to: size }; } });
    } catch (e) { if ((e as Error).message !== 'enough') throw e; }
  }
  console.log(`A: LJ (hero) opens to ${size}bb at 30bb, BB with nobody else in:`, cnt);
}

// B: LJ opens 8bb at 30bb, BTN jams 18bb, blinds fold. Real price against the model's; the BTN jams the range the solution jams over 2bb.
{
  const stacks = [30, 30, 30, 30, 30, 18, 30, 30], own = { n: 8, stackBb: 30, stacks, ante: { type: 'bb' as const, amount: 1 }, openBb: 2, sbLimp: true }, r = await pre(own, 2), jam = r.vsRaise[5]!, a = jam.actions.indexOf('allin'), range = Array.from(jam.freq[a]), node = r.vsResponderJam[5]!, c = node.actions.indexOf('call');
  console.log('B: BTN 18bb jam range over the LJ open', (100 * W(range)).toFixed(1) + '%');
  for (const open of [2, 6, 8, 10]) {
    const pot = 2.5 + open + 18, call = 18 - open, out: string[] = [];
    HAND_CLASSES.forEach((x, h) => { const e = vsRange(m, h, range)[1], real = e * (pot + call) - call, model = node.ev[c][h] - node.ev[1 - c][h]; if (Math.sign(real) !== Math.sign(model) && Math.abs(real) > 0.8 && Math.abs(model) > 0.8) out.push(`${x.label} real ${real.toFixed(1)} model ${model.toFixed(1)}`); });
    console.log(`  open ${open}bb: needs ${(100 * call / (pot + call)).toFixed(0)}% equity; hands with the verdict on call/fold turned round by more than 0.8bb both ways: ${out.length} ${out.slice(0, 40).join(', ')}`);
  }
}
// C
for (const [name, k, eff] of [['UTG', 0, 13], ['LJ', 2, 13], ['CO', 4, 14], ['BTN', 5, 14], ['SB', 6, 14]] as const) {
  const stacks = Array(8).fill(30); stacks[k] = eff;
  const p = table(stacks, 7), sol = solveMultiPushFold(m, p.game, { evs: false, maxIterations: 300 }), own = { n: 8, stackBb: 30, stacks, ante: { type: 'bb' as const, amount: 1 }, openBb: 2, sbLimp: true }, r = await pre(own, k);
  const push = sol.push[k], a = r.open.actions.indexOf('allin'), f = (w: string) => { const i = r.open.actions.indexOf(w as never); return i < 0 ? 0 : 100 * W(r.open.freq[i]); }, node = r.vsJam[7]!, c = node.actions.indexOf('call');
  const { live } = posts({ stacks, ante: p.game.ante }), pot = eff + 1 + 1 + (k === 6 ? 0 : 0.5), call = Math.min(eff, live[7]) - 1, bad: string[] = [];
  HAND_CLASSES.forEach((x, h) => { const e = vsRange(m, h, push)[1], real = e * (pot + call) - call, model = node.ev[c][h] - node.ev[1 - c][h]; if (Math.sign(real) !== Math.sign(model) && Math.abs(real) + Math.abs(model) > 0.6) bad.push(`${x.label} real ${real.toFixed(2)} graded ${model.toFixed(2)}`); });
  console.log(`C: ${name} ${eff}bb: villain jams ${(100 * W(push)).toFixed(1)}% (all of his range). Solution used to grade the BB: jam ${a < 0 ? 0 : f('allin').toFixed(1)}%, raise ${f('raise').toFixed(1)}%, limp ${f('call').toFixed(1)}%. BB calls turned round: ${bad.length} ${bad.slice(0, 25).join(', ')}`);
}
