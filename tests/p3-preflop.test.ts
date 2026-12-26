// Phase 3 batch 1a (B-42): tournament preflop solver (src/lib/preflop.ts), validation plan of docs/PREFLOP.md §5.
// What the ranges look like is checked on the shipped files (p3-grid.test.ts), the tree itself in preflop-tree.test.ts.
import { describe, expect, it } from 'vitest';
import {
  inPosition, PreflopGame, preflopGameErrors, preflopKey, PreflopOpenerResult, preflopSizes, PREFLOP_MAX_ITERATIONS, PREFLOP_TARGET, solvePreflopOpener,
} from '../src/lib/preflop';
import { solveMultiPushFold } from '../src/lib/pushfoldMulti';
import { HAND_CLASSES } from '../src/lib/hands';
import { BB_ANTE, idx, m, NO_ANTE, sum } from './helpers';

const N = 169;
const game = (n: number, stackBb: number, patch: Partial<PreflopGame> = {}): PreflopGame => ({ n, stackBb, ante: { ...BB_ANTE }, openBb: 2, ...patch });
/** Solves are shared between tests (deterministic). */
const cache = new Map<string, PreflopOpenerResult>();
const solve = (g: PreflopGame, k: number, opts: { target?: number; maxIterations?: number } = {}) => {
  const key = preflopKey(g, k) + JSON.stringify(opts);
  let r = cache.get(key);
  if (!r) cache.set(key, (r = solvePreflopOpener(m, g, k, opts)));
  return r;
};
/** % of the 1326 hands of a per-class weight. */
const pctOf = (f: ArrayLike<number>) => (HAND_CLASSES.reduce((a, h) => a + f[h.index] * h.combos.length, 0) / 1326) * 100;
const notFold = (f: Float64Array) => Array.from(f, (x) => 1 - x);

describe('preflop: validation', () => {
  it('Vietnamese errors for table size, stack, open size and ante; the solver throws them', () => {
    expect(preflopGameErrors(game(8, 25))).toEqual([]);
    expect(preflopGameErrors(game(5, 25))).toEqual(['Số người ở bàn phải là 2, 6, 7, 8 hoặc 9']);
    expect(preflopGameErrors(game(8, 9.5))).toEqual(['Stack phải từ 10 đến 100bb']);
    expect(preflopGameErrors(game(8, 101))).toEqual(['Stack phải từ 10 đến 100bb']);
    expect(preflopGameErrors(game(8, 25, { openBb: 1.5 }))).toEqual(['Cỡ open phải từ 2 đến 5bb']);
    expect(preflopGameErrors(game(8, 25, { openBb: 5.5 }))).toEqual(['Cỡ open phải từ 2 đến 5bb']);
    expect(preflopGameErrors(game(8, 25, { ante: { type: 'bb', amount: -1 } }))).toEqual(['Ante không hợp lệ']);
    expect(preflopGameErrors(game(8, 25, { ante: { type: 'x' as never, amount: 0 } }))).toEqual(['Ante không hợp lệ']);
    expect(preflopGameErrors(game(8, 25, { ante: { type: 'none', amount: 1 } }))).toEqual(['Ante không hợp lệ']);
    expect(() => solvePreflopOpener(m, game(5, 25), 0)).toThrow('Số người ở bàn phải là 2, 6, 7, 8 hoặc 9');
    expect(() => solvePreflopOpener(m, game(8, 25), 7)).toThrow('Vị trí người open không hợp lệ');
  });
});

