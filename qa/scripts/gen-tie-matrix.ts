// Generates src/lib/equity-ties.json: all-in preflop TIE (split pot) probability for every pair of the 169 hand
// classes, diagonal included (upper triangle i<=j, row-major, values = round(P(tie) * scale)). Used by the multiway
// push/fold solver (QA B-3 R-1: a tie splits the pot — nobody busts, no bounty), together with equity-matrix.json
// (equity = P(win) + P(tie)/2, so P(win) = equity − P(tie)/2).
//
// Usage (from the repo root):
//   npx vite-node qa/scripts/gen-tie-matrix.ts               # default 50000 samples/pair (what ships), all cores
//   npx vite-node qa/scripts/gen-tie-matrix.ts -- 5000       # custom samples/pair
//
// Same sampling as gen-equity-matrix.ts: stratified over the valid (non-blocking) combo pairs, random 5-card boards.
// Standard error per cell ≤ sqrt(p(1−p)/samples) (≤ 0.1pp for p ≤ 5% at 50k).
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir, cpus } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rng } from '../../src/lib/cards';
import { evaluate } from '../../src/lib/evaluator';
import { HAND_CLASSES } from '../../src/lib/hands';
import { N_CLASSES as N, validComboPairs } from '../../src/lib/pushfold';

const SCALE = 1e4;
const argv = process.argv.slice(2).filter((a) => a !== '--');

function pairs(): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < N; i++) for (let j = i; j < N; j++) out.push([i, j]);
  return out;
}

function pairTie(i: number, j: number, samples: number, rand: () => number): number {
  const ci = HAND_CLASSES[i].combos, cj = HAND_CLASSES[j].combos;
  const valid = validComboPairs(i, j);
  const hand = new Int32Array(7);
  const used = new Uint8Array(52);
  let ties = 0;
  for (let s = 0; s < samples; s++) {
    const [a, b] = valid[s % valid.length];
    const x = ci[a], y = cj[b];
    used.fill(0);
    used[x[0]] = used[x[1]] = used[y[0]] = used[y[1]] = 1;
    for (let k = 2; k < 7; k++) {
      let c: number;
      do c = (rand() * 52) | 0; while (used[c]);
      used[c] = 1;
      hand[k] = c;
    }
    hand[0] = x[0]; hand[1] = x[1];
    const sx = evaluate(hand, 7);
    hand[0] = y[0]; hand[1] = y[1];
    if (evaluate(hand, 7) === sx) ties++;
  }
  return ties / samples;
}

async function main() {
  if (argv[0] === 'part') {
    const [, k, n, samples, out] = argv;
    const all = pairs();
    const res: [number, number][] = [];
    for (let p = +k; p < all.length; p += +n) {
      const [i, j] = all[p];
      res.push([p, Math.round(pairTie(i, j, +samples, rng(7000003 * (p + 1))) * SCALE)]);
    }
    writeFileSync(out, JSON.stringify(res));
    return;
  }
  const samples = +(argv[0] ?? 50000);
  const n = Math.max(1, cpus().length);
  const dir = mkdtempSync(join(tmpdir(), 'tie-'));
  const self = fileURLToPath(import.meta.url);
  const t0 = Date.now();
  const tie = new Array(pairs().length).fill(-1);
  try {
    await Promise.all(Array.from({ length: n }, (_, k) => new Promise<void>((ok, bad) => {
      const cp = spawn('npx', ['vite-node', self, '--', 'part', String(k), String(n), String(samples), join(dir, `${k}.json`)], { stdio: 'inherit' });
      cp.on('exit', (code) => (code === 0 ? ok() : bad(new Error(`part ${k} exited ${code}`))));
    })));
    for (let k = 0; k < n; k++) for (const [p, v] of JSON.parse(readFileSync(join(dir, `${k}.json`), 'utf8'))) tie[p] = v;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  if (tie.some((v) => v < 0)) throw new Error('missing cells');
  const target = resolve(self, '../../../src/lib/equity-ties.json');
  writeFileSync(target, JSON.stringify({ samplesPerPair: samples, scale: SCALE, tie }));
  console.log(`wrote ${target} in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
}

main().catch((e) => { console.error(e); process.exit(1); });
