// poker-critic B-4: per-stack frequencies of flagged non-monotone classes, and solve convergence.
import { HAND_BY_LABEL } from '../../src/lib/hands';
import { loadEquityMatrix, EquityMatrixData } from '../../src/lib/pushfold';
import { withTies, TieMatrixData, solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { CHART_GRID, chartGame } from '../../src/lib/nashChart';
import matrixData from '../../src/lib/equity-matrix.json';
import tieData from '../../src/lib/equity-ties.json';
const m = withTies(loadEquityMatrix(matrixData as EquityMatrixData), tieData as TieMatrixData);
const n = Number(process.argv[2] ?? 9); const at = process.argv[3] ?? 'none'; const amt = Number(process.argv[4] ?? 0);
const seat = Number(process.argv[5] ?? 0); const hands = (process.argv[6] ?? '99,55,A5s,AJo').split(',');
const target = Number(process.argv[7] ?? 0.002);
const STK = process.env.STACKS ? process.env.STACKS.split(",").map(Number) : CHART_GRID;
for (const s of STK) {
  const r = solveMultiPushFold(m, chartGame({ n, ante: { type: at as any, amount: amt } }, s), { target });
  console.log(`${s}bb it=${r.iterations[seat]} conv=${r.converged} expl=${r.exploitabilityBySeat[seat].toExponential(2)} ` + hands.map((h) => `${h}:${r.push[seat][HAND_BY_LABEL.get(h)!.index].toFixed(2)}`).join(' '));
}
