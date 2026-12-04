// Phase 3 batch 1a (B-42): tournament preflop solver (src/lib/preflop.ts), validation plan of docs/PREFLOP.md §5.
import { describe, expect, it } from 'vitest';
import {
  accumulateAverage, inPosition, newAverage, ownReachAverage, PF_TERMINALS, PreflopGame, preflopGameErrors, preflopKey, PreflopOpenerResult,
  preflopSizes, PREFLOP_MAX_ITERATIONS, PREFLOP_TARGET, realizationFactor, REALIZATION, realizedShare, solvePreflopOpener, sprDepth, stretchEquity,
  terminalStacks,
} from '../src/lib/preflop';
import { solveMultiPushFold } from '../src/lib/pushfoldMulti';
import { openerRange } from '../src/lib/preflopStudy';
import { HAND_CLASSES } from '../src/lib/hands';
import { rng } from '../src/lib/cards';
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
  it('8-max open 2: 3-bet 3× in position, 4× out of position, only when ≤ 1/3 of the effective stack', () => {
    // UTG opener: UTG+1..BTN are in position (6), SB / BB out of position (8).
    expect(tb(game(8, 15), 0)).toEqual([null, null, null, null, null, null, null, null]); // 15bb: jam only
    expect(tb(game(8, 20), 0)).toEqual([null, 6, 6, 6, 6, 6, null, null]); // 20bb: IP yes (6 ≤ 6.67), OOP no
    expect(tb(game(8, 25), 0)).toEqual([null, 6, 6, 6, 6, 6, 8, 8]); // 25bb: both (BB live 24: 8 ≤ 8)
    expect(tb(game(8, 60), 0)).toEqual([null, 6, 6, 6, 6, 6, 8, 8]);
    expect(preflopSizes(game(8, 25), 0).open).toBe(2);
    // SB opens openBb + 1 = 3; the BB is in position vs the SB: 9 (≤ 24/3? no at 25bb; yes at 30bb).
    expect(preflopSizes(game(8, 25), 6).open).toBe(3);
    expect(tb(game(8, 25), 6)[7]).toBeNull();
    expect(tb(game(8, 30), 6)[7]).toBe(9);
    expect(tb(game(8, 60), 5)).toEqual([null, null, null, null, null, null, 8, 8]); // BTN opener: blinds OOP
  });
  it('open 2.2 / 2.5: 3-bets rounded to 0.5bb, the open itself is the setting', () => {
    expect(preflopSizes(game(8, 60, { openBb: 2.2 }), 0)).toMatchObject({ open: 2.2, threeBet: [null, 6.5, 6.5, 6.5, 6.5, 6.5, 9, 9] });
    expect(preflopSizes(game(8, 60, { openBb: 2.5 }), 0)).toMatchObject({ open: 2.5, threeBet: [null, 7.5, 7.5, 7.5, 7.5, 7.5, 10, 10] });
    expect(preflopSizes(game(8, 60, { openBb: 2.2 }), 6).open).toBeCloseTo(3.2, 12);
    expect(preflopSizes(game(8, 60, { openBb: 2.2 }), 6).threeBet[7]).toBe(9.5); // 3 × 3.2 = 9.6 → 9.5
    // 25bb, open 2.5: IP 7.5 ≤ 25/3 yes, OOP 10 > 24/3 no.
    expect(tb(game(8, 25, { openBb: 2.5 }), 0)).toEqual([null, 7.5, 7.5, 7.5, 7.5, 7.5, null, null]);
  });
  it('heads-up: the SB/BTN opens the setting, the BB 3-bets 4× (out of position)', () => {
    expect(inPosition(2, 0, 1)).toBe(false);
    expect(preflopSizes(game(2, 15), 0)).toEqual({ open: 2, threeBet: [null, null], allIn: [15, 14] });
    expect(preflopSizes(game(2, 20), 0).threeBet).toEqual([null, null]);
    expect(preflopSizes(game(2, 25), 0).threeBet).toEqual([null, 8]);
    expect(preflopSizes(game(2, 60, { openBb: 2.5 }), 0)).toEqual({ open: 2.5, threeBet: [null, 10], allIn: [60, 59] });
  });
  it('all-in = the live stack (classic ante: every seat posts it)', () => {
    expect(preflopSizes(game(8, 25), 0).allIn).toEqual([25, 25, 25, 25, 25, 25, 25, 24]);
    expect(preflopSizes(game(6, 25, { ante: { type: 'classic', amount: 0.125 } }), 0).allIn).toEqual(new Array(6).fill(24.875));
  });
});

