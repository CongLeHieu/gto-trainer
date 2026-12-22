// B-44 (PREFLOP.md §9): 4-bet to size + 5-bet jam branches and the stack-off mixture of called pots.
// The solver's conditional EVs of the new nodes are checked against a brute-force evaluation of the published profile
// (every class pair, the terminal stacks of terminalStacks and an independent share computation).
import { describe, expect, it } from 'vitest';
import { matrixTables } from '../src/lib/chips';
import {
  calledPot, inPosition, PF_TERMINALS, preflopKey, PreflopGame, PreflopOpenerResult, preflopSizes, REALIZATION, realizationFactor,
  realizedShare, solvePreflopOpener, stretchEquity, terminalStacks,
} from '../src/lib/preflop';
import { HAND_CLASSES } from '../src/lib/hands';
import { idx, m, NO_ANTE } from './helpers';

const N = 169;
const { w, win, tie } = matrixTables(m);
const COMBOS = HAND_CLASSES.map((h) => h.combos.length);
const game = (n: number, stackBb: number, patch: Partial<PreflopGame> = {}): PreflopGame => ({ n, stackBb, ante: { ...NO_ANTE }, openBb: 2.5, ...patch });

/** k's effective share σ of a called pot (inv each), computed from the model's definition (§2.1 + §9.2), not the solver's tables. */
function sigma(g: PreflopGame, k: number, j: number, inv: number, h: number, x: number): number {
  const r = { ...REALIZATION, ...g.realization };
  const s0 = terminalStacks(g, k, j, 'srp', 0);
  const live = preflopSizes(g, k).allIn;
  const E = Math.min(live[k], live[j]);
  // Dead money: the folded seats' posts (stack − final stack) + the antes of k and j (stack − live).
  let d = (g.stackBb - live[k]) + (g.stackBb - live[j]);
  for (let p = 0; p < g.n; p++) if (p !== k && p !== j) d += g.stackBb - s0[p];
  const { phi, pot, potAI, potEff, depth } = calledPot(r, inv, E, d);
  const ip = inPosition(g.n, k, j);
  const e = m.eq[h * N + x];
  const share = realizedShare(stretchEquity(e, 1 + depth * (r.gamma - 1)), realizationFactor(r, h, !ip, depth), realizationFactor(r, x, ip, depth));
  return ((1 - phi) * pot * share + phi * potAI * e) / potEff;
}

const sd = (g: PreflopGame, k: number, j: number, p: number, h: number, x: number) => {
  const i = h * N + x;
  return win[i] * terminalStacks(g, k, j, 'openJamShowdown', 'k')[p] + tie[i] * terminalStacks(g, k, j, 'openJamShowdown', 'tie')[p]
    + (1 - win[i] - tie[i]) * terminalStacks(g, k, j, 'openJamShowdown', 'j')[p];
};

/** P(the action reaches responder j | opener holds h) in the raise branch: the earlier responders fold (solver's independence model). */
function reachRaise(r: PreflopOpenerResult, j: number, h: number): number {
  let p = 1;
  for (let c = r.k + 1; c < j; c++) {
    const v = r.vsRaise[c]!;
    let nf = 0, tot = 0;
    for (let x = 0; x < N; x++) { tot += w[h * N + x]; nf += w[h * N + x] * (1 - v.freq[0][x]); }
    p *= 1 - nf / tot;
  }
  return p;
}

