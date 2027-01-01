// State of "Tra cứu → Sau flop" (components/postflopLookupRun.ts) with a stub solver.
import { expect, it, vi } from 'vitest';
import type { PostflopConfig, PostflopSolution } from '../src/lib/postflop/postflop';

const solves: { board: number[]; signal: AbortSignal }[] = [];
const sol = {
  nodes: [{ type: 'chance', x: [0, 0] }], exploitability: 0, ev: [0, 0],
  hands: [[{ cards: [0, 4], weight: 1, equity: 0.5 }], [{ cards: [8, 12], weight: 1, equity: 0.5 }]],
} as unknown as PostflopSolution;
const actionEv = vi.fn(async () => new Float64Array([0]));
/** Solves of a river never end by themselves. */
vi.mock('../src/components/liveSolve', () => ({
  liveSolve: (config: PostflopConfig, _limits: unknown, signal: AbortSignal) => {
    solves.push({ board: config.board, signal });
    return config.board.length === 5 ? new Promise((_, fail) => signal.addEventListener('abort', () => fail(signal.reason))) : Promise.resolve({ sol, actionEv });
  },
}));
import { dealNext, lookup, stopLookup } from '../src/components/postflopLookupRun';

it('after a stopped solve the losses of the street before it are solved again under a signal that can be stopped', async () => {
  lookup.set({ streets: [{ board: [20, 25, 30], pot: 6, stack: 30, sol, path: [0], live: false, model: 'chips', loss: async () => new Float64Array(0) }] });
  dealNext(35);
  await vi.waitFor(() => expect(lookup.get().streets).toHaveLength(2));
  dealNext(40);
  await vi.waitFor(() => expect(solves).toHaveLength(2));
  stopLookup(); // the worker is gone, and the turn with it
  await lookup.get().streets[1].loss(0, new Float64Array([1]));
  expect(solves.map((s) => s.board.length)).toEqual([4, 5, 4]);
  expect(solves[2].signal).not.toBe(solves[0].signal);
  stopLookup();
  expect(solves[2].signal.aborted).toBe(true);
});
