// Reviewer R10: walking back from a solved turn to a flop solved in the browser solves the flop again, by itself.
import { expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { decodeFlop } from '../../src/lib/play/flopSet';
import { SAME_SUITS } from '../../src/lib/postflop/postflop';
const calls: string[] = []; let last = 0, next = 1; const aborted: boolean[] = [];
vi.mock('../../src/lib/postflop/postflopClient', () => ({
  solvePostflopInWorker: async (r: any, o: any) => { calls.push(`solve ${r.config.board.length} cards, maxMs ${r.maxMs}`); aborted.push(o.signal.aborted); last = next++; const f = decodeFlop(JSON.parse(readFileSync('public/flops/8c697b02a7d7a20b/btn40-srp-00.json', 'utf8')), SAME_SUITS); return { ...f.sol, token: last }; },
  loadActionEvInWorker: async (t: number) => { if (t !== last) { const { STALE_SOLVE } = await import('../../src/lib/postflop/postflop'); throw new Error(STALE_SOLVE); } calls.push('ev'); return new Float64Array(1); },
}));
import { liveSolve } from '../../src/components/liveSolve';
import { OWN_FLOP_LIMITS } from '../../src/lib/play/flopLookup';
it('x', async () => {
  const c = (n: number) => ({ board: Array.from({ length: n }, (_, i) => i * 5) }) as any;
  const flop = await liveSolve(c(3), OWN_FLOP_LIMITS, new AbortController().signal);
  await liveSolve(c(4), { maxMs: 1, maxIterations: 1, targetExploitability: 1 }, new AbortController().signal);
  await flop.actionEv(0, new Float64Array(1)); // Decision's effect on mount after walkTo(0, k)
  expect(calls).toEqual([]);
});
