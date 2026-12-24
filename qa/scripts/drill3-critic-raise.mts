// DRILL-3 poker-critic: Cấp 1 "clear" answers (chipEV push/fold, equal stacks) against the raise / jam / fold tree (8-max, BB ante 1).
import { heroDiffBb } from '../../src/lib/drill';
import { clearSides } from '../../src/lib/drillLevel';
import { HAND_CLASSES } from '../../src/lib/hands';
import { solvePreflopOpener } from '../../src/lib/preflop';
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { STUDY_SOLVE, studyReport } from '../../src/lib/study';
import { m } from '../../tests/helpers';
const L = HAND_CLASSES.map((h) => h.label);
for (const S of [10, 11.5, 13]) for (const k of [5, 6]) {
  const g = { stacks: new Array(8).fill(S), ante: { type: 'bb' as const, amount: 1 }, mode: 'chipEV' as const };
  const r = studyReport(m, g, solveMultiPushFold(m, g, { ...STUDY_SOLVE, fromSeat: k }), { action: 'open', hero: k, opener: k });
  const c = clearSides(r), t = solvePreflopOpener(m, { n: 8, stackBb: S, ante: { type: 'bb', amount: 1 }, openBb: 2 }, k).open;
  const folded = c.play.filter((h) => t.freq[0][h] > 0.5), opened = c.fold.filter((h) => t.freq[0][h] < 0.5);
  const jam = t.actions.indexOf('allin'); const wrongJam = c.play.filter((h) => t.ev[jam][h] < t.ev[0][h]);
  const raised = c.play.filter((h) => t.ev[t.actions.indexOf('raise')][h] - t.ev[jam][h] > 0.3);
  console.log(`${S}bb ${k === 5 ? 'BTN' : 'SB'}: taught shoves ${c.play.length}, folded by the raise tree: ${folded.map((h) => L[h]).join(' ') || '-'}; jam worse than fold there: ${wrongJam.length}; raise better than jam by >0.3bb: ${raised.map((h) => L[h]).join(' ') || '-'} | taught folds ${c.fold.length} (least ${Math.max(...c.fold.map((h) => heroDiffBb(r, h))).toFixed(2)}), opened by the raise tree: ${opened.map((h) => L[h]).join(' ') || '-'}`);
}
