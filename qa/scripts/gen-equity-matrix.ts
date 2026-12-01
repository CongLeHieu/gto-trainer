// Generates src/lib/equity-matrix.json: high-sample all-in preflop equity for every pair of the
// 169 hand classes (upper triangle i<j, row-major, values = round(equity * 1e5)).
//
// Usage (from the repo root):
//   npx vite-node qa/scripts/gen-equity-matrix.ts               # default 200000 samples/pair (what ships), all cores; ~4 min on 4 cores
//   npx vite-node qa/scripts/gen-equity-matrix.ts -- 20000      # custom samples/pair
//
// Samples are stratified over the valid (non-blocking) combo pairs of each class pair, then random
// 5-card boards are drawn, which removes combo-selection variance. Standard error per cell is
// <= sqrt(0.25 / samples) (~0.11pp at 200k).
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir, cpus } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rng } from '../../src/lib/cards';
import { N_CLASSES as N, pairEquity } from '../../src/lib/pushfold';

const argv = process.argv.slice(2).filter((a) => a !== '--');

function pairs(): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) out.push([i, j]);
  return out;
}

async function main() {
  if (argv[0] === 'part') {
    const [, k, n, samples, out] = argv;
    const all = pairs();
    const res: [number, number][] = [];
    for (let p = +k; p < all.length; p += +n) {
      const [i, j] = all[p];
      res.push([p, Math.round(pairEquity(i, j, +samples, rng(1000003 * (p + 1)), true) * 1e5)]);
    }
    writeFileSync(out, JSON.stringify(res));
    return;
  }
  const samples = +(argv[0] ?? 200000);
  const n = Math.max(1, cpus().length);
  const dir = mkdtempSync(join(tmpdir(), 'eqm-'));
  const self = fileURLToPath(import.meta.url);
  const t0 = Date.now();
  const eq = new Array(pairs().length).fill(-1);
  try {
    await Promise.all(Array.from({ length: n }, (_, k) => new Promise<void>((ok, bad) => {
      const cp = spawn('npx', ['vite-node', self, '--', 'part', String(k), String(n), String(samples), join(dir, `${k}.json`)], { stdio: 'inherit' });
      cp.on('exit', (code) => (code === 0 ? ok() : bad(new Error(`part ${k} exited ${code}`))));
    })));
    for (let k = 0; k < n; k++) for (const [p, v] of JSON.parse(readFileSync(join(dir, `${k}.json`), 'utf8'))) eq[p] = v;
  } finally {
    rmSync(dir, { recursive: true, force: true }); // also on failure, so failed runs don't leak temp dirs
  }
  if (eq.some((v) => v < 0)) throw new Error('missing cells');
  const target = resolve(self, '../../../src/lib/equity-matrix.json');
  writeFileSync(target, JSON.stringify({ samplesPerPair: samples, scale: 1e5, eq }));
  console.log(`wrote ${target} in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
}

main().catch((e) => { console.error(e); process.exit(1); });
