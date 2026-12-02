// QA B-3 simplify: solver output snapshot (run before/after a refactor and diff):
// npx vite-node qa/scripts/b3-simplify-snapshot.mts > out.json
import { createHash } from 'node:crypto';
import matrixData from '../../src/lib/equity-matrix.json';
import tieData from '../../src/lib/equity-ties.json';
import { loadEquityMatrix, solvePushFold } from '../../src/lib/pushfold';
import { gameFromSettings, solveMultiPushFold, withTies } from '../../src/lib/pushfoldMulti';
import { sitePreset, withEventType, withStage, withTableSize } from '../../src/lib/tournament';

const m = loadEquityMatrix(matrixData);
const mt = withTies(m, tieData);
const uni = { stackSource: 'uniform' as const, uniformBb: 10, pko: false };
const cases = {
  chip9x10: gameFromSettings(withTableSize(sitePreset('stars'), 9), { ...uni, mode: 'chipEV' }),
  icmBubble: gameFromSettings(withTableSize(withStage(withEventType(sitePreset('stars'), 'freezeout'), 'bubble'), 9), { ...uni, mode: 'icm' }),
  pkoSeats: gameFromSettings({ ...sitePreset('gg'), stacks: [0.8, 10, 12, 9, 15, 20, 1, 11] }, { mode: 'chipEV', stackSource: 'settings', uniformBb: 10, pko: true }),
  pkoSeatsIcm: gameFromSettings({ ...sitePreset('gg'), stacks: [0.8, 10, 12, 9, 15, 20, 1, 11] }, { mode: 'icm', stackSource: 'settings', uniformBb: 10, pko: true }),
};
const out: Record<string, unknown> = {};
for (const [name, sg] of Object.entries(cases)) {
  const { chipValue: _cv, ...r } = solveMultiPushFold(mt, sg.game) as any;
  const s = JSON.stringify({ sg, r });
  const rounded = JSON.stringify({ sg, r: { ...r, exploitability: r.exploitability.toPrecision(6), exploitabilityBySeat: r.exploitabilityBySeat.map((x: number) => x.toPrecision(6)), reach: r.reach.map((x: number) => x.toPrecision(9)) } });
  out[name] = { hash: createHash('sha256').update(s).digest('hex').slice(0, 16), rounded: createHash('sha256').update(rounded).digest('hex').slice(0, 16), expl: r.exploitability, it: r.iterations, push0: r.push[0].slice(0, 5) };
}
const hu = solvePushFold(m, 10, 1000);
out.hu10 = createHash('sha256').update(JSON.stringify(hu)).digest('hex').slice(0, 16);
console.log(JSON.stringify(out, null, 1));
