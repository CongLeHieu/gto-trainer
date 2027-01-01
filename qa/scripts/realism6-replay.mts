// Is a hand the same after a reload? The flop solve stops after 20 s, so its precision depends on how busy the device is.
// Same plan, same choices, two iteration counts (stand-ins for a fast and a busy device). npx vite-node qa/scripts/realism6-replay.mts <hands> <itA> <itB>
import { playTable, TableView } from '../../src/lib/play/tableHand';
import { dealPlan, defaultRunConfig, startRun } from '../../src/lib/tourneyRun';
import { sitePreset, withEventType, withFieldSize } from '../../src/lib/tournament';
import { nodeDeps, preflopOf } from '../../tests/playHelpers';
const [N, A, B] = process.argv.slice(2).map(Number), base = withEventType(withFieldSize(sitePreset('gg'), 1000), 'freezeout');
let same = 0, diff = 0;
for (let id = 500; same + diff < N; id++) {
  const plan0 = dealPlan(startRun(base, { ...defaultRunConfig(base), start: 'mid', avgBb: 30, model: 'chipEV' }, id));
  // the hero in the BB with even stacks: many heads-up flops
  const stacks = Array(8).fill(30), plan = { ...plan0, stacks, heroPos: 7, game: { ...plan0.game, stacks } };
  const go = async (it: number, kept: number[] | null) => {
    const made: string[] = [], picks: number[] = [];
    const v: TableView = await playTable(plan, { openBb: 2, sbLimp: true }, { preflop: preflopOf, solve: nodeDeps(() => 0, { iterations: it }).solve, show: () => {}, choose: async (x) => {
      const o = x.ask!.options, want = o.findIndex((y) => y.kind === 'check' || y.kind === 'call'), i = kept && picks.length < kept.length && kept[picks.length] < o.length ? kept[picks.length] : want;
      picks.push(i); made.push(`${x.street} ${o[i].label}`); return i;
    } });
    return { v, made, picks };
  };
  const a = await go(A, null); if (a.v.acts.filter((x) => x.street === 'flop').length < 2 || new Set(a.v.acts.filter((x) => x.street === 'flop').map((x) => x.seat)).size !== 2) continue;
  const b = await go(B, a.picks), t = (x: typeof a) => x.v.acts.filter((y) => y.text !== 'Fold').map((y) => `${y.street[0]}:${y.seat === 7 ? '*' : ''}${y.text}`).join(', ');
  if (t(a) === t(b)) { same++; console.log("same", id); } else { diff++; console.log(`seed ${id}\n  ${A} iterations: ${t(a)}\n  ${B} iterations, the same answers by number: ${t(b)}`); }
}
console.log({ same, diff });
