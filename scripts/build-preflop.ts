// Builds the shipped preflop grid (docs/PREFLOP.md §8.3): public/preflop/<gridId>/pf-*.json (189 files, 945 opener
// sub-games) and src/lib/preflopGridId.ts. Deterministic: the same code gives byte-identical files.
//
// Usage (repo root):
//   npm run build:preflop                      # every file, 4 jobs (min(4, CPUs))
//   npm run build:preflop -- --jobs 2
//   npm run build:preflop -- --only pf-bb1-ring-o2-s25,pf-none-hu-o2-s40   # rebuild these into the current gridId dir
//   npm run build:preflop -- --check           # sizes + sanity dashboard + §5.4 bands of the shipped files, no solving
//
// Re-run whenever the solver, the realization model, the sizes rule, the matrices, the grid or the format change:
// tests/p3-grid.test.ts recomputes the fingerprint and fails until the grid is rebuilt and committed.
// Each file is built inside one child process (vite-node, --worker), so the output does not depend on --jobs; files
// are assigned longest-processing-time first on a static cost estimate (gridFileCost).
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { withTies } from '../src/lib/chips';
import { EquityMatrixData, loadEquityMatrix } from '../src/lib/pushfold';
import type { TieMatrixData } from '../src/lib/pushfoldMulti';
import matrixData from '../src/lib/equity-matrix.json';
import tieData from '../src/lib/equity-ties.json';
import {
  buildGridFile, gridBandFailures, gridDashboard, gridFileCost, gridFileSpecs, gridIdOf, OpenerBuildStats, preflopFingerprint,
} from '../src/lib/preflopGridBuild';
import { PREFLOP_GRID_ID } from '../src/lib/preflopGridId';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = join(ROOT, 'public/preflop');
const ID_FILE = join(ROOT, 'src/lib/preflopGridId.ts');
const SELF = join(ROOT, 'scripts/build-preflop.ts');
const VITE_NODE = join(ROOT, 'node_modules/vite-node/vite-node.mjs');

const argv = process.argv.slice(2);
const flag = (name: string) => argv.includes(`--${name}`);
const opt = (name: string) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : undefined; };
const m = withTies(loadEquityMatrix(matrixData as EquityMatrixData), tieData as TieMatrixData);
const specs = gridFileSpecs();

const kb = (b: number) => (b / 1024).toFixed(1);
const gz = (s: string | Buffer) => gzipSync(s, { level: 9 }).length;

/** Size table + sanity dashboard + §5.4 bands of a built directory; returns the number of band failures. */
function report(dir: string, gridId: string): number {
  const files = new Map<string, unknown>();
  let raw = 0, gzTot = 0;
  const sizes: [string, number, number][] = [];
  for (const s of specs) {
    const text = readFileSync(join(dir, `${s.name}.json`), 'utf8');
    files.set(s.name, JSON.parse(text));
    const r = Buffer.byteLength(text), z = gz(text);
    raw += r; gzTot += z;
    sizes.push([s.name, r, z]);
  }
  sizes.sort((a, b) => b[2] - a[2]);
  console.log('\n=== sizes (KB, gzip -9), largest first ===');
  for (const [name, r, z] of sizes) console.log(`${name.padEnd(28)} raw ${kb(r).padStart(6)}  gz ${kb(z).padStart(5)}`);
  console.log(`files ${sizes.length} · total raw ${kb(raw)} KB · total gz ${kb(gzTot)} KB · max gz ${kb(sizes[0][2])} KB (${sizes[0][0]})`);
  let worst = { v: 0, at: '' }, maxIt = { v: 0, at: '' };
  for (const [name, f] of files) {
    for (const o of (f as { openers: { k: number; iterations: number; decodedExploitability: number }[] }).openers) {
      if (o.decodedExploitability > worst.v) worst = { v: o.decodedExploitability, at: `${name} k=${o.k}` };
      if (o.iterations > maxIt.v) maxIt = { v: o.iterations, at: `${name} k=${o.k}` };
    }
  }
  console.log(`worst decoded exploitability ${worst.v} bb (${worst.at}) · most iterations ${maxIt.v} (${maxIt.at})`);
  const t0 = performance.now();
  const { lines, warnings } = gridDashboard(files, gridId);
  console.log('\n=== sanity dashboard (RFI %; BB defence % = all (call / 3-bet / jam)) ===');
  for (const l of lines) console.log(l);
  for (const w of warnings) console.log(`TREND WARNING ${w}`);
  const fails = gridBandFailures(files, gridId);
  console.log(`\n=== §5.4 bands (BB ante 1bb, open 2bb, 8-max, 25 / 40bb): ${fails.length ? `${fails.length} FAILURE(S)` : 'all pass'} ===`);
  for (const f of fails) console.log(`BAND FAIL ${f}`);
  console.log(`(dashboard ${((performance.now() - t0) / 1000).toFixed(1)} s)`);
  return fails.length;
}

