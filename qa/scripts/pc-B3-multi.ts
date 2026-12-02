// poker-critic B-3: multiway push/fold audit (chipEV vs published charts, ICM bubble, PKO conversion).
import { loadEquityMatrix, solvePushFold } from '../../src/lib/pushfold';
import data from '../../src/lib/equity-matrix.json';
import { HAND_CLASSES, rangePercent } from '../../src/lib/hands';
import { solveMultiPushFold, MultiGame, gameFromSettings } from '../../src/lib/pushfoldMulti';
import { sitePreset, withEventType, withStage, withTableSize } from '../../src/lib/tournament';
const m = loadEquityMatrix(data as any);
const pct = (r: number[]) => rangePercent(r).toFixed(1);
const has = (r: number[], l: string) => r[HAND_CLASSES.findIndex((h) => h.label === l)].toFixed(2);
function show(title: string, g: MultiGame, extra = false) {
  const t0 = Date.now();
  const r = solveMultiPushFold(m, g);
  console.log(`\n== ${title} (${Date.now() - t0}ms, expl ${r.exploitability.toFixed(4)}, conv ${r.converged})`);
  const n = r.n;
  console.log('push%: ' + r.labels.slice(0, n - 1).map((l, k) => `${l} ${pct(r.push[k])}`).join(' | '));
  console.log('BB call vs: ' + r.labels.slice(0, n - 1).map((l, k) => `${l} ${pct(r.call[k][n - 1])}`).join(' | '));
  if (n > 2) console.log('SB call vs: ' + r.labels.slice(0, n - 2).map((l, k) => `${l} ${pct(r.call[k][n - 2])}`).join(' | '));
  if (extra) console.log('SB push 72o/K2o/Q5o:', has(r.push[n - 2], '72o'), has(r.push[n - 2], 'K2o'), has(r.push[n - 2], 'Q5o'), ' UTG A2o/K9s/22:', has(r.push[0], 'A2o'), has(r.push[0], 'K9s'), has(r.push[0], '22'));
  return r;
}
const s = (n: number, x: number) => Array(n).fill(x);
const BB1 = { type: 'bb' as const, amount: 1 };
const CL = (a: number) => ({ type: 'classic' as const, amount: a });
const NONE = { type: 'none' as const, amount: 0 };
const which = process.argv[2] ?? 'chip';
if (which === 'chip') {
  // HU consistency vs HU solver
  for (const S of [10, 15]) {
    const hu = solvePushFold(m, S, 5000);
    const mu = solveMultiPushFold(m, { stacks: [S, S], ante: NONE, mode: 'chipEV' });
    console.log(`HU ${S}bb no ante: HU-solver push ${pct(hu.push)} call ${pct(hu.call)} | multi push ${pct(mu.push[0])} call ${pct(mu.call[0][1])}`);
  }
  show('9-max 10bb no ante', { stacks: s(9, 10), ante: NONE, mode: 'chipEV' }, true);
  show('9-max 10bb classic 0.125', { stacks: s(9, 10), ante: CL(0.125), mode: 'chipEV' }, true);
  show('9-max 10bb BB ante 1', { stacks: s(9, 10), ante: BB1, mode: 'chipEV' }, true);
  show('9-max 15bb classic 0.125', { stacks: s(9, 15), ante: CL(0.125), mode: 'chipEV' });
  show('9-max 20bb classic 0.125', { stacks: s(9, 20), ante: CL(0.125), mode: 'chipEV' });
  show('3-handed 10bb no ante', { stacks: s(3, 10), ante: NONE, mode: 'chipEV' });
}
if (which === 'icm') {
  for (const stage of ['mid', 'bubble', 'ftBubble', 'finalTable'] as const) {
    let st = withStage(withEventType(sitePreset('stars'), 'freezeout'), stage);
    const sg = gameFromSettings(st, { mode: 'icm', stackSource: 'uniform', uniformBb: 10, pko: false });
    console.log(`\n[${stage}] playersLeft ${st.playersLeft} paid ${st.payouts.length} avg ${st.avgStackBb} field groups ${sg.fieldGroups} errors ${sg.errors}`);
    show(`ICM ${stage} 9x10bb`, sg.game);
  }
  show('ref chipEV 9x10bb BB ante', { stacks: s(9, 10), ante: BB1, mode: 'chipEV' });
}
if (which === 'pko') {
  for (const stage of ['early', 'mid', 'bubble'] as const) {
    const st = withStage(sitePreset('gg'), stage);
    const sg = gameFromSettings(st, { mode: 'chipEV', stackSource: 'uniform', uniformBb: 10, pko: true });
    const b = sg.game.bounty!;
    console.log(`\n[gg ${stage}] field ${st.fieldSize} left ${st.playersLeft} avg ${st.avgStackBb} -> bb/buy-in ${b.buyIn.toFixed(1)}, starting stack now ${(st.playersLeft * st.avgStackBb / st.fieldSize).toFixed(1)}bb, bounty cash ${(0.25 * b.buyIn).toFixed(1)}bb`);
    show(`PKO chipEV ${stage} 8x10bb`, sg.game, true);
    if (stage === 'mid') {
      // realistic: hero short 10bb, others 40bb (everyone else covers)
      const g2 = { ...sg.game, stacks: sg.game.stacks.map((_, i) => (i === 5 ? 10 : 40)) };
      show('PKO chipEV mid, BTN 10bb others 40bb', g2);
      show('chipEV no bounty, BTN 10bb others 40bb', { ...g2, bounty: undefined });
      const g3 = { ...sg.game, stacks: sg.game.stacks.map((_, i) => (i === 5 ? 40 : 10)) };
      show('PKO chipEV mid, BTN 40bb others 10bb', g3);
      const si = gameFromSettings(st, { mode: 'icm', stackSource: 'uniform', uniformBb: 10, pko: true });
      show('PKO ICM mid 8x10bb', si.game);
    }
  }
}