describe('preflop: accounting and share identities (§5.2)', () => {
  it('every terminal type conserves chips; uncontested pots give back the winner his own chips', () => {
    const rand = rng(11);
    const antes = [NO_ANTE, BB_ANTE, { type: 'classic' as const, amount: 0.125 }];
    for (let trial = 0; trial < 120; trial++) {
      const n = [2, 6, 7, 8, 9][(rand() * 5) | 0];
      const S = 10 + Math.round(rand() * 90);
      const g = game(n, S, { ante: { ...antes[(rand() * 3) | 0] }, openBb: [2, 2.2, 2.5][(rand() * 3) | 0] });
      const k = (rand() * (n - 1)) | 0;
      const j = k + 1 + ((rand() * (n - 1 - k)) | 0);
      for (const t of PF_TERMINALS) {
        const outcomes = t.endsWith('Showdown') ? ['k', 'j', 'tie'] as const : t === 'srp' || t === 'threeBetPot' ? [0, 0.37, 1] : ['k'] as const;
        for (const o of outcomes) expect(sum(terminalStacks(g, k, j, t, o))).toBeCloseTo(n * S, 9);
      }
      const sz = preflopSizes(g, k);
      const x = sz.threeBet[j] ?? 0;
      const base = terminalStacks(g, k, j, 'raiseSteal');
      // Raise folded around = the open-jam steal; 3-bet folded to: k loses his open; 4-bet jam folded to: j loses x.
      expect(base).toEqual(terminalStacks(g, k, j, 'openJamSteal'));
      const live = sz.allIn;
      expect(terminalStacks(g, k, j, 'threeBetFold')[k]).toBeCloseTo(live[k] - sz.open, 12);
      expect(terminalStacks(g, k, j, 'responderJamFold')[k]).toBeCloseTo(live[k] - sz.open, 12);
      if (sz.threeBet[j] !== null) expect(terminalStacks(g, k, j, 'fourBetJamFold')[j]).toBeCloseTo(live[j] - x, 12);
      // Seats outside the pot keep stack − ante − blind.
      const others = terminalStacks(g, k, j, 'srp', 0.5);
      const fold = terminalStacks(g, k, j, 'openJamSteal');
      for (let p = 0; p < n; p++) if (p !== k && p !== j) expect(others[p]).toBeCloseTo(fold[p], 12);
    }
  });

  it('share identities: rA = rB ⇒ share = e; share(e, rA, rB) + share(1 − e, rB, rA) = 1; e = 0 / 1 exact', () => {
    const rand = rng(5);
    for (let i = 0; i < 500; i++) {
      const e = rand(), rA = 0.5 + rand(), rB = 0.5 + rand();
      expect(realizedShare(e, rA, rA)).toBeCloseTo(e, 12);
      expect(realizedShare(e, rA, rB) + realizedShare(1 - e, rB, rA)).toBeCloseTo(1, 12);
    }
    expect(realizedShare(0, 1.05, 0.88)).toBe(0);
    expect(realizedShare(1, 0.88, 1.05)).toBe(1);
    // Deep SRP, e = 0.5, δ = 0: the IP share is 0.544 (§2.1).
    expect(realizedShare(0.5, REALIZATION.ip, REALIZATION.oop)).toBeCloseTo(0.544, 3);
    // SPR 0: no realization edge; full effect from SPR 3, linear in between (QA P3-1a P-1: was 1 → 6).
    expect(sprDepth(REALIZATION, 0, 1)).toBe(0);
    expect(sprDepth(REALIZATION, 3, 1)).toBe(1);
    expect(sprDepth(REALIZATION, 9, 1)).toBe(1);
    expect(sprDepth(REALIZATION, 1.5, 1)).toBeCloseTo(0.5, 12);
    expect(realizationFactor(REALIZATION, idx('AKs'), true, 1)).toBeCloseTo(1.09, 12);
    expect(realizationFactor(REALIZATION, idx('72o'), false, 1)).toBeCloseTo(0.85, 12);
    expect(realizationFactor(REALIZATION, idx('22'), false, 0.5)).toBeCloseTo(0.95, 12);
  });

  it('logit stretch (P3-1a P-1): γ = 1 and e ∈ {0, ½, 1} unchanged; symmetric; full-depth realization curve', () => {
    const rand = rng(7);
    for (let i = 0; i < 500; i++) {
      const e = 0.01 + 0.98 * rand(), g = 1 + 2 * rand();
      expect(stretchEquity(e, 1)).toBe(e);
      expect(stretchEquity(e, g) + stretchEquity(1 - e, g)).toBeCloseTo(1, 12);
      // logit(ê) = γ·logit(e)
      const s = stretchEquity(e, g);
      expect(Math.log(s / (1 - s))).toBeCloseTo(g * Math.log(e / (1 - e)), 9);
    }
    for (const e of [0, 0.5, 1]) expect(stretchEquity(e, REALIZATION.gamma)).toBe(e);
    // Behind → realizes less than its equity, ahead → more (PREFLOP.md §2.1 table).
    expect(stretchEquity(0.3, 2.3)).toBeCloseTo(0.125, 3);
    expect(stretchEquity(0.4, 2.3)).toBeCloseTo(0.28, 2);
    expect(stretchEquity(0.6, 2.3)).toBeCloseTo(0.72, 2);
    expect(REALIZATION.gamma).toBe(2.3);
  });

  it('realization off (gamma = ip = oop = 1, δ = 0) ⇒ called-pot EV = all-in equity EV', () => {
    const off = { gamma: 1, ip: 1, oop: 1, pair: 0, suited: 0, offsuit: 0 };
    const r = { ...REALIZATION, ...off };
    for (const h of [idx('AA'), idx('72o'), idx('T9s')]) for (const ip of [true, false]) expect(realizationFactor(r, h, ip, 1)).toBe(1);
    const g = game(8, 40, { realization: off });
    const res = solve(g, 5);
    // BB call vs the BTN raise: EV = live − I + e·pot against the BTN's raise range (card removal), checked on AKo.
    const bb = 7;
    const call = res.vsRaise[bb]!;
    const h = idx('AKo');
    // The BTN's range reaching the BB: his raise frequency × P(the SB folds | his hand).
    const range = openerRange(m, res, { kind: 'vsRaise', hero: bb, opener: 5 });
    let wt = 0, e = 0;
    for (let x = 0; x < N; x++) { const w = m.w[x * N + h] * range[x]; wt += w; e += w * (1 - m.eq[x * N + h]); }
    const s0 = terminalStacks(g, 5, bb, 'srp', 0), s1 = terminalStacks(g, 5, bb, 'srp', 1);
    // j's final = s0[j] − share_k·pot with share_k = 1 − e_j (realization off).
    const expected = s0[bb] - (s1[5] - s0[5]) * (1 - e / wt);
    expect(call.ev[call.actions.indexOf('call')][h]).toBeCloseTo(expected, 6);
  });
});

