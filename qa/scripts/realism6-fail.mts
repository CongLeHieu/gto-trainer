// Final check of realism-6. R-3: every solve of the flop (or turn) fails, the hand must still end with all turns asked. R-1: an own 3-bet near the solution's size has a loss. Chips are checked.
// npx vite-node qa/scripts/realism6-fail.mts <hands> <seed>
import { playTable } from '../../src/lib/play/tableHand';
import { tableRecord } from '../../src/lib/play/tableRun';
import { dealPlan, defaultRunConfig, startRun } from '../../src/lib/tourneyRun';
import { sitePreset, withEventType, withFieldSize } from '../../src/lib/tournament';
import { nodeDeps, preflopOf } from '../../tests/playHelpers';
void tableRecord;
const [N, seed] = process.argv.slice(2).map(Number), base = withEventType(withFieldSize(sitePreset('gg'), 1000), 'freezeout'), until = Date.now() + 90000, c: Record<string, number> = {}, inc = (k: string) => { c[k] = (c[k] ?? 0) + 1; };
for (let h = 0; h < N && Date.now() < until; h++) {
  const st = startRun(base, { ...defaultRunConfig(base), start: 'mid', avgBb: 10, model: 'chipEV' }, seed * 1000 + h), d = dealPlan(st), stacks = Array(8).fill(30), plan = { ...d, stacks, heroPos: h % 2 ? 7 : 5, game: { ...d.game, stacks } };
  const failAt = h % 4 < 2 ? 3 : 4, ok = nodeDeps(() => 0, { iterations: 6 }).solve; let asks = 0;
  const v = await playTable(plan, { openBb: 2, sbLimp: true }, { preflop: preflopOf, show: () => {}, solve: (async (x: never, l: never) => { if ((x as { board: number[] }).board.length >= failAt) throw new Error('memory'); return ok(x, l); }) as never,
    choose: async (x) => { asks++; const a = x.ask!, o = a.options, r = o.find((y) => y.kind === 'raise'); if (a.street === 'preflop' && r && a.size && x.acts.some((y) => /Raise/.test(y.text)) && h % 3 === 0) { const to = Math.round(10 * parseFloat(r.label.split(' ')[1]) * 1.08) / 10; return { to }; } return Math.max(0, o.findIndex((y) => y.kind === 'check' || y.kind === 'call')); } });
  inc('hands'); const sum = v.result!.final.reduce((a, x) => a + x, 0); if (Math.abs(sum - 240) > 1e-6) inc('CHIPS WRONG'); if (v.acts.filter((a) => a.seat === plan.heroPos).length !== asks) inc('AUTO ACTION');
  if (v.decisions.some((x) => x.reason?.includes('máy không giải'))) inc(`played on after a failed ${failAt === 3 ? 'flop' : 'turn'}`);
  for (const x of v.decisions) { if (x.grade) inc(Number.isFinite(x.lost) ? 'graded with a loss' : 'GRADED WITHOUT LOSS'); if (x.street === 'preflop' && x.chosen >= 3 && x.options[x.chosen].kind === 'raise') { inc(`own 3-bet: ${x.grade ? 'graded' : x.reason}`); } }
}
console.log(c);
