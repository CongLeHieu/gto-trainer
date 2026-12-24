// QA T-7 tester: engine probes with a fake strategy. Usage: npx vite-node qa/scripts/t7-tester-probe.mts
import { HAND_CLASSES } from '../../src/lib/hands';
import { dealPlan, finishHand, resolveHand, startRun, defaultRunConfig, playersLeft, heroSeat, RunState, RunStrategy, RunConfig, RunStart } from '../../src/lib/tourneyRun';
import { sitePreset, withEventType, withFieldSize, withTableSize, TableSize } from '../../src/lib/tournament';

function fake(n: number, open = 0.3, call = 0.12): RunStrategy {
  const rank = HAND_CLASSES.map((h) => h.index).sort((a, b) => ((a / 13 | 0) + (a % 13)) - ((b / 13 | 0) + (b % 13)));
  const top = (s: number) => { const r = new Array(169).fill(0); rank.slice(0, Math.round(s * 169)).forEach((i) => { r[i] = 1; }); return r; };
  return { push: Array.from({ length: n }, () => top(open)), call: Array.from({ length: n }, (_, k) => Array.from({ length: n }, (_, j) => (j > k ? top(call) : []))), forced: Array.from({ length: n }, () => new Array(n).fill(false)) };
}
const chips = (st: RunState) => st.seats.reduce((a, x) => a + (x?.chips ?? 0), 0) + st.fieldChips;
const issues: Record<string, { n: number; ex: string }> = {};
const note = (k: string, ex: string) => { issues[k] ??= { n: 0, ex }; issues[k].n++; };
const finishes: Record<string, number> = {};
for (const ev of (process.env.EV ? [process.env.EV] : ["freezeout", "satellite"]) as ("freezeout"|"satellite")[]) for (const ts of [2, 6, 9] as TableSize[]) for (const start of ['mid', 'nearBubble', 'bubble', 'ftBubble', 'finalTable'] as RunStart[]) {
  const s = withTableSize(withEventType(withFieldSize(sitePreset('gg'), 200), ev), ts);
  for (let seed = 1; seed <= 40; seed++) {
    const c: RunConfig = { ...defaultRunConfig(s), start, speed: 'hyper' };
    let st: RunState;
    try { st = startRun(s, c, seed); } catch (e) { note(`start-throw ${ev} ${start}`, String(e)); break; }
    if (Math.abs(chips(st) - st.total) > 1e-6) note('start-chips', `${ev} ts${ts} ${start} ${seed}`);
    const total0 = st.total;
    while (!st.finish) {
      const plan = dealPlan(st);
      const strat = fake(plan.stacks.length);
      let res = resolveHand(plan, strat);
      if (res.stop) res = resolveHand(plan, strat, Math.random() < 0.5 ? 'play' : 'fold');
      if (res.stop) throw new Error('twice');
      const fcBefore = st.fieldCount;
      st = finishHand(st, plan, res);
      if (st.finish) break;
      const tag = `${ev} ts${ts} ${start} seed${seed} hand${st.no}`;
      if (Math.abs(chips(st) - total0) > 1e-6 * total0) { note(`chips-not-conserved ts${ts}`, `${tag} chips=${chips(st)} total=${total0} fieldBefore=${fcBefore} fieldNow=${st.fieldCount}`); break; }
      if (st.seats.filter(Boolean).length < 2) note('table<2', tag);
      if (st.seats.some((x) => x && x.chips <= 1e-9)) note('zero-chip-seat', tag);
      if (st.fieldCount > 0 && st.fieldChips / st.fieldCount < 0.05) note('field-tiny-avg', `${tag} ${st.fieldChips}/${st.fieldCount}`);
    }
    if (st.finish) finishes[`${ev} ts${ts} ${start} ${st.finish.won ? 'won' : st.finish.seat ? 'seat' : 'bust'}`] = (finishes[`${ev} ts${ts} ${start} ${st.finish.won ? 'won' : st.finish.seat ? 'seat' : 'bust'}`] ?? 0) + 1;
    if (st.finish && st.finish.won && Math.abs(chips(st) - total0) > 1e-6 * total0) note('won-without-all-chips', `${ev} ts${ts} ${start} seed${seed} chips=${chips(st)} total=${total0}`);
    if (st.finish && st.finish.won && st.seats.filter(Boolean).length !== 1) note('won-but-table-not-alone', `${ev} ts${ts} ${start} seed${seed}`);
  }
}
console.log(JSON.stringify(issues, null, 1));
console.log(JSON.stringify(finishes, null, 1));