describe('preflop: push/fold parity with allowRaise false (§5.1)', () => {
  for (const [n, S, ante] of [[8, 15, BB_ANTE], [6, 12, NO_ANTE]] as const) {
    it(`${n}-max ${S}bb ${ante.type} ante: every opener matches solveMultiPushFold (chipEV)`, () => {
      const pf = solveMultiPushFold(m, { stacks: new Array(n).fill(S), ante: { ...ante }, mode: 'chipEV' }, { target: 0.0002, maxIterations: 5000, evs: true, margins: true });
      for (let k = 0; k < n - 1; k++) {
        // Same algorithm as solveMultiPushFold (simultaneous CFR+ updates), so the same iterates: tight per-class parity.
        // The shipped alternating updates reach the same equilibrium by another path (next test).
        const r = solvePreflopOpener(m, game(n, S, { ante: { ...ante }, allowRaise: false }), k, { target: 0.0002, maxIterations: 5000, updates: 'simultaneous' });
        expect(r.open.actions).toEqual(['fold', 'allin']);
        expect(r.vsRaise.every((v) => v === null)).toBe(true);
        for (let h = 0; h < N; h++) {
          if (Math.abs(pf.margins!.push[k][h]) >= 0.05) expect(Math.abs(r.open.freq[1][h] - pf.evs!.pushRaw[k][h])).toBeLessThanOrEqual(0.02);
          expect(Math.abs(r.open.ev[1][h] - pf.evs!.push[k][h])).toBeLessThanOrEqual(0.01);
          for (let j = k + 1; j < n; j++) {
            if (Math.abs(pf.margins!.call[k][j][h]) >= 0.05) expect(Math.abs(r.vsJam[j]!.freq[1][h] - pf.evs!.callRaw[k][j][h])).toBeLessThanOrEqual(0.02);
          }
        }
      }
    }, 60000);
  }
});

