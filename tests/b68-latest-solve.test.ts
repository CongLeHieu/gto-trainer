// B-68: a slow (FGS) Study solve is replaced by a spot that needs other work, not by another node of the same game.
import { expect, it, vi } from 'vitest';
import type { ComputeOptions } from '../src/lib/compute';

const signals: AbortSignal[] = [];
vi.mock('../src/lib/compute', () => ({
  computeLatest: (_channel: string, _req: unknown, _done: unknown, opts: ComputeOptions) => { signals.push(opts.signal!); return () => true; },
}));
const { initialSolveState, latestSolver } = await import('../src/components/latestSolve');

it('another node of the same FGS game keeps the running solve; another game aborts it', () => {
  let state = initialSolveState<{ key: string }>();
  const solver = latestSolver<{ key: string }, unknown>({ get: () => state, set: (p) => { state = { ...state, ...p }; }, use: () => state }, 'test');
  const solve = (key: string, slow?: string) => solver.solve(key, { kind: 'pushfold', stack: 10, iterations: 1 }, () => ({ key }), slow);
  solve('game A, BTN', 'A');
  solve('game A, CO', 'A');
  expect(signals.map((s) => s.aborted)).toEqual([false, false]);
  solve('game B, CO', 'B');
  expect(signals.map((s) => s.aborted)).toEqual([true, true, false]);
  solve('plain ICM');
  expect(signals.map((s) => s.aborted)).toEqual([true, true, true, false]);
});
