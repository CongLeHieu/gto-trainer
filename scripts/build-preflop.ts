// Builds the shipped preflop grid (docs/PREFLOP.md §8.3): public/preflop/<contentId>/pf-*.json (189 files, 1,134 opener
// sub-games) and src/lib/preflopGridId.ts. Deterministic: the same code gives byte-identical files.
//
// Usage (repo root):
//   npm run build:preflop                      # every file, 4 jobs (min(4, CPUs))
//   npm run build:preflop -- --jobs 2
//   npm run build:preflop -- --only pf-bb1-ring-o2-s25,pf-none-hu-o2-s40   # rebuild these and VERIFY them against the shipped files
//   npm run build:preflop -- --check           # sizes + sanity dashboard + §5.4 bands of the shipped files, no solving
//
// Re-run whenever the solver, the realization model, the sizes rule, the matrices, the grid, the build policy or the
// format change: tests/p3-grid.test.ts recomputes the fingerprint and fails until the grid is rebuilt and committed.
// The directory is named by the content hash of the files (gridContentId), the headers carry the solver-side id
// (gridIdOf); the files are served `immutable`, so bytes at a URL never change: --only never writes into public/preflop
// (it fails when the solver changed or when a rebuilt file differs from the shipped one — run a full build then).
// Each file is built inside one child process (vite-node, --worker), so the output does not depend on --jobs; files
// are assigned longest-processing-time first on a static cost estimate (gridFileCost).
import { ChildProcess, spawn } from 'node:child_process';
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
  buildGridFile, gridBandFailures, gridContentId, gridDashboard, gridFileCost, gridFileSpecs, gridIdOf, OpenerBuildStats, PREFLOP_BUILD_TARGET,
  preflopFingerprint,
} from '../src/lib/preflopGridBuild';
import type { PreflopGridFile } from '../src/lib/preflopGrid';
import { PREFLOP_GRID_FINGERPRINT, PREFLOP_GRID_ID } from '../src/lib/preflopGridId';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = join(ROOT, 'public/preflop');
const ID_FILE = join(ROOT, 'src/lib/preflopGridId.ts');
const SELF = join(ROOT, 'scripts/build-preflop.ts');
const VITE_NODE = join(ROOT, 'node_modules/vite-node/dist/cli.mjs');
/** Prefix of a child's per-opener stats line (any other stdout line is passed through as a log line). */
const STATS = '@@stats ';

const argv = process.argv.slice(2);
const flag = (name: string) => argv.includes(`--${name}`);
const opt = (name: string) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : undefined; };
const m = withTies(loadEquityMatrix(matrixData as EquityMatrixData), tieData as TieMatrixData);
const specs = gridFileSpecs();

const kb = (b: number) => (b / 1024).toFixed(1);
const gz = (s: string | Buffer) => gzipSync(s, { level: 9 }).length;

/** The files of a built directory as [name, text], in spec order. */
const readTexts = (dir: string): [string, string][] => specs.map((s) => [s.name, readFileSync(join(dir, `${s.name}.json`), 'utf8')]);

/**
 * Size table + sanity dashboard + §5.4 bands of a built directory's files (readTexts); returns the number of failures
 * (band failures, and a directory name `contentId` that is not the content hash of its files).
 */