describe('preflop: sizes (§1.2)', () => {
  const tb = (g: PreflopGame, k: number) => preflopSizes(g, k).threeBet;
  it('8-max open 2: 3-bet 3× in position, 4× out of position; smaller when a third of the stack is less, down to 2.5× / 2.7×', () => {
    // UTG opener: UTG+1..BTN are in position, SB / BB out of position.
    expect(tb(game(8, 13), 0)).toEqual(new Array(8).fill(null)); // all-in only
    expect(tb(game(8, 15), 0)).toEqual([null, 5, 5, 5, 5, 5, null, null]);
    expect(tb(game(8, 20), 0)).toEqual([null, 6, 6, 6, 6, 6, 6.5, 6]); // blinds 3× / 3.25×: BB live 19
    expect(tb(game(8, 25), 0)).toEqual([null, 6, 6, 6, 6, 6, 8, 8]);
    expect(tb(game(8, 60), 0)).toEqual([null, 6, 6, 6, 6, 6, 8, 8]);
    expect(preflopSizes(game(8, 25), 0).open).toBe(2);
    // SB opens openBb + 1 = 3; the BB is in position: 9, 8 at 25bb (a third of 24), none at 20bb.
    expect(preflopSizes(game(8, 25), 6).open).toBe(3);
    expect(tb(game(8, 20), 6)[7]).toBeNull();
    expect(tb(game(8, 25), 6)[7]).toBe(8);
    expect(tb(game(8, 30), 6)[7]).toBe(9);
    expect(tb(game(8, 60), 5)).toEqual([null, null, null, null, null, null, 8, 8]); // BTN opener: blinds OOP
  });
  it('open 2.2 / 2.5: 3-bets rounded to 0.5bb, the open itself is the setting', () => {
    expect(preflopSizes(game(8, 60, { openBb: 2.2 }), 0)).toMatchObject({ open: 2.2, threeBet: [null, 6.5, 6.5, 6.5, 6.5, 6.5, 9, 9] });
    expect(preflopSizes(game(8, 60, { openBb: 2.5 }), 0)).toMatchObject({ open: 2.5, threeBet: [null, 7.5, 7.5, 7.5, 7.5, 7.5, 10, 10] });
    expect(preflopSizes(game(8, 60, { openBb: 2.2 }), 6).open).toBeCloseTo(3.2, 12);
    expect(preflopSizes(game(8, 60, { openBb: 2.2 }), 6).threeBet[7]).toBe(9.5); // 3 × 3.2 = 9.6 → 9.5
  });
  it('4-bet: 2.2× the 3-bet in position, 2.5× out of position, smaller (at least 2×) up to half the stack', () => {
    // UTG vs an in-position 3-bet to 6: 15 out of position; vs the blinds' 8: 17.5 in position.
    expect(preflopSizes(game(8, 60), 0).fourBet).toEqual([null, 15, 15, 15, 15, 15, 17.5, 17.5]);
    expect(preflopSizes(game(8, 25), 0).fourBet).toEqual([null, 12.5, 12.5, 12.5, 12.5, 12.5, null, null]);
    expect(preflopSizes(game(8, 20), 0).fourBet).toEqual(new Array(8).fill(null));
    expect(preflopSizes(game(8, 60, { fourBet: false }), 0).fourBet).toEqual(new Array(8).fill(null));
    expect(preflopKey(game(8, 60, { fourBet: false }), 0)).not.toBe(preflopKey(game(8, 60), 0));
  });
  it('squeeze: one open more than the 3-bet, half an open more when the stack is short', () => {
    const at = (S: number) => preflopSizes(game(8, S), 4).squeeze; // CO opens
    expect([at(60)[5][6], at(60)[5][7], at(60)[6][7]]).toEqual([10, 10, 10]); // blinds: 8 + 2
    expect(at(30)[5][7]).toBe(9.5);
    expect(at(20)[5][7]).toBeNull();
    expect(preflopSizes(game(8, 60), 3).squeeze[4][5]).toBe(8); // BTN over HJ + CO: 6 + 2
    expect(at(60)[5][5]).toBeNull(); // nobody squeezes his own call
  });
  it('heads-up: the SB/BTN opens the setting, the BB 3-bets 4× (out of position)', () => {
    expect(inPosition(2, 0, 1)).toBe(false);
    expect(preflopSizes(game(2, 15), 0)).toMatchObject({ open: 2, threeBet: [null, null], fourBet: [null, null], iso: null, allIn: [15, 14] });
    expect(preflopSizes(game(2, 20), 0).threeBet).toEqual([null, 6]);
    expect(preflopSizes(game(2, 25), 0).threeBet).toEqual([null, 8]);
    expect(preflopSizes(game(2, 60, { openBb: 2.5 }), 0)).toMatchObject({ open: 2.5, threeBet: [null, 10], fourBet: [null, 22], iso: null, allIn: [60, 59] });
  });
  it('all-in = the live stack (classic ante: every seat posts it)', () => {
    expect(preflopSizes(game(8, 25), 0).allIn).toEqual([25, 25, 25, 25, 25, 25, 25, 24]);
    expect(preflopSizes(game(6, 25, { ante: { type: 'classic', amount: 0.125 } }), 0).allIn).toEqual(new Array(6).fill(24.875));
  });
});

