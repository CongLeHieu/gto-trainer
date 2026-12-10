// Builds the shipped preflop grid (B-43, docs/PREFLOP.md §8): src/lib/preflop-charts/<file>.json, one file per grid
// game of src/lib/preflopGrid.ts (gridGames: tables × antes × opens × stacks, deduplicated across table sizes for the
// BB ante and no ante), every opener solved to GRID_TARGET and encoded with encodeOpener.
//
// Usage (from the repo root; about 10 min on 4 cores):
//   node node_modules/vite-node/vite-node.mjs scripts/build-preflop.ts               # every file, 4 processes
//   node node_modules/vite-node/vite-node.mjs scripts/build-preflop.ts --jobs 8      # every file, 8 processes
//   node node_modules/vite-node/vite-node.mjs scripts/build-preflop.ts pf-9-bb-1-o2-s25  # only these files
//
// Re-run whenever the preflop solver, the realization model, the equity / tie matrices or the encoding change, and bump
// GRID_VERSION (tests/b43-grid.test.ts checks the shipped files against the current code).
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { loadEquityMatrix, EquityMatrixData } from '../src/lib/pushfold';
import { TieMatrixData, withTies } from '../src/lib/chips';
import { solvePreflopOpener } from '../src/lib/preflop';
import { decodeOpener, encodeOpener, GridFile, gridFileHeader, gridFileName, gridGames, GRID_TARGET } from '../src/lib/preflopGrid';
import matrixData from '../src/lib/equity-matrix.json';
import tieData from '../src/lib/equity-ties.json';

const VITE_NODE = new URL('../node_modules/vite-node/vite-node.mjs', import.meta.url).pathname;
const SELF = new URL(import.meta.url).pathname;
const DIR = new URL('../src/lib/preflop-charts/', import.meta.url).pathname;
const args = process.argv.slice(2);
const jobsAt = args.indexOf('--jobs');
const jobs = jobsAt >= 0 ? Math.max(1, +args[jobsAt + 1] || 1) : Math.min(4, cpus().length);
const only = args.filter((a, i) => !a.startsWith('--') && (jobsAt < 0 || i !== jobsAt + 1));
// Biggest files first, so the processes finish together.
const games = gridGames().filter((g) => !only.length || only.includes(gridFileName(g))).sort((a, b) => b.n - a.n || b.stackBb - a.stackBb);
const unknown = only.filter((name) => !games.some((g) => gridFileName(g) === name));
if (unknown.length) {
  console.error(`not grid files: ${unknown.join(', ')}`);
  process.exit(1);
}

if (!only.length && jobs > 1) {
  // Parent: split the files round-robin over `jobs` child processes (each one solves its list sequentially).
  const t0 = performance.now();
  const runs = Array.from({ length: jobs }, (_, i) => games.filter((_, x) => x % jobs === i).map(gridFileName)).filter((l) => l.length)
    .map((list) => new Promise<number>((done) => {
      spawn(process.execPath, [VITE_NODE, SELF, ...list], { stdio: 'inherit' })
        .on('exit', (code) => done(code ?? 1));
    }));
  const codes = await Promise.all(runs);
  console.log(`${games.length} files in ${((performance.now() - t0) / 60000).toFixed(1)} min`);
  process.exit(codes.some((c) => c !== 0) ? 1 : 0);
}

mkdirSync(DIR, { recursive: true });
const m = withTies(loadEquityMatrix(matrixData as EquityMatrixData), tieData as TieMatrixData);
for (const g of games) {
  const t0 = performance.now();
  const file: GridFile = { ...gridFileHeader({ n: g.n, stackBb: g.stackBb, ante: g.ante, openBb: g.openBb }), openers: [] };
  for (let k = 0; k <= g.n - 2; k++) {
    const res = solvePreflopOpener(m, g, k, { target: GRID_TARGET });
    if (!res.converged) console.warn(`${gridFileName(g)} k=${k}: not converged (${res.exploitability.toFixed(5)} bb after ${res.iterations})`);
    const s = encodeOpener(g, res);
    // Exploitability of what is shipped (quantized, unreached rows folded), as the loader will report it.
    const shipped = solvePreflopOpener(m, g, k, { fixed: decodeOpener(g, k, s) }).exploitability;
    file.openers.push({ k, expl: +res.exploitability.toPrecision(3), qexpl: +shipped.toPrecision(3), it: res.iterations, s });
  }
  writeFileSync(`${DIR}${gridFileName(g)}.json`, JSON.stringify(file) + '\n');
  console.log(`${gridFileName(g)}: ${((performance.now() - t0) / 1000).toFixed(1)} s`);
}