function bruteForce(g: PreflopGame, r: PreflopOpenerResult, j: number) {
  const k = r.k;
  const sz = preflopSizes(g, k);
  const x3 = sz.threeBet[j]!, y4 = sz.fourBet[j]!;
  const vr = r.vsRaise[j]!, v3 = r.vs3bet[j]!, v4 = r.vs4bet[j]!, v4r = r.vs4betRaise[j]!, v5 = r.vs5bet[j]!;
  const r3 = vr.freq[vr.actions.indexOf('raise')];
  const raise = r.open.freq[1];
  const T = (t: (typeof PF_TERMINALS)[number], p: number, out?: number) => terminalStacks(g, k, j, t, out)[p];
  // Opener: vs 3-bet (fold / call / raise / allin) and vs 5-bet, per h.
  const ev3 = [0, 1, 2, 3].map(() => new Float64Array(N)), ev5 = [0, 1].map(() => new Float64Array(N));
  for (let h = 0; h < N; h++) {
    let W3 = 0, W5 = 0;
    const a3 = [0, 0, 0, 0], a5 = [0, 0];
    for (let x = 0; x < N; x++) {
      const wt = w[h * N + x] * r3[x];
      if (!(wt > 0)) continue;
      W3 += wt;
      a3[0] += wt * T('threeBetFold', k);
      a3[1] += wt * T('threeBetPot', k, sigma(g, k, j, x3, h, x));
      const f4 = v4r.freq[0][x], c4 = v4r.freq[1][x], j5 = v4r.freq[2][x];
      const sdk = sd(g, k, j, k, h, x);
      a3[2] += wt * (f4 * T('fourBetFold', k) + c4 * T('fourBetPot', k, sigma(g, k, j, y4, h, x))
        + j5 * (v5.freq[0][h] * T('fiveBetFold', k) + v5.freq[1][h] * sdk));
      a3[3] += wt * (v4.freq[0][x] * T('fourBetJamFold', k) + v4.freq[1][x] * sdk);
      W5 += wt * j5;
      a5[0] += wt * j5 * T('fiveBetFold', k);
      a5[1] += wt * j5 * sdk;
    }
    for (let a = 0; a < 4; a++) ev3[a][h] = W3 > 0 ? a3[a] / W3 : NaN;
    for (let a = 0; a < 2; a++) ev5[a][h] = W5 > 0 ? a5[a] / W5 : NaN;
  }
  // Responder: vs 4-bet to size, per x.
  const ev4r = [0, 1, 2].map(() => new Float64Array(N));
  for (let x = 0; x < N; x++) {
    let W = 0;
    const a = [0, 0, 0];
    for (let h = 0; h < N; h++) {
      const wt = w[h * N + x] * raise[h] * reachRaise(r, j, h) * v3.freq[2][h];
      if (!(wt > 0)) continue;
      W += wt;
      a[0] += wt * T('fourBetFold', j);
      a[1] += wt * T('fourBetPot', j, sigma(g, k, j, y4, h, x));
      a[2] += wt * (v5.freq[0][h] * T('fiveBetFold', j) + v5.freq[1][h] * sd(g, k, j, j, h, x));
    }
    for (let i = 0; i < 3; i++) ev4r[i][x] = W > 0 ? a[i] / W : NaN;
  }
  return { ev3, ev5, ev4r };
}

describe('B-44: 4-bet to size / 5-bet jam (§9.1)', () => {
  it('sizes: 2.2× the 3-bet in position, 2.5× out of position, only up to 40% of the effective stack', () => {
    // 8-max BB ante 60bb open 2: UTG vs IP 3-bets (6) → 4-bet 15 OOP; vs the blinds' 3-bet (8) → 17.5 IP.
    const g8 = { n: 8, stackBb: 60, ante: { type: 'bb' as const, amount: 1 }, openBb: 2 };
    expect(preflopSizes(g8, 0).fourBet).toEqual([null, 15, 15, 15, 15, 15, 17.5, 17.5]);
    // 40bb: 15 ≤ 0.4 × 40 for IP 3-bettors only; 17.5 > 0.4 × 39 (BB) and > 16 (SB).
    expect(preflopSizes({ ...g8, stackBb: 40 }, 4).fourBet).toEqual([null, null, null, null, null, 15, null, null]);
    expect(preflopSizes({ ...g8, stackBb: 30 }, 0).fourBet.every((y) => y === null)).toBe(true);
    expect(preflopSizes({ ...g8, fourBet: false }, 0).fourBet.every((y) => y === null)).toBe(true);
    expect(preflopKey({ ...g8, fourBet: false }, 0)).not.toBe(preflopKey(g8, 0));
  });

  it('no 4-bet to size: the vs-3-bet node keeps fold / call / allin and the new nodes are null', () => {
    const r = solvePreflopOpener(m, game(6, 30), 2, { maxIterations: 20, target: 0 });
    for (let j = 3; j < 6; j++) {
      if (r.vs3bet[j]) expect(r.vs3bet[j]!.actions).toEqual(['fold', 'call', 'allin']);
      expect(r.vs4betRaise[j]).toBeNull();
      expect(r.vs5bet[j]).toBeNull();
    }
  });

  for (const [label, g, k] of [['HU 60bb', game(2, 60), 0], ['6-max 60bb CO', game(6, 60), 2]] as const) {
    it(`${label}: conditional EVs of vs 3-bet / vs 4-bet / vs 5-bet = brute force over the published profile`, () => {
      // A short solve keeps mixed strategies everywhere (a harder check than a converged pure profile).
      const r = solvePreflopOpener(m, g, k, { maxIterations: 30, target: 0 });
      let checked = 0;
      for (let j = k + 1; j < g.n; j++) {
        if (!r.vs4betRaise[j]) continue;
        expect(r.vs3bet[j]!.actions).toEqual(['fold', 'call', 'raise', 'allin']);
        expect(r.vs3bet[j]!.sizes[2]).toBe(preflopSizes(g, k).fourBet[j]);
        expect(r.vs4betRaise[j]!.actions).toEqual(['fold', 'call', 'allin']);
        expect(r.vs5bet[j]!.actions).toEqual(['fold', 'call']);
        const bf = bruteForce(g, r, j);
        const near = (got: Float64Array[], ref: Float64Array[]) => {
          for (let a = 0; a < ref.length; a++) for (let h = 0; h < N; h++) {
            if (Number.isNaN(ref[a][h])) continue;
            expect(Math.abs(got[a][h] - ref[a][h])).toBeLessThanOrEqual(1e-6);
            checked++;
          }
        };
        near(r.vs3bet[j]!.ev, bf.ev3);
        near(r.vs5bet[j]!.ev, bf.ev5);
        near(r.vs4betRaise[j]!.ev, bf.ev4r);
      }
      expect(checked).toBeGreaterThan(1000);
    });
  }

  it('converges within the cap with the 4-bet branches: 8-max 60bb UTG, HU 60bb', () => {
    for (const [g, k] of [[{ n: 8, stackBb: 60, ante: { type: 'bb' as const, amount: 1 }, openBb: 2 }, 0], [game(2, 60), 0]] as const) {
      const r = solvePreflopOpener(m, g, k);
      expect(r.converged).toBe(true);
      // Strategy rows of the new nodes sum to 1.
      for (const s of [...r.vs4betRaise, ...r.vs5bet, ...r.vs3bet]) {
        if (!s) continue;
        for (let h = 0; h < N; h++) expect(Math.abs(s.freq.reduce((a, f) => a + f[h], 0) - 1)).toBeLessThanOrEqual(1e-9);
      }
    }
  });
});