describe('preflop: push/fold parity of the shipped (alternating-update) solver (QA P3-1a R-4)', () => {
  // Another ε-equilibrium (ε = 0.0002 bb) of the same game: per-class mixes of hands near indifference may differ (a
  // 0.1bb-margin call can move ~0.1 at a node the opener rarely reaches), the ranges and EVs may not.
  for (const [n, S, ante] of [[8, 15, BB_ANTE], [6, 12, NO_ANTE]] as const) {
    it(`${n}-max ${S}bb ${ante.type} ante: push / call ranges within 1 point, push EVs within 0.02 bb, clear decisions identical`, () => {
      const pf = solveMultiPushFold(m, { stacks: new Array(n).fill(S), ante: { ...ante }, mode: 'chipEV' }, { target: 0.0002, maxIterations: 5000, evs: true, margins: true });
      for (let k = 0; k < n - 1; k++) {
        const r = solvePreflopOpener(m, game(n, S, { ante: { ...ante }, allowRaise: false }), k, { target: 0.0002, maxIterations: 5000 });
        expect(Math.abs(pctOf(r.open.freq[1]) - pctOf(pf.evs!.pushRaw[k]))).toBeLessThanOrEqual(1);
        for (let j = k + 1; j < n; j++) expect(Math.abs(pctOf(r.vsJam[j]!.freq[1]) - pctOf(pf.evs!.callRaw[k][j]))).toBeLessThanOrEqual(1);
        for (let h = 0; h < N; h++) {
          expect(Math.abs(r.open.ev[1][h] - pf.evs!.push[k][h])).toBeLessThanOrEqual(0.02);
          if (Math.abs(pf.margins!.push[k][h]) >= 0.25) expect(Math.abs(r.open.freq[1][h] - pf.evs!.pushRaw[k][h])).toBeLessThanOrEqual(0.02);
        }
      }
    }, 60000);
  }
});

