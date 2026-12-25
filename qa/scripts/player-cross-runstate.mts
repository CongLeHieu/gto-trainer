// Finds stored-run states ("gto.tourneyRun") that lead the real screen to poker-critic-drills P-1 (forced blind behind shove + call) and P-3 (big hand behind shove + call); prints them as JSON
import { writeFileSync } from 'node:fs';
import { shippedTieMatrix } from '../../tests/helpers';
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { dealPlan, defaultRunConfig, resolveHand, startRun, heroSeat, RunState } from '../../src/lib/tourneyRun';
import { sitePreset, withEventType } from '../../src/lib/tournament';
import { HAND_CLASSES } from '../../src/lib/hands';
import { evaluate } from '../../src/lib/evaluator';
const m = shippedTieMatrix(), base = withEventType(sitePreset('gg'), 'freezeout');
const make = (heroBb: number, others: number[]): RunState => {
  const st = startRun(base, { ...defaultRunConfig(base), start: 'nearBubble', model: 'chipEV', avgBb: 15 }, 5); const n = st.seats.length, h = heroSeat(st);
  st.seats.forEach((s, i) => { if (s) s.chips = i === h ? heroBb : others[(i - h - 1 + n) % n]; }); st.button = (h - 2 + n) % n; return st; };
const out: any = {};
for (const [k, heroBb] of [['p1', 1.5], ['p3', 25]] as const) {
  const st = make(heroBb, [9, 12, 10, 11, 14, 10, 13]); let p = dealPlan(structuredClone(st)); const s: any = solveMultiPushFold(m, p.game, { maxIterations: 400, target: 0.002 });
  for (let seed = 1; seed < 400000 && !out[k]; seed++) { const t = structuredClone(st); t.rng = seed; p = dealPlan(t);
    if (HAND_CLASSES[p.cls[p.heroPos]].label !== (k === 'p1' ? 'AA' : 'KK')) continue;
    const r: any = resolveHand(p, s); if (r.stop || r.caller === null || r.caller === p.heroPos) continue;
    const sc = p.cards.map((c) => evaluate([...c, ...p.board])); if (sc[p.heroPos] <= Math.max(sc[r.shover], sc[r.caller])) continue;
    const t2 = structuredClone(st); t2.rng = seed; out[k] = t2; console.log(k, seed, 'hero best hand; shover', p.labels[r.shover], 'caller', p.labels[r.caller], 'forced', s.forced?.[r.shover]?.[p.heroPos], 'final hero', r.final[p.heroPos]); }
}
writeFileSync('/tmp/runs.json', JSON.stringify(out));
