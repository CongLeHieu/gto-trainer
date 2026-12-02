// B-4 simplify: snapshot of buildNashChart outputs (small grids) + one full HU regeneration, to compare before/after.
import { writeFileSync } from 'node:fs';
import { loadEquityMatrix, EquityMatrixData } from '../../src/lib/pushfold';
import { TieMatrixData, withTies } from '../../src/lib/pushfoldMulti';
import { buildNashChart, encodeChartFile } from '../../src/lib/nashChart';
import matrixData from '../../src/lib/equity-matrix.json';
import tieData from '../../src/lib/equity-ties.json';

const m = withTies(loadEquityMatrix(matrixData as EquityMatrixData), tieData as TieMatrixData);
const out = {
  six: buildNashChart(m, { n: 6, ante: { type: 'bb', amount: 0.5 } }, { grid: [3, 7.5, 12, 20] }),
  four: buildNashChart(m, { n: 4, ante: { type: 'classic', amount: 0.2 } }, { grid: [1, 5, 9.5] }),
  huFile: encodeChartFile(buildNashChart(m, { n: 2, ante: { type: 'none', amount: 0 } })),
};
writeFileSync(process.argv[2], JSON.stringify(out));
