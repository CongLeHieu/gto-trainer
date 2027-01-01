// How often each hand takes the other player's last chips after the flop, without and with a bounty on his head (B-129, docs/PREFLOP.md §12): the
// called pots of realize-scenarios.ts at any stack behind, solved natively with the postflop solver for chips + bounty; then the solution is valued with "1 for
// winning the last chips, 0 for anything else" (crates/postflop/examples/busts.rs). Prints one JSON line per solve, per player and hand class
// (hands.ts; --bf: the bubble factor, a chip lost counts that many times a chip won) [class, weight, equity against the other range, share of the time, worth of the spot in pots]. Build first: cargo build --release --example busts (in crates/postflop).
//
//   npx vite-node scripts/measure-bounty.ts -- [--flops 3] [--only bb-btn-20] [--spr 1,2,4] [--bounty 0,0.5,1.5] [--who ip|oop|both] [--bf 1,1.25]
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { cardToString } from '../src/lib/cards';
import { classOf } from '../src/lib/hands';
import { sampleFlops } from '../src/lib/play/flopSet';
import { classesToCombos, encodeInput, PostflopConfig } from '../src/lib/postflop/postflop';
import { resultWorth } from '../src/lib/postflop/utility';
import type { RealizeScenario } from './realize-scenarios';

const opt = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] : undefined; };
const list = (name: string, d: string) => (opt(name) ?? d).split(',').map(Number);
const FLOPS = +(opt('flops') ?? 3), only = (opt('only') ?? 'bb-btn-20').split(','), WHO = opt('who') ?? 'ip';
const bin = fileURLToPath(new URL('../crates/postflop/target/release/examples/busts', import.meta.url));
// written by measure-realization.ts
const scenarios = (JSON.parse(readFileSync(new URL('../bench/results/realize/scenarios.json', import.meta.url), 'utf8')) as RealizeScenario[]).filter((s) => only.includes(s.id));

/** Solves a spot and returns its hands: [player, card, card, weight, equity, share of the time the hand busts the other player, worth]. */
const solve = (c: PostflopConfig) => new Promise<number[][]>((done, fail) => {
  const p = spawn(bin, ['100', opt('target') ?? '0.8'], { stdio: ['pipe', 'pipe', 'ignore'] }), out: Buffer[] = [], x = encodeInput(c);
  p.stdout.on('data', (b) => out.push(b));
  p.on('close', (code) => (code ? fail(new Error(`busts: ${code}`)) : done(Buffer.concat(out).toString().trim().split('\n').map((l) => l.split(' ').map(Number)))));
  p.stdin.end(Buffer.from(x.buffer, x.byteOffset, x.byteLength));
});

const jobs = scenarios.flatMap((s) => list('spr', '0.5,1,1.5,2,3,4.5,7').flatMap((spr) => list('bounty', '0,0.5,1.5').flatMap((prize) => list('bf', '1').flatMap((bf) => sampleFlops(FLOPS, s.offset).map((flop) => ({ s, spr, prize, bf, flop }))))));
const work = async () => {
  for (let j = jobs.shift(); j; j = jobs.shift()) {
    const { s, spr, prize, bf, flop } = j, { pot } = s, stack = Math.round(spr * pot * 10) / 10, t0 = Date.now();
    const same = (bet: number, raises: number) => ({ betSizes: [[bet], [bet]] as [number[], number[]], raiseSizes: [[0.5], [0.5]] as [number[], number[]], maxRaises: raises });
    const wins = (p: number) => WHO === 'both' || p === (WHO === 'ip' ? 1 : 0), util = (x: readonly number[], winner = -1, loser = -1) => x.map((c, p) => c + (1 - bf) * Math.max(0, stack - c) + (p === winner && wins(p) && x[loser] === 0 ? prize * pot : 0));
    const hands = await solve({
      pot, stack, board: flop, ...same(0.66, 0), streets: { flop: { ...same(spr < 2.5 ? 0.33 : 0.5, 1), lastAllin: true } }, allinThreshold: 0.1, addAllin: true, donk: false, oopRaised: s.oopRaised,
      ranges: [classesToCombos(s.ranges[0]), classesToCombos(s.ranges[1])], utility: resultWorth({ pot, stack, behind: [stack, stack], seats: [0, 1], util }),
    });
    const sums = [0, 1].map(() => new Map<number, number[]>());
    for (const [p, a, b, w, eq, won, ev] of hands) { const c = classOf(a, b), t = sums[p].get(c) ?? [0, 0, 0, 0]; sums[p].set(c, [t[0] + w, t[1] + w * eq, t[2] + w * won, t[3] + w * ev]); }
    const classes = sums.map((m) => [...m].filter(([, t]) => t[0] > 0).map(([c, [w, eq, won, ev]]) => [c, +w.toFixed(3), +(eq / w).toFixed(4), +(won / w).toFixed(4), +(ev / w / pot).toFixed(4)]));
    console.log(JSON.stringify({ id: s.id, flop: flop.map(cardToString).join(''), spr, prize, bf, who: WHO, pot, classes, s: Math.round((Date.now() - t0) / 1000) }));
  }
};
await Promise.all(Array.from({ length: +(opt('jobs') ?? 4) }, work));