function report(texts: [string, string][], contentId: string, fingerprint: string): number {
  const files = new Map<string, PreflopGridFile>();
  let raw = 0, gzTot = 0;
  const sizes: [string, number, number][] = [];
  const actual = gridContentId(texts);
  if (actual !== contentId) console.log(`CONTENT MISMATCH: the files hash to ${actual}, the directory is ${contentId}`);
  for (const [name, text] of texts) {
    files.set(name, JSON.parse(text) as PreflopGridFile);
    const r = Buffer.byteLength(text), z = gz(text);
    raw += r; gzTot += z;
    sizes.push([name, r, z]);
  }
  sizes.sort((a, b) => b[2] - a[2]);
  console.log('\n=== sizes (KB, gzip -9), largest first ===');
  for (const [name, r, z] of sizes) console.log(`${name.padEnd(28)} raw ${kb(r).padStart(6)}  gz ${kb(z).padStart(5)}`);
  console.log(`files ${sizes.length} · total raw ${kb(raw)} KB · total gz ${kb(gzTot)} KB · max gz ${kb(sizes[0][2])} KB (${sizes[0][0]})`);
  let worst = { v: 0, at: '' }, maxIt = { v: 0, at: '' };
  for (const [name, f] of files) {
    for (const o of f.openers) {
      if (o.decodedExploitability > worst.v) worst = { v: o.decodedExploitability, at: `${name} k=${o.k}` };
      if (o.iterations > maxIt.v) maxIt = { v: o.iterations, at: `${name} k=${o.k}` };
    }
  }
  console.log(`worst decoded exploitability ${worst.v} bb (${worst.at}) · most iterations ${maxIt.v} (${maxIt.at})`);
  const t0 = performance.now();
  const { lines, warnings, blocking } = gridDashboard(files, fingerprint);
  console.log('\n=== sanity dashboard (RFI %; BB defence % = all (call / 3-bet / jam)) ===');
  for (const l of lines) console.log(l);
  for (const w of warnings) console.log(`TREND WARNING ${w}`);
  const fails = [...gridBandFailures(files, fingerprint), ...blocking.map((w) => `blocking trend: ${w}`)];
  console.log(`\n=== §5.4 bands (BB ante 1bb, open 2bb, 8-max, 15–60bb): ${fails.length ? `${fails.length} FAILURE(S)` : 'all pass'} ===`);
  for (const f of fails) console.log(`BAND FAIL ${f}`);
  console.log(`(dashboard ${((performance.now() - t0) / 1000).toFixed(1)} s)`);
  return fails.length + (actual === contentId ? 0 : 1);
}

function worker() {
  const dir = opt('dir')!, gridId = opt('grid-id')!, fingerprint = opt('fingerprint')!;
  const names = new Set(opt('files')!.split(','));
  for (const s of specs) {
    if (!names.has(s.name)) continue;
    const text = buildGridFile(m, s, gridId, fingerprint, (st) => process.stdout.write(`${STATS}${JSON.stringify(st)}\n`));
    writeFileSync(join(dir, `${s.name}.tmp`), text);
    renameSync(join(dir, `${s.name}.tmp`), join(dir, `${s.name}.json`));
  }
}

/** `--jobs`: a positive integer (default min(4, CPUs)), at most one job per file. */
function jobsFor(files: number): number {
  const raw = opt('jobs');
  const j = raw === undefined ? Math.min(4, availableParallelism()) : Number(raw);
  if (!Number.isInteger(j) || j < 1) throw new Error(`--jobs must be a positive integer (got ${String(raw)})`);
  return Math.max(1, Math.min(j, files));
}

