// Runs the bot game in Node: the shipped preflop grid and flops from disk, live solves in the shipped wasm.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { FLOP_SET_ID } from '../src/lib/play/flopSetId';
import { flopFileName } from '../src/lib/play/flopSet';
import type { Choice, PlayDeps, PlayView } from '../src/lib/play/playHand';
import { exploitPreflop } from '../src/lib/play/bots';
import { PostflopEngine, runSolve } from '../src/lib/postflop/postflop';
import { PREFLOP_GRID_ID } from '../src/lib/preflopGridId';
import { preflopService } from '../src/lib/preflopService';
import { shippedTieMatrix } from './helpers';

const root = new URL('../', import.meta.url);
const json = (path: string) => JSON.parse(readFileSync(new URL(path, root), 'utf8'));
export const FLOP_DIR = `public/flops/${FLOP_SET_ID}/`;
export const flopNames = (): string[] => (existsSync(new URL(FLOP_DIR, root)) ? readdirSync(new URL(FLOP_DIR, root)).map((f) => f.replace('.json', '')) : []);
export const flopFile = (name: string): unknown => json(`${FLOP_DIR}${name}.json`);
export const newEngine = () => new PostflopEngine(new WebAssembly.Module(readFileSync(new URL('src/lib/postflop/solver.wasm', root))));

let service: ReturnType<typeof preflopService> | null = null;
export const preflopOf: PlayDeps['preflop'] = (game, opener) =>
  (service ??= preflopService({ m: shippedTieMatrix(), fetchFile: async (name) => json(`public/preflop/${PREFLOP_GRID_ID}/${name}.json`) })).get(game, opener);

/** Deps for Node. `choose`: the player's policy. `iterations` caps the live solves (tests need no precision). */
export function nodeDeps(choose: (v: PlayView) => Choice, o: { iterations?: number; views?: PlayView[]; onSolve?: (ms: number, board: number, exploitability: number) => void } = {}): PlayDeps {
  return {
    preflop: preflopOf,
    exploit: async (game, opener, bot, botOpens) => exploitPreflop(shippedTieMatrix(), game, await preflopOf(game, opener), bot, botOpens),
    flop: async (spot, pot, i) => flopFile(flopFileName(spot, pot, i)),
    solve: async (config, limits) => {
      const t0 = Date.now();
      const s = newEngine().create(config);
      runSolve(s, { ...limits, maxIterations: Math.min(limits.maxIterations, o.iterations ?? Infinity), step: 10 });
      const sol = s.result();
      o.onSolve?.(Date.now() - t0, config.board.length, sol.exploitability);
      return { sol, actionEv: async (node, reach, skew) => s.actionEv(node, reach, skew) };
    },
    choose: async (v) => choose(v),
    show: (v) => { o.views?.push(v); },
  };
}
