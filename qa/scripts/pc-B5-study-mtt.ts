// poker-critic B-5: MTT bubble / PKO study spots built from the settings (studyGames), display units, bounty effect.
import { HAND_CLASSES, HAND_BY_LABEL } from '../../src/lib/hands';
import { loadEquityMatrix, EquityMatrixData } from '../../src/lib/pushfold';
import { withTies, TieMatrixData, solveMultiPushFold, bountyBb } from '../../src/lib/pushfoldMulti';
import { studyGames, studyReport, strategyDiff, formatDiff, formatEv, poolInBuyIns, borderline, StudyChoice } from '../../src/lib/study';
import { sitePreset, withStage, setFieldSize } from '../../src/lib/tournament';
import matrixData from '../../src/lib/equity-matrix.json';
import tieData from '../../src/lib/equity-ties.json';
const m = withTies(loadEquityMatrix(matrixData as EquityMatrixData), tieData as TieMatrixData);
const I = (l: string) => HAND_BY_LABEL.get(l)!.index;
const L = (h: number) => HAND_CLASSES[h].label;
const run = (label: string, s: any, choice: StudyChoice, compare: any, hands: string[]) => {
  const sp = studyGames(s, choice, compare);
  if (sp.errors.length) { console.log(label, 'ERR', sp.errors); return; }
  const t0 = Date.now();
  const reps = sp.games.map((g) => studyReport(m, g.game, solveMultiPushFold(m, g.game, { evs: true }), sp.node));
  const pool = poolInBuyIns(s);
  console.log(`\n== ${label} (${Date.now() - t0} ms) stacks ${reps[0].stacks.join('/')} node ${JSON.stringify(sp.node)} labels ${sp.labels.join(' vs ')} pool ${pool}`);
  if (reps.length === 2) { const d = strategyDiff(reps[0].freq, reps[1].freq); console.log(`  range ${d.pctA.toFixed(1)}% -> ${d.pctB.toFixed(1)}%; onlyA ${d.onlyA.map(L).join(' ')}; onlyB ${d.onlyB.map(L).join(' ')}`); }
  for (const r of reps) {
    console.log(`  [${r.mode}${r.bounty ? '+b' : ''}] conv ${r.converged} expl ${r.exploitability.toFixed(4)} chipValue ${r.chipValue.toExponential(3)} BF ${r.bf.map((b) => `${r.labels[b.vs]}:${b.bf.toFixed(2)}`).join(' ')}`);
    for (const l of hands) { const h = I(l); console.log(`    ${l} f=${r.freq[h].toFixed(2)} EV=${formatEv(r, r.evAction[h], pool)} fold=${formatEv(r, r.evFold[h], pool)} diff=${formatDiff(r, r.diffBb[h], pool)} eq=${r.equity[h].toFixed(3)}${r.pCalled ? ' pC=' + r.pCalled[h].toFixed(2) : ''}`); }
    console.log('    borderline', borderline(r, 6).map((h) => `${L(h)}(${r.freq[h].toFixed(2)},${r.diffBb[h].toFixed(3)})`).join(' '));
  }
};
const ch = (p: Partial<StudyChoice>): StudyChoice => ({ mode: 'icm', stackSource: 'settings', uniformBb: 10, pko: false, action: 'call', heroFromBb: 0, openerFromBb: 2, ...p });
// stars 9-max reentry, 1000 entries, bubble; per-seat stacks (order = seats 1..9, button seat 1)
let s: any = withStage(sitePreset('stars'), 'bubble');
s = { ...s, stacks: [14, 9, 22, 35, 6, 18, 12, 40, 25], heroSeat: 3, buttonSeat: 1 };
console.log('stars bubble playersLeft', s.playersLeft, 'paid', s.payouts.length, 'avg', s.avgStackBb);
run('stars bubble BB(22) call vs BTN(14)', s, ch({}), 'icm', ['AA', 'AQo', 'ATo', '99', '66', 'KQs']);
run('stars bubble SB(9) open shove', s, ch({ action: 'open', heroFromBb: 1 }), 'icm', ['AA', 'K9o', 'Q8s', '76s', 'J4o']);
const big = setFieldSize ? setFieldSize(s, 10000) : { ...s, fieldSize: 10000 };
run('10000-field bubble BB call vs BTN (units)', { ...withStage(big, 'bubble'), stacks: s.stacks, heroSeat: 3, buttonSeat: 1 }, ch({}), 'none', ['AQo', 'ATo']);
// gg PKO 8-max mid stage; seat stacks with covering / covered spots; bounties
let g: any = withStage(sitePreset('gg'), 'mid');
g = { ...g, stacks: [12, 30, 8, 15, 20, 10, 25, 18], bounties: [1, 2, 1, 1.5, 1, 1, 3, 1], heroSeat: 3, buttonSeat: 1 };
console.log('\nbountyBb (1x)', bountyBb(g), 'bounty settings', JSON.stringify(g.bounty));
run('gg PKO BB(15, covers BTN 12) call vs BTN', g, ch({ mode: 'chipEV', pko: true }), 'bounty', ['AA', 'A9o', 'K9o', 'Q8s', '55', 'J7s', '74o']);
run('gg PKO BB(15) call vs BTN, ICM', g, ch({ mode: 'icm', pko: true }), 'bounty', ['A9o', 'K9o', '55']);
run('gg PKO SB(8 covered by BB 15) open', g, ch({ mode: 'chipEV', pko: true, action: 'open', heroFromBb: 1 }), 'bounty', ['K9o', 'Q5s', '74o']);