describe('preflop: push/fold parity with allowRaise false (§5.1, QA P3-1a R-4)', () => {
  // The push/fold solver updates simultaneously, the preflop solver alternately: another ε-equilibrium (ε = 0.0002 bb)
  // of the same game. Per-class mixes of hands near indifference may differ (a 0.1bb-margin call can move ~0.1 at a node
  // the opener rarely reaches), the ranges, the EVs and the clear decisions may not. Push EVs within 0.035 bb:
  // the hands an opener never pushes see the callers' last mixes (2 solvers, each within its own 0.0002).
  for (const [n, S, ante] of [[8, 15, BB_ANTE], [6, 12, NO_ANTE]] as const) {
    it(`${n}-max ${S}bb ${ante.type} ante: push / call ranges within 1 point, push EVs within 0.035 bb, clear decisions identical`, () => {
      const pf = solveMultiPushFold(m, { stacks: new Array(n).fill(S), ante: { ...ante }, mode: 'chipEV' }, { target: 0.0002, maxIterations: 5000, evs: true, margins: true });
      for (let k = 0; k < n - 1; k++) {
        const r = solvePreflopOpener(m, game(n, S, { ante: { ...ante }, allowRaise: false }), k, { target: 0.0002, maxIterations: 5000, averaging: 1 });
        expect(r.open.actions).toEqual(['fold', 'allin']);
        expect(r.vsRaise.every((v) => v === null)).toBe(true);
        expect(Math.abs(pctOf(r.open.freq[1]) - pctOf(pf.evs!.pushRaw[k]))).toBeLessThanOrEqual(1);
        for (let j = k + 1; j < n; j++) expect(Math.abs(pctOf(r.vsJam[j]!.freq[1]) - pctOf(pf.evs!.callRaw[k][j]))).toBeLessThanOrEqual(1);
        for (let h = 0; h < N; h++) {
          expect(Math.abs(r.open.ev[1][h] - pf.evs!.push[k][h])).toBeLessThanOrEqual(0.035);
          if (Math.abs(pf.margins!.push[k][h]) >= 0.25) expect(Math.abs(r.open.freq[1][h] - pf.evs!.pushRaw[k][h])).toBeLessThanOrEqual(0.02);
          for (let j = k + 1; j < n; j++) {
            // Call nodes are reached less often than the root: a looser per-class tolerance (6-max 12bb: 0.021 at ≥ 0.25 bb).
            if (Math.abs(pf.margins!.call[k][j][h]) >= 0.25) expect(Math.abs(r.vsJam[j]!.freq[1][h] - pf.evs!.callRaw[k][j][h])).toBeLessThanOrEqual(0.05);
          }
        }
      }
    }, 60000);
  }
});

