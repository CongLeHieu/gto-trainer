// QA P4-1 R-1 / R-3 (from the reviewer's probe qa/scripts/p41-reviewer-worker.probe.ts, which asserted the old
// behaviour): the real postflopWorker.ts module, a fresh import standing in for the fresh Worker created after an abort.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseCards } from '../src/lib/cards';
import { HAND_BY_LABEL } from '../src/lib/hands';
import { classesToCombos, PostflopConfig } from '../src/lib/postflop/postflop';

const bytes = readFileSync(new URL('../src/lib/postflop/solver.wasm', import.meta.url));

const classes = (labels: string[]) => { const r = new Array(169).fill(0); for (const l of labels) r[HAND_BY_LABEL.get(l)!.index] = 1; return r; };
const cfg = (board: string, oop: string[], ip: string[]): PostflopConfig => ({
  pot: 10, stack: 25, board: parseCards(board), betSizes: [[0.75], [0.75]], raiseSizes: [[1], [1]], allinThreshold: 0.1, maxRaises: 1, addAllin: false,
  ranges: [classesToCombos(classes(oop)), classesToCombos(classes(ip))],
});
const A = cfg('Kh 8d 5c 2s', ['AA', 'KK', '88', 'QJs'], ['QQ', 'JJ', 'AKs', '87s']);
const C = cfg('As Td 4c 3h', ['TT', '44', 'AQo', 'KJs', '65s'], ['AA', 'KQs', 'JTs', '99']);
const solve = (token: number, config: PostflopConfig) => ({ kind: 'solve', token, config, maxIterations: 10, targetExploitability: 0, maxMs: 1e9 });

/* eslint-disable @typescript-eslint/no-explicit-any */
async function spawnWorker() {
  vi.resetModules();
  vi.stubGlobal('fetch', async () => new Response(bytes));
  (WebAssembly as unknown as { compileStreaming: unknown }).compileStreaming = async () => WebAssembly.compile(bytes);
  const replies: any[] = [];
  const self: any = { postMessage: (m: any) => replies.push(m) };
  vi.stubGlobal('self', self);
  vi.stubGlobal('postMessage', self.postMessage);
  await import('../src/lib/postflop/postflopWorker');
  let id = 0;
  return async (req: object) => {
    const myId = ++id;
    await self.onmessage({ data: { ...req, id: myId } });
    return { reply: replies.filter((r) => r.id === myId && !r.progress).pop(), progress: replies.filter((r) => r.id === myId && r.progress) };
  };
}
const firstRiverRoot = (sol: any) => {
  const chance = sol.nodes.findIndex((n: any) => n?.type === 'chance');
  return sol.nodes[chance].children[0];
};

afterEach(() => vi.unstubAllGlobals());

describe('postflop worker tokens and solve lifetime', () => {
  it('uses the client token, so a request for a solve of a terminated worker is refused, not served by a newer solve', async () => {
    const w1 = await spawnWorker();
    const a = (await w1(solve(1, A))).reply.result;
    expect(a.token).toBe(1);
    expect(a.stack).toBe(25);
    const w2 = await spawnWorker(); // "Dừng" terminated W1
    const { reply, progress } = await w2(solve(2, C));
    expect(reply.result.token).toBe(2);
    // the first progress message carries the tree size, before any iteration
    expect(progress[0].progress[0]).toBe(0);
    expect(progress[0].progress[2]).toBeGreaterThan(0);
    const stale = (await w2({ kind: 'street', token: 1, root: firstRiverRoot(a) })).reply;
    expect(stale.error).toMatch(/không còn trong bộ nhớ/);
    const ok = (await w2({ kind: 'street', token: 2, root: firstRiverRoot(reply.result) })).reply;
    expect(ok.error).toBeUndefined();
    expect(ok.result.size).toBeGreaterThan(0);
    // the EVs of a node are refused for the same reason, and computed for the live solve
    const { reachAlong } = await import('../src/lib/postflop/postflop');
    const reach = (sol: any) => reachAlong(sol, [0])[1];
    expect((await w2({ kind: 'actionEv', token: 1, node: 0, reach: reach(a) })).reply.error).toMatch(/không còn trong bộ nhớ/);
    const ev = (await w2({ kind: 'actionEv', token: 2, node: 0, reach: reach(reply.result) })).reply.result;
    expect(ev).toHaveLength(reply.result.nodes[0].actions.length * reply.result.hands[0].length);
  });

  it('a solve the engine refuses (empty range) keeps the previous solve usable', async () => {
    const w = await spawnWorker();
    const a = (await w(solve(1, A))).reply.result;
    const bad = (await w(solve(2, cfg('Kh Kd Kc 2s', ['KK'], ['QQ'])))).reply;
    expect(bad.error).toBeTruthy();
    const st = (await w({ kind: 'street', token: 1, root: firstRiverRoot(a) })).reply;
    expect(st.error).toBeUndefined();
    expect(st.result.size).toBeGreaterThan(0);
  });
});
