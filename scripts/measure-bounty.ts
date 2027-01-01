// How often the stacks go in after the flop, without and with a bounty on both heads (B-129, docs/PREFLOP.md §12): the called pots of
// realize-scenarios.ts solved for chips + bounty (postflop utility). On chips the two EVs add up to the pot; what is beyond it is the bounty times the
// share of hands that end with somebody out. Prints one line per pot, bounty and flop; about 1 minute each.
//
//   npx vite-node scripts/measure-bounty.ts -- [--flops 3] [--only bb-btn-20,bb-btn-40]
import { readFileSync } from 'node:fs';
import { cardToString } from '../src/lib/cards';
import { sampleFlops } from '../src/lib/play/flopSet';
import { classesToCombos, PostflopConfig, PostflopEngine, solvePostflop } from '../src/lib/postflop/postflop';
import { resultWorth } from '../src/lib/postflop/utility';
import type { RealizeScenario } from './realize-scenarios';

const opt = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] : undefined; };
const FLOPS = +(opt('flops') ?? 3), only = (opt('only') ?? 'bb-btn-15,bb-btn-20,bb-btn-25,bb-btn-40,3bp-bb-btn-40').split(',');
const engine = new PostflopEngine(new WebAssembly.Module(readFileSync(new URL('../src/lib/postflop/solver.wasm', import.meta.url))));
// written by measure-realization.ts
const scenarios = (JSON.parse(readFileSync(new URL('../bench/results/realize/scenarios.json', import.meta.url), 'utf8')) as RealizeScenario[]).filter((s) => only.includes(s.id));

for (let i = 0; i < FLOPS; i++) for (const s of scenarios) for (const bounty of [0.3, 3, 8]) {
  const flop = sampleFlops(FLOPS, s.offset)[i], t0 = Date.now(), { pot, stack } = s;
  const same = (bet: number, raises: number) => ({ betSizes: [[bet], [bet]] as [number[], number[]], raiseSizes: [[0.5], [0.5]] as [number[], number[]], maxRaises: raises });
  const util = (x: readonly number[], winner = -1, loser = -1) => x.map((c, p) => c + (p === winner && x[loser] === 0 ? bounty : 0));
  const config: PostflopConfig = {
    pot, stack, board: flop, ...same(0.66, 0), streets: { flop: { ...same(stack < 2.5 * pot ? 0.33 : 0.5, 1), lastAllin: true } }, allinThreshold: 0.1, addAllin: true, donk: false, oopRaised: s.oopRaised,
    ranges: [classesToCombos(s.ranges[0]), classesToCombos(s.ranges[1])], utility: resultWorth({ pot, stack, behind: [stack, stack], seats: [0, 1], util }),
  };
  const sol = solvePostflop(engine, config, { maxIterations: 80, targetExploitability: 0.4, step: 10 });
  console.log(JSON.stringify({ id: s.id, flop: flop.map(cardToString).join(''), spr: +(stack / pot).toFixed(2), bounty: bounty / pot, pot, in: (sol.ev[0] + sol.ev[1] - pot) / bounty, ev: sol.ev, expl: sol.exploitability, s: Math.round((Date.now() - t0) / 1000) }));
}