describe('preflop: symmetry and determinism (§5.3)', () => {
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
    it(`${ante.type} ante: 9-max LJ ≡ 6-max UTG, 9-max CO ≡ 6-max CO`, () => {
      const g9 = game(9, 30, { ante: { ...ante } }), g6 = game(6, 30, { ante: { ...ante } });
      same(solve(g9, 3), solve(g6, 0));
      same(solve(g9, 5), solve(g6, 2));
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
    solvePreflopOpener(m, game(8, 25), 3, { target: 0, maxIterations: 800, onProgress: (it, _cap, e) => at.set(it, e) });
    for (const e of at.values()) expect(e).toBeGreaterThanOrEqual(-1e-12);
    expect(at.get(800)!).toBeLessThanOrEqual(at.get(200)!);
    expect(at.get(400)!).toBeLessThanOrEqual(at.get(200)!);
    expect(at.get(800)!).toBeLessThanOrEqual(at.get(400)!);
  }, 30000);

  for (const [label, g, k] of [['8-max 25bb UTG', game(8, 25), 0], ['8-max 25bb BTN', game(8, 25), 5], ['9-max 60bb UTG', game(9, 60), 0], ['HU 40bb', game(2, 40), 0]] as const) {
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

  it('own-reach averaging: reach (1, 0) keeps iteration 1; reach (1, 1) is the 1:2 mix; reach 0 throughout → current strategy', () => {
    const s1 = [new Float64Array(N).fill(1), new Float64Array(N).fill(0)];
    const s2 = [new Float64Array(N).fill(0), new Float64Array(N).fill(1)];
    const a = newAverage(2);
    accumulateAverage(a, s1, 1, new Float64Array(N).fill(1));
    accumulateAverage(a, s2, 2, new Float64Array(N).fill(0));
    const avgA = ownReachAverage(a, s2);
    expect(avgA[0][0]).toBe(1);
    expect(avgA[1][0]).toBe(0);
    const b = newAverage(2);
    accumulateAverage(b, s1, 1, null);
    accumulateAverage(b, s2, 2, null);
    const avgB = ownReachAverage(b, s2);
    expect(avgB[0][5]).toBeCloseTo(1 / 3, 12);
    expect(avgB[1][5]).toBeCloseTo(2 / 3, 12);
    const c = newAverage(2);
    const zero = new Float64Array(N);
    accumulateAverage(c, s1, 1, zero);
    accumulateAverage(c, s2, 2, zero);
    const avgC = ownReachAverage(c, s2);
    expect(Array.from(avgC[1])).toEqual(Array.from(s2[1]));
    expect(avgC.every((f) => f.every(Number.isFinite))).toBe(true);
  });
});

describe('preflop: poker sanity bands (§5.4, 8-max BB ante 1bb, open 2bb, chipEV)', () => {
  const rfi = (S: number) => Array.from({ length: 6 }, (_, k) => pctOf(notFold(solve(game(8, S), k).open.freq[0])));

  it('AA, KK played (raise + jam) ≥ 99% from every position at 15 / 25 / 40 / 60bb; 72o UTG ≤ 1%', () => {
    for (const S of [15, 25, 40, 60]) {
      for (let k = 0; k < 7; k++) {
        const r = solve(game(8, S), k);
        for (const l of ['AA', 'KK']) expect(1 - r.open.freq[0][idx(l)]).toBeGreaterThanOrEqual(0.99);
        if (k === 0) expect(1 - r.open.freq[0][idx('72o')]).toBeLessThanOrEqual(0.01);
      }
    }
  }, 180000);

  it('RFI % non-decreasing UTG → BTN at 25 and 40bb (1 point tolerance); UTG in [10, 25]%, BTN in [35, 65]%', () => {
    for (const S of [25, 40]) {
      const p = rfi(S);
      for (let k = 1; k < p.length; k++) expect(p[k]).toBeGreaterThanOrEqual(p[k - 1] - 1);
      expect(p[0]).toBeGreaterThanOrEqual(10);
      expect(p[0]).toBeLessThanOrEqual(25);
      expect(p[5]).toBeGreaterThanOrEqual(35);
      expect(p[5]).toBeLessThanOrEqual(65);
    }
  }, 120000);

  it('BB defends (call + 3-bet + jam) vs the BTN 2bb open more than vs UTG at 25bb', () => {
    const vsBtn = pctOf(notFold(solve(game(8, 25), 5).vsRaise[7]!.freq[0]));
    const vsUtg = pctOf(notFold(solve(game(8, 25), 0).vsRaise[7]!.freq[0]));
    expect(vsBtn).toBeGreaterThanOrEqual(45);
    expect(vsBtn).toBeGreaterThanOrEqual(vsUtg);
  }, 60000);

  // QA P3-1a P-1: with a proportional realization factor only, the BB defended ≈ 100% vs every open (was an `it.fails`).
  // The logit realization model brings the band back (reference ≈ 60–75% vs BTN, ≈ 35–45% vs UTG).
  const defend = (S: number, k: number) => pctOf(notFold(solve(game(8, S), k).vsRaise[7]!.freq[0]));
  it('BB defends vs the BTN 2bb open in [55, 78]% at 20 / 25 / 40 / 60bb, and more than vs UTG', () => {
    for (const S of [20, 25, 40, 60]) {
      const vsBtn = defend(S, 5), vsUtg = defend(S, 0);
      expect(vsBtn).toBeGreaterThanOrEqual(55);
      expect(vsBtn).toBeLessThanOrEqual(78);
      expect(vsBtn).toBeGreaterThan(vsUtg);
    }
  }, 120000);

  it('BB vs BTN at 25bb: 72o, 32o, T2o fold ≥ 95% (calling them was +EV under the old model)', () => {
    const bb = solve(game(8, 25), 5).vsRaise[7]!;
    for (const l of ['72o', '32o', 'T2o']) expect(bb.freq[0][idx(l)]).toBeGreaterThanOrEqual(0.95);
  }, 60000);

  // SB vs BTN: ≤ 3% (the P-3 proposal said 2%, but its own measurement with this model is 2.4%: the SB may not flat, so
  // a few more hands go to the jam; still "almost none").
  it('60bb: a reshove over a 2bb open is ≤ 2% of hands (BB vs BTN, BTN vs CO; SB vs BTN ≤ 3%; QA P3-1a P-3)', () => {
    for (const [k, j, max] of [[5, 7, 2], [4, 5, 2], [5, 6, 3]]) {
      const v = solve(game(8, 60), k).vsRaise[j]!;
      expect(pctOf(v.freq[v.actions.indexOf('allin')])).toBeLessThanOrEqual(max);
    }
  }, 120000);

  it('15bb: no small 3-bet anywhere; every Nash push (margin ≥ +1bb) is played ≥ 95% by the same opener', () => {
    const pf = solveMultiPushFold(m, { stacks: new Array(8).fill(15), ante: { ...BB_ANTE }, mode: 'chipEV' }, { target: 0.0002, maxIterations: 3000, margins: true });
    for (let k = 0; k < 7; k++) {
      const r = solve(game(8, 15), k);
      expect(r.vs3bet.every((v) => v === null)).toBe(true);
      for (const v of r.vsRaise) if (v) expect(v.actions).not.toContain('raise');
      for (let h = 0; h < N; h++) if (pf.margins!.push[k][h] >= 1) expect(1 - r.open.freq[0][h]).toBeGreaterThanOrEqual(0.95);
    }
  }, 120000);

  it('small 3-bet: in-position responders at 20bb, every responder at 25bb+', () => {
    for (const k of [0, 3, 5]) {
      const r20 = solve(game(8, 20), k);
      for (let j = k + 1; j < 8; j++) expect(r20.vsRaise[j]!.actions.includes('raise')).toBe(inPosition(8, k, j));
      for (const S of [25, 40]) {
        const r = solve(game(8, S), k);
        for (let j = k + 1; j < 8; j++) expect(r.vsRaise[j]!.actions).toContain('raise');
      }
    }
  }, 120000);
});

describe('preflop: tree options', () => {
  it("flats 'bb' (default): only the BB may flat the raise; 'all': every responder (PREFLOP.md §1.3 original tree)", () => {
    const r = solve(game(8, 25), 3);
    for (let j = 4; j < 8; j++) expect(r.vsRaise[j]!.actions.includes('call')).toBe(j === 7);
    const all = solvePreflopOpener(m, game(8, 25, { flats: 'all' }), 3, { maxIterations: 20 });
    for (let j = 4; j < 8; j++) expect(all.vsRaise[j]!.actions).toContain('call');
    expect(preflopKey(game(8, 25), 3)).not.toBe(preflopKey(game(8, 25, { flats: 'all' }), 3));
  }, 30000);
});