describe('B-44: stack-off mixture of called pots (§9.2)', () => {
  it('φ = clamp(1 − spr / commitSpr): 0 at SPR ≥ 3, 1 at SPR 0; commitSpr 0 = batch 1', () => {
    expect(calledPot(REALIZATION, 2, 25, 2.5).phi).toBe(0); // SRP 25bb: SPR 23 / 6.5 > 3
    const c = calledPot(REALIZATION, 15, 60, 2.5); // 4-bet pot 60bb: SPR 45 / 32.5 ≈ 1.38
    expect(c.phi).toBeCloseTo(1 - 45 / 32.5 / 3, 12);
    expect(c.invEff).toBeCloseTo((1 - c.phi) * 15 + c.phi * 60, 12);
    expect(c.potEff).toBeCloseTo((1 - c.phi) * 32.5 + c.phi * 122.5, 12);
    expect(calledPot({ ...REALIZATION, commitSpr: 0 }, 15, 60, 2.5).phi).toBe(0);
    expect(calledPot(REALIZATION, 25, 25, 2.5).phi).toBe(1);
  });

  it('chips are conserved at every called-pot terminal, whatever σ (uneven live stacks: BB ante)', () => {
    const g = { n: 8, stackBb: 60, ante: { type: 'bb' as const, amount: 1 }, openBb: 2 };
    for (const t of ['srp', 'threeBetPot', 'fourBetPot'] as const) {
      for (const s of [0, 0.3, 1]) {
        const st = terminalStacks(g, 0, 7, t, s);
        expect(st.reduce((a, b) => a + b, 0)).toBeCloseTo(8 * 60, 9);
      }
    }
  });

  it('value hands 4-bet to size at 60bb, and the 4-bet-jam share drops (QA P3-1a P-3 remainder)', () => {
    const g = { n: 8, stackBb: 60, ante: { type: 'bb' as const, amount: 1 }, openBb: 2 };
    const r = solvePreflopOpener(m, g, 0);
    const v3 = r.vs3bet[5]!;
    const share = (a: number) => {
      let num = 0, den = 0;
      for (let h = 0; h < N; h++) { const wt = COMBOS[h] * r.open.freq[1][h]; num += wt * v3.freq[a][h]; den += wt; }
      return num / den;
    };
    expect(share(2)).toBeGreaterThan(0.1); // 4-bet to size
    expect(share(3)).toBeLessThan(0.1); // 4-bet jam (batch 1 model: 22%)
    for (const l of ['KK', 'QQ', 'AKs']) expect(v3.freq[2][idx(l)] + v3.freq[3][idx(l)]).toBeGreaterThan(0.99);
  });
});
