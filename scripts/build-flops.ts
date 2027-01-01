// Solves the flops of the bot game (T-11a): public/flops/<contentId>/<spot>-<srp|3bp|limp|iso>-NN.json and src/lib/play/flopSetId.ts.
// Deterministic (iteration counts, never time limits). About 8 hours in all on 4 cores (a limped rainbow flop takes 15 minutes and 1.5 GB).
// Faster: a one-off GitHub Actions workflow with 18 shards running `--worker <name>` took 25 minutes (docs/BOTS.md).
//
//   npm run build:flops                 # what is missing in the build folder, then publish; resumes after an interruption
//   npm run build:flops -- --jobs 2
//
// Rebuild when the preflop grid, the spots (spots.ts), the bots' flaws (bots.ts), the flop tree, the postflop solver or the format change: delete
// bench/results/flops first (tests/play-flops.test.ts compares the shipped ranges with the preflop grid). The folder is
// named by the content of its files, which are served as immutable.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { withTies } from '../src/lib/chips';
import equityMatrix from '../src/lib/equity-matrix.json';
import tieMatrix from '../src/lib/equity-ties.json';
import { flopRanges } from '../src/lib/play/bots';
import { encodeFlop, flopClasses, flopFileName, sampleFlops } from '../src/lib/play/flopSet';
import { FLOP_MAX_ITERATIONS, FLOP_TARGET, flopsOf, flopConfig, FLOP_SPOTS, playGame } from '../src/lib/play/spots';
import { classesToCombos, PostflopEngine, runSolve } from '../src/lib/postflop/postflop';
import { fnv1a64 } from '../src/lib/preflopGrid';
import { PREFLOP_GRID_ID } from '../src/lib/preflopGridId';
import { preflopService } from '../src/lib/preflopService';
import { loadEquityMatrix } from '../src/lib/pushfold';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TMP = join(ROOT, 'bench/results/flops');
const OUT = join(ROOT, 'public/flops');
const argv = process.argv.slice(2);
const opt = (name: string) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : undefined; };

const classes = flopClasses();
const jobs = FLOP_SPOTS.flatMap((spot, s) => spot.pots.flatMap((pot, p) =>
  // another offset per pot: more different boards over the whole set
  sampleFlops(flopsOf(pot), ((2 * s + p) * 0.37 + 0.2) % 1, classes).map((flop, i) => ({ spot, pot, flop, name: flopFileName(spot, pot, i) }))));
const fileOf = (name: string) => join(TMP, `${name}.json`);

async function work(names: string[]) {
  const m = withTies(loadEquityMatrix(equityMatrix as Parameters<typeof loadEquityMatrix>[0]), tieMatrix as Parameters<typeof withTies>[1]);
  const service = preflopService({
    m,
    fetchFile: async (name) => JSON.parse(readFileSync(join(ROOT, 'public/preflop', PREFLOP_GRID_ID, `${name}.json`), 'utf8')),
  });
  const module = new WebAssembly.Module(readFileSync(join(ROOT, 'src/lib/postflop/solver.wasm')));
  for (const j of jobs.filter((x) => names.includes(x.name))) {
    const t0 = Date.now(), game = playGame(j.spot);
    const covers = [];
    for (const stackBb of j.spot.covers ?? []) covers.push(await service.get({ ...game, stackBb }, j.spot.opener));
    const r = flopRanges(m, j.spot, await service.get(game, j.spot.opener), j.pot, covers);
    if (!r) throw new Error(`${j.name}: no such pot`);
    const s = r.spot;
    const solve = new PostflopEngine(module, true).create(flopConfig(s, j.pot, j.flop));
    runSolve(solve, { maxIterations: FLOP_MAX_ITERATIONS, targetExploitability: FLOP_TARGET, step: 5 });
    const file = encodeFlop(solve, j.flop, s.pot, s.stack, r.bots.map((b) => ({ ...b, range: classesToCombos(b.range) })), !s.oopRaised);
    writeFileSync(`${fileOf(j.name)}.tmp`, JSON.stringify(file));
    renameSync(`${fileOf(j.name)}.tmp`, fileOf(j.name));
    console.log(`${j.name} ${file.flop} ${file.iterations} it, ${file.exploitability}% pot, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  }
}

async function main() {
  mkdirSync(TMP, { recursive: true });
  const todo = jobs.filter((j) => !existsSync(fileOf(j.name)));
  const n = Math.max(1, Number(opt('jobs') ?? 4));
  console.log(`${todo.length} of ${jobs.length} flops to solve`);
  // one flop per process: a wasm memory never shrinks
  const next = async (): Promise<void> => {
    const j = todo.shift();
    if (!j) return;
    await new Promise<void>((ok, fail) => {
      spawn(process.execPath, [join(ROOT, 'node_modules/vite-node/dist/cli.mjs'), join(ROOT, 'scripts/build-flops.ts'), '--worker', j.name], { stdio: 'inherit' })
        .on('exit', (code, signal) => (code === 0 ? ok() : fail(new Error(`${j.name} failed (${signal ?? code})`)))); // a worker killed for memory has a signal and no code
    });
    return next();
  };
  await Promise.all(Array.from({ length: n }, next));
  const texts = jobs.map((j) => [j.name, readFileSync(fileOf(j.name), 'utf8')] as const);
  const id = fnv1a64(texts.map(([name, text]) => `${name}\n${text}`).join('\n'));
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(join(OUT, id), { recursive: true });
  for (const [name, text] of texts) writeFileSync(join(OUT, id, `${name}.json`), text);
  writeFileSync(join(ROOT, 'src/lib/play/flopSetId.ts'), `// Written by scripts/build-flops.ts: the folder of the shipped flops (hash of their contents).\nexport const FLOP_SET_ID = '${id}';\n`);
  console.log(`public/flops/${id}: ${texts.length} files, ${(texts.reduce((s, [, t]) => s + t.length, 0) / 1e6).toFixed(1)} MB`);
}

const worker = opt('worker');
await (worker ? work([worker]) : main());
