// Does the record of "Gặp shove và call" deal the same decision again, for every seat and format, with the solution of the hero's own seat?
// npx vite-node qa/scripts/r15-redo.mts [tables=12]
import { rng } from '../../src/lib/cards';
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { realStrategy } from '../../src/lib/shortRanges';
import { dealOvercall, overcallStarts, overcallTable, redoOf, redoPlan } from '../../src/lib/overcallDrill';
import { drillRecord, drillStageOf } from '../../src/lib/drill';
import { overcallEv } from '../../src/lib/overcall';
import { sitePreset, withEventType, withFieldSize } from '../../src/lib/tournament';
import { defaultRunConfig, resolveHand } from '../../src/lib/tourneyRun';
import { shippedTieMatrix } from '../../tests/helpers';
const m = shippedTieMatrix(), n = +(process.argv[2] ?? 12); let hands = 0, bad = 0, evBad = 0, second = 0, longest = 0;
for (const type of ['freezeout', 'pko', 'satellite', 'sng'] as const) for (const size of [6, 9] as const) {
  const base = withEventType({ ...withFieldSize(sitePreset('gg'), 1000), tableSize: size }, type), ss = overcallStarts(base);
  for (let k = 0; k < n; k++) {
    const start = ss[k % ss.length], rand = rng(900 + k), t = overcallTable(base, { ...defaultRunConfig(base), start }, rand);
    if (t.plan.stacks.length < 3) continue;
    const sol = { ...realStrategy(t.plan.game, solveMultiPushFold(m, t.plan.game, { evs: true })) }, d = dealOvercall(t, sol as never, rand); if (!d) continue;
    hands++;
    const rec = JSON.parse(JSON.stringify(drillRecord({ ...d.plan, stage: drillStageOf(d.plan.settings.stage) }, d.turn.stop, d.plan.cls[d.plan.heroPos], { action: 'play', grade: 'blunder', lossBb: 2, stakeBb: 5, lossShare: null } as never, 'x', new Date(), { others: d.turn.others, redo: redoOf(t.seed, start, d.plan) })));
    longest = Math.max(longest, JSON.stringify(rec.spot).length);
    const a = redoPlan(base, rec); if (!a) { bad++; console.log('no replay', type, size, start); continue; }
    const turn = resolveHand(a.plan, sol as never); if (JSON.stringify(turn) !== JSON.stringify(d.turn) || JSON.stringify(a.plan) !== JSON.stringify(d.plan)) { bad++; console.log('other hand', type, size, start); }
    const e1 = overcallEv(d.plan, sol as never, d.turn), e2 = overcallEv(a.plan, sol as never, turn); if (e1?.diff !== e2?.diff) evBad++;
    const c1 = resolveHand(d.plan, sol as never, ['play']), c2 = resolveHand(a.plan, sol as never, ['play']); if (c1.stop) second++; if (JSON.stringify(c1) !== JSON.stringify(c2)) { bad++; console.log('other end', type, size, start); }
  }
}
console.log({ hands, bad, evBad, second, longest });