async function orchestrate() {
  const t0 = performance.now();
  const fingerprint = preflopFingerprint(m);
  const gridId = gridIdOf(fingerprint);
  const only = opt('only')?.split(',');
  const todo = only ? specs.filter((s) => only.includes(s.name)) : specs;
  if (only && todo.length !== only.length) throw new Error(`--only: unknown file(s) ${only.filter((n) => !specs.some((s) => s.name === n)).join(', ')}`);
  // The shipped files are served immutable: --only can only confirm them, never change them (QA P3-1b R-4 / R-8).
  if (only && gridId !== PREFLOP_GRID_FINGERPRINT) {
    throw new Error(`--only: the solver no longer matches the shipped grid (gridId ${gridId} ≠ ${PREFLOP_GRID_FINGERPRINT}); run a full build`);
  }
  const jobs = jobsFor(todo.length);
  // Every build writes to a tmp directory: a full build renames it to its content hash, --only compares and deletes it.
  // An interrupted full build of the same solver goes on where it stopped.
  const dir = join(OUT, only ? 'only.tmp' : `build-${gridId}.tmp`);
  if (only) rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const left = todo.filter((s) => !existsSync(join(dir, `${s.name}.json`)));
  console.log(`fingerprint ${fingerprint} → gridId ${gridId}; ${left.length} of ${todo.length} files to build, ${jobs} jobs`);
  // Longest processing time first.
  const shards = Array.from({ length: jobs }, () => ({ cost: 0, files: [] as string[] }));
  for (const s of left.sort((a, b) => gridFileCost(b) - gridFileCost(a))) {
    const sh = shards.reduce((a, b) => (b.cost < a.cost ? b : a));
    sh.cost += gridFileCost(s);
    sh.files.push(s.name);
  }
  const stats: OpenerBuildStats[] = [];
  let done = 0;
  const children: ChildProcess[] = [];
  try {
    await Promise.all(shards.filter((sh) => sh.files.length).map((sh) => new Promise<void>((resolve, reject) => {
      const child = spawn(process.execPath, [VITE_NODE, SELF, '--worker', '--dir', dir, '--grid-id', gridId, '--fingerprint', fingerprint, '--files', sh.files.join(',')],
        { cwd: ROOT, stdio: ['ignore', 'pipe', 'inherit'] });
      children.push(child);
      let buf = '';
      child.stdout!.on('data', (d: Buffer) => {
        buf += d.toString();
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i);
          buf = buf.slice(i + 1);
          let st: OpenerBuildStats | null = null;
          if (line.startsWith(STATS)) try { st = JSON.parse(line.slice(STATS.length)) as OpenerBuildStats; } catch { st = null; }
          if (!st) { console.log(line); continue; }
          stats.push(st);
          if (++done % 50 === 0) console.log(`${done} sub-games · ${((performance.now() - t0) / 1000).toFixed(0)} s`);
        }
      });
      child.on('error', reject);
      child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`shard exited with ${code}`))));
    })));
    const missing = todo.filter((s) => !existsSync(join(dir, `${s.name}.json`)));
    if (missing.length) throw new Error(`missing files: ${missing.map((s) => s.name).join(', ')}`);
  } catch (e) {
    for (const c of children) c.kill();
    throw e;
  }
  const secs = (performance.now() - t0) / 1000;
  console.log('\n=== per file: openers · iterations min–max · exploitability max (solve / decoded) · re-solved tighter ===');
  for (const s of left) {
    const st = stats.filter((x) => x.file === s.name);
    const its = st.map((x) => x.iterations);
    const tight = st.filter((x) => x.target < PREFLOP_BUILD_TARGET).map((x) => `k${x.k}@${x.target}`);
    console.log(`${s.name.padEnd(28)} ${st.length} · ${Math.min(...its)}–${Math.max(...its)} · ${Math.max(...st.map((x) => x.exploitability)).toFixed(5)} / ${Math.max(...st.map((x) => x.decodedExploitability)).toFixed(5)}${tight.length ? ` · ${tight.join(' ')}` : ''}`);
  }
  if (only) {
    const shipped = join(OUT, PREFLOP_GRID_ID);
    const differ = todo.filter((s) => {
      const p = join(shipped, `${s.name}.json`);
      return !existsSync(p) || readFileSync(p, 'utf8') !== readFileSync(join(dir, `${s.name}.json`), 'utf8');
    });
    rmSync(dir, { recursive: true, force: true });
    if (differ.length) throw new Error(`--only: rebuilt bytes differ from public/preflop/${PREFLOP_GRID_ID}/ for ${differ.map((s) => s.name).join(', ')}; run a full build`);
    console.log(`\nrebuilt ${todo.length} files (${stats.length} sub-games) in ${secs.toFixed(0)} s with ${jobs} jobs: identical to public/preflop/${PREFLOP_GRID_ID}/`);
    return;
  }
  const texts = readTexts(dir);
  const contentId = gridContentId(texts);
  for (const d of readdirSync(OUT)) if (join(OUT, d) !== dir) rmSync(join(OUT, d), { recursive: true, force: true });
  renameSync(dir, join(OUT, contentId));
  const src = readFileSync(ID_FILE, 'utf8')
    .replace(/PREFLOP_GRID_ID = '[^']*'/, `PREFLOP_GRID_ID = '${contentId}'`)
    .replace(/PREFLOP_GRID_FINGERPRINT = '[^']*'/, `PREFLOP_GRID_FINGERPRINT = '${gridId}'`);
  writeFileSync(ID_FILE, src);
  console.log(`\nbuilt ${todo.length} files (${stats.length} sub-games) in ${secs.toFixed(0)} s with ${jobs} jobs → public/preflop/${contentId}/ (gridId ${gridId})`);
  process.exitCode = report(texts, contentId, gridId) ? 1 : 0;
}

if (flag('worker')) worker();
else if (flag('check')) {
  const t0 = performance.now();
  const fails = report(readTexts(join(OUT, PREFLOP_GRID_ID)), PREFLOP_GRID_ID, PREFLOP_GRID_FINGERPRINT);
  console.log(`check done in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
  process.exitCode = fails ? 1 : 0;
} else {
  orchestrate().catch((e) => { console.error(e); process.exit(1); });
}
