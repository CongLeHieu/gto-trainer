// Measures what every hand class is worth in a called pot (B-49): solves many flops of typical called pots with the postflop solver and
// writes the EV (share of the pot) and all-in equity of every class, per scenario and flop, to bench/results/realize/<scenario>-<flop>.json.
// scripts/fit-realization.ts turns them into src/lib/realization.json. Not part of the build: about 3 hours on 4 cores.
//
//   npx vite-node scripts/measure-realization.ts [-- --flops 48 --jobs 4 --only bb-btn-40,limp-20]
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cardToString } from '../src/lib/cards';
import { withTies } from '../src/lib/chips';
import equityMatrix from '../src/lib/equity-matrix.json';
import tieMatrix from '../src/lib/equity-ties.json';
import { classOf, HAND_CLASSES } from '../src/lib/hands';
import { sampleFlops } from '../src/lib/play/flopSet';
import { classesToCombos, PostflopConfig, PostflopEngine, runSolve } from '../src/lib/postflop/postflop';
import { loadEquityMatrix } from '../src/lib/pushfold';
import { realizeScenarios, RealizeScenario } from './realize-scenarios';

const ROOT = fileURLToPath(new URL('..', import.meta.url)), OUT = join(ROOT, 'bench/results/realize');
const argv = process.argv.slice(2);
const opt = (name: string) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : undefined; };
/** `flops`: not a multiple of 17 (the order they are solved in steps by 17). */
const FLOPS = +(opt('flops') ?? 48), JOBS = +(opt('jobs') ?? 4);
const fileOf = (s: string, i: number) => join(OUT, `${s}-${String(i).padStart(2, '0')}.json`);

/** Weight of a hand outside the range: enough to get a strategy and an EV, too little to change the others'. */
const EXTRA = 0.004;

const m = withTies(loadEquityMatrix(equityMatrix as Parameters<typeof loadEquityMatrix>[0]), tieMatrix as Parameters<typeof withTies>[1]);
/** Classes by rough playability: which hands outside a range are worth measuring there. */
const order = HAND_CLASSES.map((c, h) => {
  let e = 0, n = 0;
  HAND_CLASSES.forEach((o, x) => { e += o.combos.length * m.eq[h * 169 + x]; n += o.combos.length; });
  return { h, score: e / n + (c.type === 'suited' ? 0.05 : c.type === 'pair' ? 0.04 : 0) };
}).sort((a, b) => b.score - a.score).map((x) => x.h);
const plausible = (share: number) => {
  const out = new Set<number>();
  let n = 0;
  for (const h of order) { if (n >= share * 1326) break; out.add(h); n += HAND_CLASSES[h].combos.length; }
  return out;
};

function config(s: RealizeScenario, flop: number[]): PostflopConfig {
  const range = (r: number[], extra: number) => { const p = plausible(extra); return classesToCombos(r.map((w, h) => (w > 0 ? w : p.has(h) ? EXTRA : 0))); };
  const same = (bet: number, raises: number) => ({ betSizes: [[bet], [bet]] as [number[], number[]], raiseSizes: [[0.5], [0.5]] as [number[], number[]], maxRaises: raises });
  return {
    pot: s.pot, stack: s.stack, board: flop, ...same(0.66, 0), streets: { flop: { ...same(s.stack < 2.5 * s.pot ? 0.33 : 0.5, 1), lastAllin: true } },
    allinThreshold: 0.1, addAllin: false, donk: false, oopRaised: s.oopRaised, ranges: [range(s.ranges[0], s.extra[0]), range(s.ranges[1], s.extra[1])],
  };
}

function solve(s: RealizeScenario, i: number) {
  const flop = sampleFlops(FLOPS, s.offset)[i], t0 = Date.now();
  const e = new PostflopEngine(new WebAssembly.Module(readFileSync(join(ROOT, 'src/lib/postflop/solver.wasm')))).create(config(s, flop));
  runSolve(e, { maxIterations: 100, targetExploitability: 1, step: 5 });
  const r = e.result();
  // per class: combos left on this flop, mean EV (share of the pot), mean equity vs the opponent's range
  const hands = r.hands.map((hs) => {
    const n = Array(169).fill(0), ev = Array(169).fill(0), eq = Array(169).fill(0);
    for (const h of hs) { const c = classOf(...h.cards); n[c]++; ev[c] += h.ev / s.pot; eq[c] += h.equity; }
    const round = (x: number) => Math.round(x * 1e5) / 1e5;
    return { n, ev: ev.map((x, c) => (n[c] ? round(x / n[c]) : 0)), eq: eq.map((x, c) => (n[c] ? round(x / n[c]) : 0)) };
  });
  const out = { scenario: s.id, flop: flop.map(cardToString).join(''), exploitability: r.exploitability, iterations: r.iterations, ev: r.ev.map((x) => x / s.pot), hands };
  writeFileSync(`${fileOf(s.id, i)}.tmp`, JSON.stringify(out));
  renameSync(`${fileOf(s.id, i)}.tmp`, fileOf(s.id, i));
  console.log(`${s.id}-${i} ${out.flop} ${(e.entries() / 1e6).toFixed(0)}M ${r.iterations} it ${r.exploitability.toFixed(2)}% ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const all = realizeScenarios();
  writeFileSync(join(OUT, 'scenarios.json'), JSON.stringify(all));
  const only = opt('only')?.split(',');
  // flops first, scenarios second, the flops out of texture order: every scenario has a usable sample early on
  const todo = Array.from({ length: FLOPS }, (_, i) => (i * 17) % FLOPS).flatMap((i) => all.filter((s) => !only || only.includes(s.id)).map((s) => ({ s, i }))).filter(({ s, i }) => !existsSync(fileOf(s.id, i)));
  console.log(`${todo.length} solves`);
  const next = async (): Promise<void> => {
    const j = todo.shift();
    if (!j) return;
    await new Promise<void>((ok) => {
      spawn(process.execPath, [join(ROOT, 'node_modules/vite-node/dist/cli.mjs'), join(ROOT, 'scripts/measure-realization.ts'), '--flops', String(FLOPS), '--one', `${j.s.id}:${j.i}`], { stdio: 'inherit' })
        .on('exit', (code) => { if (code) console.log(`${j.s.id}-${j.i} FAILED`); ok(); });
    });
    return next();
  };
  await Promise.all(Array.from({ length: JOBS }, next));
}

const one = opt('one');
if (one) {
  const [id, i] = one.split(':');
  solve((JSON.parse(readFileSync(join(OUT, 'scenarios.json'), 'utf8')) as RealizeScenario[]).find((s) => s.id === id)!, +i);
} else await main();
