// T-7 poker-critic: edge cases of the run engine (tiny stacks with classic antes, button / blind rotation after a bust).
import { posts, stealStacks } from '../../src/lib/chips';
import { bustPlaces, dealPlan, defaultRunConfig, finishHand, startRun, RunState } from '../../src/lib/tourneyRun';
import { sitePreset, withEventType, withFieldSize } from '../../src/lib/tournament';

// 1. classic ante 0.125, UTG has 0.1bb, everyone folds to the BB.
const g = { stacks: [0.1, 10, 10, 10, 10], ante: { type: 'classic' as const, amount: 0.125 } };
const fin = stealStacks(g, 4, posts(g));
console.log('tiny-stack walk final', fin.map((x) => +x.toFixed(3)), 'busts', bustPlaces(g.stacks, fin, 50));

// 2. blind rotation: 4-handed final table, watch who posts BB each hand; bust the SB after hand 1.
const base = withEventType(withFieldSize(sitePreset('gg'), 100), 'freezeout');
let st: RunState = startRun(base, { ...defaultRunConfig(base), start: 'finalTable', avgBb: 15, model: 'chipEV' }, 5);
// keep 4 players
st.seats = st.seats.map((x, i) => (i < 4 ? x : null));
st.total = st.seats.reduce((a, x) => a + (x?.chips ?? 0), 0);
st.button = 0;
for (let h = 0; h < 4; h++) {
  const plan = dealPlan(st);
  const ids = plan.seat.map((i) => st.seats[i]!.id);
  console.log(`hand ${plan.no}: ${plan.labels.map((l, p) => `${l}=P${ids[p]}`).join(' ')}`);
  // everyone folds (walk), except on hand 1 the SB is made to bust by zeroing it
  const n = plan.stacks.length;
  const final = stealStacks({ stacks: plan.stacks, ante: plan.game.ante }, n - 1);
  if (h === 0) { const sb = n - 2; final[n - 1] += final[sb]; final[sb] = 0; }
  st = finishHand(st, plan, { shover: null, caller: null, acts: new Array(n).fill('fold'), final, winner: null, tie: false });
}
