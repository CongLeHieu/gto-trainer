// Postflop solver prototype (Phase 4): the committed WASM build against the TS evaluator and river theory.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { evaluate } from '../src/lib/evaluator';
import { parseCards, rng } from '../src/lib/cards';
import { HAND_BY_LABEL } from '../src/lib/hands';
import {
  actionFrequencies, classesToCombos, classMix, comboIndex, decodeExport, encodeInput, NUM_COMBOS, PostflopEngine, reachAlong, PostflopConfig, solvePostflop,
} from '../src/lib/postflop/postflop';

const engine = new PostflopEngine(new WebAssembly.Module(readFileSync(new URL('../src/lib/postflop/solver.wasm', import.meta.url))));

function classes(labels: string[]): number[] {
  const r = new Array(169).fill(0);
  for (const l of labels) r[HAND_BY_LABEL.get(l)!.index] = 1;
  return r;
}

const base = (board: string, oop: string[], ip: string[]): PostflopConfig => ({
  pot: 10, stack: 10, board: parseCards(board), betSizes: [[1], [1]], raiseSizes: [[], []], allinThreshold: 0, maxRaises: 0, addAllin: true,
  ranges: [classesToCombos(classes(oop)), classesToCombos(classes(ip))],
});

describe('postflop wasm', () => {
  it('combo index matches the canonical order', () => {
    let i = 0;
    for (let a = 0; a < 52; a++) for (let b = a + 1; b < 52; b++) {
      expect(comboIndex(a, b)).toBe(i);
      expect(comboIndex(b, a)).toBe(i++);
    }
    expect(i).toBe(NUM_COMBOS);
  });

  it('Rust evaluator equals evaluator.ts on random 7-card hands', () => {
    const r = rng(7);
    for (let n = 0; n < 20000; n++) {
      const deck = Array.from({ length: 52 }, (_, i) => i);
      for (let k = 0; k < 7; k++) {
        const j = k + Math.floor(r() * (52 - k));
        [deck[k], deck[j]] = [deck[j], deck[k]];
      }
      const seven = deck.slice(0, 7);
      expect(engine.eval7(seven)).toBe(evaluate(seven));
    }
  });

  it('polarised river: IP bluffs half as many combos as value, OOP calls half', () => {
    const sol = solvePostflop(engine, base('2c 7d 9h Ks 3c', ['QQ'], ['KK', 'JTs', 'JTo']), { maxIterations: 2000, targetExploitability: 0.05 });
    expect(sol.exploitability).toBeLessThan(0.05);
    expect(sol.ev[0] + sol.ev[1]).toBeCloseTo(10, 6);
    const root = sol.nodes[0];
    if (root.type !== 'decision') throw new Error('root');
    const ipNode = root.actions[0].child; // OOP checks
    const [, ipReach] = reachAlong(sol, [0, ipNode]);
    const bet = actionFrequencies(sol, ipNode, ipReach)[1];
    expect(bet * 19).toBeCloseTo(4.5, 0); // 3 KK + 1.5 JT bluff combos of 19
    const ip = sol.nodes[ipNode];
    if (ip.type !== 'decision') throw new Error('ip');
    const facing = ip.actions[1].child;
    const [oopReach] = reachAlong(sol, [0, ipNode, facing]);
    expect(actionFrequencies(sol, facing, oopReach)[1]).toBeCloseTo(0.5, 1);
  });

  it('wide spot converges and per-hand data is consistent', () => {
    const cfg: PostflopConfig = {
      ...base('Ah 8d 5c 2s Kc', ['AA', 'KK', '88', '55', 'AKs', 'AKo', 'AQs', 'AQo', 'KQs', 'QJs', 'JTs', 'T9s', '76s', '66', '77'],
        ['AA', 'KK', 'AKo', 'AQo', 'ATs', 'KQo', 'QQ', 'JJ', 'TT', '99', '87s', '65s', '43s', 'A5s', 'K8s']),
      stack: 30, betSizes: [[0.33, 0.75], [0.33, 0.75]], raiseSizes: [[0.6], [0.6]], allinThreshold: 0.1, maxRaises: 2,
    };
    const progress: number[] = [];
    const sol = solvePostflop(engine, cfg, { maxIterations: 600, targetExploitability: 0.2, step: 50, onProgress: (_, e) => { progress.push(e); } });
    expect(sol.exploitability).toBeLessThanOrEqual(0.2);
    expect(progress[progress.length - 1]).toBeLessThan(progress[0]);
    for (const p of [0, 1] as const) {
      for (const h of sol.hands[p]) {
        expect(h.equity).toBeGreaterThanOrEqual(0);
        expect(h.equity).toBeLessThanOrEqual(1);
      }
    }
    // every decision node's strategy sums to 1 per hand
    for (const n of sol.nodes) {
      if (n.type !== 'decision') continue;
      if (!n.strategy) throw new Error('river spot: every strategy is loaded');
      const nh = sol.hands[n.player].length;
      for (let h = 0; h < nh; h++) {
        let s = 0;
        for (let a = 0; a < n.actions.length; a++) s += n.strategy[a * nh + h];
        expect(s).toBeCloseTo(1, 9);
      }
    }
  });

  it('rejects invalid configs and survives repeated solves (no leak of handles)', () => {
    const bad = base('2c 7d 9h Ks 3c', ['QQ'], ['KK']);
    expect(() => engine.create({ ...bad, board: [0, 0, 1, 2, 3] })).toThrow();
    expect(() => engine.create({ ...bad, ranges: [new Float64Array(NUM_COMBOS), bad.ranges[1]] })).toThrow();
    // an exploding tree (8 tiny sizes, 8 raises, deep stacks) is refused by the size limit before the solver allocates
    const tiny = [0.01, 0.02, 0.03, 0.04, 0.05, 0.06, 0.07, 0.08];
    expect(() => engine.create({ ...bad, stack: 1e6, betSizes: [tiny, tiny], raiseSizes: [tiny, tiny], maxRaises: 8 })).toThrow(/Cây quá lớn/);
    for (let k = 0; k < 50; k++) solvePostflop(engine, bad, { maxIterations: 20 });
    const s = engine.create(bad);
    s.dispose();
    expect(() => s.run(1)).toThrow();
  });

  it('decoder rejects a truncated buffer and encodeInput lays out the header', () => {
    const v = encodeInput(base('2c 7d 9h Ks 3c', ['QQ'], ['KK']));
    expect(Array.from(v.slice(0, 12))).toEqual([3, 10, 10, 0, 0, 1, 5, ...parseCards('2c 7d 9h Ks 3c')]);
    expect(v.length).toBe(12 + 4 + 2 + 2 * NUM_COMBOS);
    expect(() => decodeExport(new Float64Array([3, 0, 0, 0, 0, 1, 0, 0]))).toThrow();
  });
});

describe('postflop class mix', () => {
  it('aggregates the acting player per hand class', () => {
    const sol = solvePostflop(engine, base('2c 7d 9h Ks 3c', ['QQ'], ['KK', 'JTs', 'JTo']), { maxIterations: 500 });
    const root = sol.nodes[0];
    if (root.type !== 'decision') throw new Error('root');
    const ipNode = root.actions[0].child;
    const [, ipReach] = reachAlong(sol, [0, ipNode]);
    const mix = classMix(sol, ipNode, ipReach);
    const kk = mix[HAND_BY_LABEL.get('KK')!.index];
    expect(kk.weight).toBeCloseTo(3, 6); // 3 KK combos (Ks on board), all reach after OOP always checks
    expect(kk.freqs[1]).toBeGreaterThan(0.95); // KK always bets
    expect(mix[HAND_BY_LABEL.get('AA')!.index].weight).toBe(0);
    const sums = mix.filter((m) => m.weight > 0).map((m) => m.freqs.reduce((s, x) => s + x, 0));
    for (const s of sums) expect(s).toBeCloseTo(1, 9);
  });
});
