// P4-0 tester: regression tests for the TS wrapper fixes (qa/reports/P4-0/tester.md T-1..T-3): board / range
// shape errors and step <= 0.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseCards } from '../src/lib/cards';
import { HAND_BY_LABEL } from '../src/lib/hands';
import { classesToCombos, PostflopEngine, PostflopConfig, solvePostflop } from '../src/lib/postflop/postflop';

const engine = new PostflopEngine(new WebAssembly.Module(readFileSync(new URL('../src/lib/postflop/solver.wasm', import.meta.url))));
const classes = (labels: string[]) => {
  const r = new Array(169).fill(0);
  for (const l of labels) r[HAND_BY_LABEL.get(l)!.index] = 1;
  return r;
};
const cfg = (over: Partial<PostflopConfig> = {}): PostflopConfig => ({
  pot: 10, stack: 10, board: parseCards('2c 7d 9h Ks 3c'), betSizes: [[1], [1]], raiseSizes: [[], []], allinThreshold: 0, maxRaises: 0, addAllin: true,
  ranges: [classesToCombos(classes(['QQ', 'AA'])), classesToCombos(classes(['KK', 'JTs']))], ...over,
});

describe('postflop wrapper fixes (QA P4-0 T-1..T-3)', () => {
  it('T-1: a board with 2 or 6 cards reports the board message, not the generic input error', () => {
    for (const board of ['2c 7d', '2c 7d 9h Ks 3c 4c']) {
      expect(() => engine.create(cfg({ board: parseCards(board) }))).toThrow('Board phải có 3 lá (flop), 4 lá (turn) hoặc 5 lá (river) khác nhau');
    }
  });

  it('T-2: a range array of the wrong length is rejected instead of silently spilling into the other player', () => {
    const long = new Float64Array(2000).fill(1);
    // OOP: 2000 entries -> currently accepted, OOP silently becomes "every combo" (overwritten tail = IP range)
    expect(() => engine.create(cfg({ ranges: [long, cfg().ranges[1]] }))).toThrow();
    // IP: currently a raw RangeError from Float64Array.set, not a solver message
    expect(() => engine.create(cfg({ ranges: [cfg().ranges[0], long] }))).toThrow(/range/i);
    expect(() => engine.create(cfg({ ranges: [cfg().ranges[0], long] }))).not.toThrow(RangeError);
  });

  it('T-3: solvePostflop with step <= 0 does not spin without progress', () => {
    let calls = 0;
    // guard: stop after 50 progress callbacks so the test cannot hang
    const s = solvePostflop(engine, cfg(), { maxIterations: 10, step: 0, targetExploitability: -1, onProgress: () => (++calls < 50 ? undefined : false) });
    expect(s.iterations).toBe(10); // step 0 is treated as 1
    expect(calls).toBe(10);
  });
});