function worker() {
  const dir = opt('dir')!, gridId = opt('grid-id')!, fingerprint = opt('fingerprint')!;
  const names = new Set(opt('files')!.split(','));
  for (const s of specs) {
    if (!names.has(s.name)) continue;
    const text = buildGridFile(m, s, gridId, fingerprint, (st) => process.stdout.write(`${JSON.stringify(st)}\n`));
    writeFileSync(join(dir, `${s.name}.json`), text);
  }
}

async function orchestrate() {
  const t0 = performance.now();
  const fingerprint = preflopFingerprint(m);
  const gridId = gridIdOf(fingerprint);
  const only = opt('only')?.split(',');
  const todo = only ? specs.filter((s) => only.includes(s.name)) : specs;
  if (only && todo.length !== only.length) throw new Error(`--only: unknown file(s) ${only.filter((n) => !specs.some((s) => s.name === n)).join(', ')}`);
  // --only rebuilds into the gridId directory in place (no cleanup); a full build goes through <gridId>.tmp.
  const dir = join(OUT, only ? gridId : `${gridId}.tmp`);
  if (!only) rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const jobs = Math.max(1, Math.min(Number(opt('jobs') ?? Math.min(4, availableParallelism())), todo.length));
  console.log(`fingerprint ${fingerprint} → gridId ${gridId}; ${todo.length} files, ${jobs} jobs`);
  // Longest processing time first.
  const shards = Array.from({ length: jobs }, () => ({ cost: 0, files: [] as string[] }));
  for (const s of [...todo].sort((a, b) => gridFileCost(b) - gridFileCost(a))) {
    const sh = shards.reduce((a, b) => (b.cost < a.cost ? b : a));
    sh.cost += gridFileCost(s);
    sh.files.push(s.name);
  }
  const stats: OpenerBuildStats[] = [];
  let done = 0;
  await Promise.all(shards.map((sh) => new Promise<void>((resolve, reject) => {
    const child = spawn(process.execPath, [VITE_NODE, SELF, '--worker', '--dir', dir, '--grid-id', gridId, '--fingerprint', fingerprint, '--files', sh.files.join(',')],
      { cwd: ROOT, stdio: ['ignore', 'pipe', 'inherit'] });
    let buf = '';
    child.stdout.on('data', (d: Buffer) => {
      buf += d.toString();
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        if (!line.startsWith('{')) { console.log(line); continue; }
        const st = JSON.parse(line) as OpenerBuildStats;
        stats.push(st);
        if (++done % 50 === 0) console.log(`${done} sub-games · ${((performance.now() - t0) / 1000).toFixed(0)} s`);
      }
    });
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`shard exited with ${code}`))));
  })));
  const missing = todo.filter((s) => !existsSync(join(dir, `${s.name}.json`)));
  if (missing.length) throw new Error(`missing files: ${missing.map((s) => s.name).join(', ')}`);
  if (!only) {
    for (const d of readdirSync(OUT)) if (d !== `${gridId}.tmp`) rmSync(join(OUT, d), { recursive: true, force: true });
    renameSync(dir, join(OUT, gridId));
    const src = readFileSync(ID_FILE, 'utf8').replace(/PREFLOP_GRID_ID = '[^']*'/, `PREFLOP_GRID_ID = '${gridId}'`);
    writeFileSync(ID_FILE, src);
  }
  const secs = (performance.now() - t0) / 1000;
  console.log('\n=== per file: openers · iterations min–max · exploitability max (solve / decoded) · re-solved tighter ===');
  for (const s of todo) {
    const st = stats.filter((x) => x.file === s.name);
    const its = st.map((x) => x.iterations);
    const tight = st.filter((x) => x.target < 0.001).map((x) => `k${x.k}@${x.target}`);
    console.log(`${s.name.padEnd(28)} ${st.length} · ${Math.min(...its)}–${Math.max(...its)} · ${Math.max(...st.map((x) => x.exploitability)).toFixed(5)} / ${Math.max(...st.map((x) => x.decodedExploitability)).toFixed(5)}${tight.length ? ` · ${tight.join(' ')}` : ''}`);
  }
  console.log(`\nbuilt ${todo.length} files (${stats.length} sub-games) in ${secs.toFixed(0)} s with ${jobs} jobs → public/preflop/${gridId}/`);
  if (!only) process.exitCode = report(join(OUT, gridId), gridId) ? 1 : 0;
}

if (flag('worker')) worker();
else if (flag('check')) {
  const t0 = performance.now();
  const fails = report(join(OUT, PREFLOP_GRID_ID), PREFLOP_GRID_ID);
  console.log(`check done in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
  process.exitCode = fails ? 1 : 0;
} else {
  orchestrate().catch((e) => { console.error(e); process.exit(1); });
}