describe('preflop: symmetry and determinism (§5.3)', () => {
  const FIXED = { target: 0, maxIterations: 60 };
  const same = (a: PreflopOpenerResult, b: PreflopOpenerResult) => {
    const ns = a.n - 1 - a.k;
    expect(b.n - 1 - b.k).toBe(ns);
    for (let i = 0; i < a.open.freq.length; i++) for (let h = 0; h < N; h++) expect(Math.abs(a.open.freq[i][h] - b.open.freq[i][h])).toBeLessThanOrEqual(1e-9);
    for (let c = 1; c <= ns; c++) {
      const ra = a.vsRaise[a.k + c]!, rb = b.vsRaise[b.k + c]!;
      expect(ra.actions).toEqual(rb.actions);
      for (let i = 0; i < ra.freq.length; i++) for (let h = 0; h < N; h++) expect(Math.abs(ra.freq[i][h] - rb.freq[i][h])).toBeLessThanOrEqual(1e-9);
    }
  };
  for (const ante of [BB_ANTE, NO_ANTE]) {
    it(`${ante.type} ante: 9-max CO ≡ 6-max CO`, () => {
      const g9 = game(9, 30, { ante: { ...ante } }), g6 = game(6, 30, { ante: { ...ante } });
      same(solve(g9, 5, FIXED), solve(g6, 2, FIXED));
    }, 60000);
  }
  it('two solves are identical', () => {
    const a = solvePreflopOpener(m, game(8, 25), 4);
    const b = solvePreflopOpener(m, game(8, 25), 4);
    expect(b.exploitability).toBe(a.exploitability);
    expect(b.iterations).toBe(a.iterations);
    expect(Array.from(b.vsRaise[7]!.freq[2])).toEqual(Array.from(a.vsRaise[7]!.freq[2]));
  }, 30000);
});

describe('preflop: solver correctness (§5.5)', () => {
  it('exploitability ≥ 0 and non-increasing from 200 to 800 iterations (no target)', () => {
    const at = new Map<number, number>();
    solvePreflopOpener(m, game(8, 25), 5, { target: 0, maxIterations: 800, onProgress: (it, _cap, e) => at.set(it, e) });
    for (const e of at.values()) expect(e).toBeGreaterThanOrEqual(-1e-12);
    expect(at.get(800)!).toBeLessThanOrEqual(at.get(200)!);
    expect(at.get(400)!).toBeLessThanOrEqual(at.get(200)!);
    expect(at.get(800)!).toBeLessThanOrEqual(at.get(400)!);
  }, 30000);

  for (const [label, g, k] of [['8-max 25bb BTN', game(8, 25), 5], ['6-max 60bb UTG', game(6, 60), 0], ['HU 40bb', game(2, 40), 0]] as const) {
    it(`converges within the cap: ${label}`, () => {
      const r = solve(g, k);
      expect(r.converged).toBe(true);
      expect(r.exploitability).toBeLessThanOrEqual(PREFLOP_TARGET);
      expect(r.iterations).toBeLessThan(PREFLOP_MAX_ITERATIONS);
      // Strategy rows sum to 1, EVs finite, the best-EV action is played ≥ 50% when it beats the next by ≥ 0.1bb.
      const nodes = [r.open, ...r.vsRaise, ...r.vsJam, ...r.vs3bet, ...r.vs4bet, ...r.vsResponderJam].filter((x) => x !== null);
      for (const nd of nodes) {
        expect(nd!.freq.length).toBe(nd!.actions.length);
        for (let h = 0; h < N; h++) {
          expect(Math.abs(sum(nd!.freq.map((f) => f[h])) - 1)).toBeLessThanOrEqual(1e-9);
          const evs = nd!.ev.map((e) => e[h]);
          for (const e of evs) expect(Number.isFinite(e)).toBe(true);
        }
      }
      // Facing nodes the opener (almost) never reaches are barely trained (their regrets are weighted by that reach; the
      // UI hides them below 0.1%): checked when the opener raises / jams ≥ 2% of hands.
      const reached = (a: number) => pctOf(r.open.freq[a]) >= 2;
      const raiseA = r.open.actions.indexOf('raise'), jamA = r.open.actions.indexOf('allin');
      for (const nd of [r.open, ...(reached(raiseA) ? r.vsRaise : []), ...(reached(jamA) ? r.vsJam : [])].filter((x) => x !== null)) {
        for (let h = 0; h < N; h++) {
          const evs = nd!.ev.map((e) => e[h]);
          const order = evs.map((_, a) => a).sort((a, b) => evs[b] - evs[a]);
          if (evs[order[0]] - evs[order[1]] >= 0.1) expect(nd!.freq[order[0]][h]).toBeGreaterThanOrEqual(0.5);
        }
      }
    }, 60000);
  }
});
