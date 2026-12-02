// QA round B-2 fixes: field model (R-1 / P-1), PKO bounty split (P-2), performance (F-1..F-5, P-6), validation (R-5),
// busted-player DP paths (R-6).
import { describe, it, expect } from 'vitest';
import {
  icm, icmEquity, icmReport, bubbleFactor, bubbleFactorMatrix, realisticField, realisticGroups, bountyValue, matrixStateBudget,
  REALISTIC_FIELD_SHAPE, MATRIX_WORK, EXACT_HARD_LIMIT, FieldGroup,
} from '../src/lib/icm';
import { generatePayouts, PAYOUT_CURVES } from '../src/lib/tournament';
import { sum } from './helpers';

/** Memoised remaining-set Malmuth–Harville oracle (stacks > 0, n ≤ 16). */
function oracle(stacks: number[], pay: number[]): number[] {
  const n = stacks.length;
  const cache = new Map<number, number[]>();
  const go = (rem: number): number[] => {
    const c = cache.get(rem);
    if (c) return c;
    let pc = 0;
    let tot = 0;
    for (let i = 0; i < n; i++) if ((rem >> i) & 1) { pc++; tot += stacks[i]; }
    const place = n - pc;
    const out = new Array(n).fill(0);
    if (pc && place < pay.length) {
      for (let i = 0; i < n; i++) {
        if (!((rem >> i) & 1)) continue;
        const p = stacks[i] / tot;
        const sub = go(rem & ~(1 << i));
        out[i] += p * pay[place];
        for (let k = 0; k < n; k++) out[k] += p * sub[k];
      }
    }
    cache.set(rem, out);
    return out;
  };
  return go((1 << n) - 1);
}

/** Bubble-factor oracle with zero-stack handling: a busted player takes the last place (pay[n − 1]). */
function bfOracle(stacks: number[], pay: number[], i: number, j: number): number {
  const x = Math.min(stacks[i], stacks[j]);
  const w = stacks.slice(); w[i] += x; w[j] -= x;
  const l = stacks.slice(); l[i] -= x; l[j] += x;
  const ev = (s: number[]) => {
    const alive = s.map((v, k) => [v, k]).filter(([v]) => v > 0);
    const e = oracle(alive.map(([v]) => v), pay);
    const at = alive.findIndex(([, k]) => k === i);
    return at >= 0 ? e[at] : pay[s.length - 1] ?? 0;
  };
  const b = ev(stacks);
  return (b - ev(l)) / (ev(w) - b);
}

const expand = (table: number[], groups: FieldGroup[]) => [...table, ...groups.flatMap((g) => Array<number>(g.count).fill(g.stack))];

describe('B-2 fix R-1: merged fallback keeps short stacks explicit', () => {
  // Reviewer's case: 5,000 entries, top 15% (750 paid), bubble (751 left), short stacks at the table.
  const pay = generatePayouts(5000, PAYOUT_CURVES.top15).slice(0, 751);
  const table = [60, 4, 30, 2.5, 25, 40, 8, 35, 30];
  const others = { count: 742, stack: 30 };

  it('report matrix: BF 4bb vs 60bb ≈ 2.12 (exact), not 1.64; every cell within 0.02 of exact', () => {
    const rep = icmReport({ stacks: table, payouts: pay, others });
    const exact = bubbleFactorMatrix(table, pay, others, { stateBudget: 1 << 26 });
    expect(exact.method).toBe('exact');
    expect(exact.bf[1][0]).toBeCloseTo(2.124, 2);
    expect(Math.abs(rep.matrix.bf[1][0] - 2.124)).toBeLessThan(0.02);
    for (let i = 0; i < 9; i++) for (let j = 0; j < 9; j++) if (i !== j) expect(Math.abs(rep.matrix.bf[i][j] - exact.bf[i][j])).toBeLessThan(0.02);
    // Merged under the work budget, but the short stacks stayed explicit.
    expect(rep.matrix.method).toBe('merged');
    expect(rep.matrix.approx!.explicitSeats).toBeGreaterThanOrEqual(5);
  });

  it('a tight budget still keeps the extreme stacks explicit and stays close to exact', () => {
    const exact = icm(table, pay, others, { stateBudget: 1 << 26 });
    const approx = icm(table, pay, others, { stateBudget: 1 << 16 }); // total for all merged evaluations
    expect(approx.method).toBe('merged');
    table.forEach((_, i) => expect(Math.abs(approx.equity[i] / exact.equity[i] - 1)).toBeLessThan(0.005));
    expect(sum(approx.equity) + 742 * approx.groupEach[0]).toBeCloseTo(sum(pay), 12);
  });
});

describe('B-2 fix P-1: field described by up to 3 stack groups', () => {
  it('multi-group DP equals brute force with the field made explicit', () => {
    const pays = [[0.5, 0.3, 0.2], [0.4, 0.25, 0.15, 0.1, 0.06, 0.04], [1], [0.6, 0.4]];
    let n = 0;
    for (let c = 0; c < 120; c++) {
      const table = Array.from({ length: 1 + (c % 4) }, (_, i) => 1 + ((c * 7 + i * 13) % 17));
      const groups = Array.from({ length: 1 + (c % 3) }, (_, g) => ({ count: (c + g) % 4, stack: 2 + ((c * 3 + g * 5) % 11) }));
      const all = expand(table, groups);
      if (all.length < 2 || all.length > 13) continue;
      const pay = pays[c % pays.length];
      const ex = oracle(all, pay);
      const r = icm(table, pay, groups);
      expect(r.method).toBe('exact');
      table.forEach((_, i) => expect(r.equity[i]).toBeCloseTo(ex[i], 12));
      let off = table.length;
      groups.forEach((g, gi) => {
        if (g.count) { expect(r.groupEach[gi]).toBeCloseTo(ex[off], 12); off += g.count; } else expect(r.groupEach[gi]).toBe(0);
      });
      n++;
    }
    expect(n).toBeGreaterThan(60);
  });

  it('realisticField: 30/45/25 split, chips preserved, short < avg < big', () => {
    const g = realisticField(93, 30);
    expect(g.map((x) => x.count)).toEqual([28, 42, 23]);
    expect(sum(g.map((x) => x.count * x.stack))).toBeCloseTo(93 * 30, 9);
    expect(g[0].stack).toBeLessThan(15);
    expect(g[2].stack).toBeGreaterThan(55);
    expect(sum(REALISTIC_FIELD_SHAPE.map((s) => s.share * s.factor))).toBeCloseTo(1, 3);
    expect(g.map((x) => x.label)).toEqual(['ngắn', 'vừa', 'lớn']);
    expect(realisticField(1, 20)).toEqual([{ label: 'vừa', count: 1, stack: 20 }]);
    expect(realisticField(0, 20)).toEqual([]);
    // All three groups (empty ones included) keep their shape index and label.
    expect(realisticGroups(1, 20).map((x) => [x.label, x.count])).toEqual([['ngắn', 0], ['vừa', 1], ['lớn', 0]]);
    expect(realisticGroups(2, 20).map((x) => x.label)).toEqual(['ngắn', 'vừa', 'lớn']);
    expect(realisticGroups(NaN, 20).map((x) => x.count)).toEqual([0, 0, 0]);
  });

  // Poker-critic's explicit log-normal (CV 0.8) field, independent MC: hero 8bb $EV and BFs (table 8/45/22/14/60/30/11/26).
  const table = [8, 45, 22, 14, 60, 30, 11, 26];
  const cases = [
    { N: 1000, curve: 'top10', left: 101, ev: 0.00451, bf: { '0,1': 1.89, '3,2': 1.75, '2,1': 1.65, '1,2': 1.14 } },
    { N: 200, curve: 'top15', left: 31, ev: 0.01537, bf: { '0,1': 1.92, '3,2': 2.0, '2,1': 2.01, '1,2': 1.21 } },
  ] as const;
  for (const c of cases) {
    it(`${c.N} entries, ${c.left} left: realistic preset matches the explicit uneven field; average field understates`, () => {
      const pay = generatePayouts(c.N, PAYOUT_CURVES[c.curve]).slice(0, c.left);
      const m = c.left - table.length;
      const real = icmReport({ stacks: table, payouts: pay, others: realisticField(m, 30) });
      const avg = icmReport({ stacks: table, payouts: pay, others: { count: m, stack: 30 } });
      expect(Math.abs(real.equity[0] / c.ev - 1)).toBeLessThan(0.05);
      expect(avg.equity[0]).toBeLessThan(real.equity[0]);
      for (const [key, want] of Object.entries(c.bf)) {
        const [i, j] = key.split(',').map(Number);
        expect(Math.abs(real.matrix.bf[i][j] - want), `BF ${table[i]} vs ${table[j]}`).toBeLessThan(0.1);
      }
      expect(avg.matrix.bf[0][1]).toBeLessThan(real.matrix.bf[0][1] - 0.2); // short stack pressure understated
      expect(sum(real.equity) + sum(real.groupEach.map((e, g) => e * realisticField(m, 30)[g].count))).toBeCloseTo(sum(pay), 9);
    });
  }

  it('over budget: biggest groups are merged first, labelled, and the pool is conserved', () => {
    const pay = generatePayouts(1000, PAYOUT_CURVES.top15);
    const groups = realisticField(400, 25);
    const r = icm([20, 8, 40], pay, groups, { stateBudget: 20000 });
    expect(r.method).toBe('merged');
    expect(r.approx!.fieldGroups).toBeLessThan(3);
    expect(sum(r.equity) + sum(r.groupEach.map((e, g) => e * groups[g].count))).toBeCloseTo(sum(pay), 12);
    expect(r.groupEach[0]).toBeLessThan(r.groupEach[2]);
  });

  it('validation: at most 3 groups; per-group messages', () => {
    expect(() => icm([10], [1], [{ count: 1, stack: 1 }, { count: 1, stack: 2 }, { count: 1, stack: 3 }, { count: 1, stack: 4 }])).toThrow(/Tối đa 3 nhóm/);
    expect(() => icm([10], [1], [{ count: 1, stack: 1 }, { count: 2, stack: 0 }])).toThrow(/Stack mỗi nhóm/);
    expect(() => icm([10], [1], [{ count: 1.5, stack: 1 }])).toThrow(/nguyên/);
  });
});

describe('B-2 fix P-2: PKO bounty split', () => {
  it('cash now = bounty × (1 − progressive), the rest goes to your own head', () => {
    expect(bountyValue(2, { share: 0.5, progressive: 0.5 })).toEqual({ cash: 0.5, toHead: 0.5 });
    expect(bountyValue(1, { share: 0.5, progressive: 0.5 })).toEqual({ cash: 0.25, toHead: 0.25 });
    expect(bountyValue(2, { share: 0.5, progressive: 0 })).toEqual({ cash: 1, toHead: 0 }); // standard KO
  });
});

describe('B-2 fix F-1..F-5, P-6: performance', () => {
  it('matrix work budget: 10 seats, 256 paid is merged within 0.02 BF of exact and fast', () => {
    const s10 = [12, 18, 25, 30, 35, 40, 45, 50, 60, 80];
    const p256 = generatePayouts(1707, PAYOUT_CURVES.top15).slice(0, 256);
    const others = { count: 255, stack: 40 };
    expect(matrixStateBudget(10) * (1 + 90) * 10).toBeLessThanOrEqual(MATRIX_WORK);
    const t0 = performance.now();
    const rep = icmReport({ stacks: s10, payouts: p256, others });
    const ms = performance.now() - t0;
    const exact = bubbleFactorMatrix(s10, p256, others, { stateBudget: 1 << 26 });
    for (let i = 0; i < 10; i++) for (let j = 0; j < 10; j++) if (i !== j) expect(Math.abs(rep.matrix.bf[i][j] - exact.bf[i][j])).toBeLessThan(0.02);
    expect(ms).toBeLessThan(2000); // was ~0.8-1 s exact; ~0.2 s now (generous bound for CI noise)
  });

  it('identical stack sets are solved once: matrix with ties equals independent pairwise BFs (1e-12)', () => {
    const pay = generatePayouts(1000, PAYOUT_CURVES.top15);
    const t = [25, 25, 25, 10, 25, 40];
    const others = { count: 200, stack: 25 };
    const m = bubbleFactorMatrix(t, pay, others);
    expect(m.method).toBe('exact');
    for (let i = 0; i < t.length; i++) for (let j = 0; j < t.length; j++) {
      if (i !== j) expect(Math.abs(m.bf[i][j] - bubbleFactor(t, pay, i, j, others)) / m.bf[i][j]).toBeLessThan(1e-12);
    }
  });

  it('huge field (1M others): only the paid places are allocated; finishes and conserves the pool', () => {
    const pay = generatePayouts(1_000_010, PAYOUT_CURVES.top15).slice(0, 2000);
    const r = icm([30, 10, 50], pay, { count: 1_000_000, stack: 25 });
    expect(sum(r.equity) + 1_000_000 * r.groupEach[0]).toBeCloseTo(sum(pay), 9);
  });

  it('plain-list matrix: 16 players is budgeted (merged, close to exact); > 18 rejected', () => {
    const st = Array.from({ length: 16 }, (_, i) => 5 + ((i * 7) % 23));
    const pay = [0.3, 0.2, 0.15, 0.1, 0.08, 0.06, 0.05, 0.03, 0.02, 0.01];
    const t0 = performance.now();
    const m = bubbleFactorMatrix(st, pay);
    expect(performance.now() - t0).toBeLessThan(3000);
    const exact = bubbleFactorMatrix(st, pay, undefined, { stateBudget: 1 << 20 });
    expect(exact.method).toBe('exact');
    for (let i = 0; i < 16; i++) for (let j = 0; j < 16; j++) if (i !== j) expect(Math.abs(m.bf[i][j] - exact.bf[i][j])).toBeLessThan(0.05);
    expect(() => bubbleFactorMatrix(Array(19).fill(10), pay)).toThrow(/tối đa 18/);
  });

  it('Monte Carlo: default sample count is sane, partial selection matches exact within 4 SE', () => {
    const st = Array.from({ length: 19 }, (_, i) => 2 + i);
    const pay = [0.3, 0.2, 0.15, 0.1, 0.08, 0.06, 0.05, 0.03, 0.02, 0.01];
    const mc = icm(st, pay, undefined, { seed: 4 });
    expect(mc.method).toBe('montecarlo');
    expect(mc.samples!).toBeGreaterThanOrEqual(1000);
    const ex = icmEquity(st, pay, { method: 'exact' });
    st.forEach((_, i) => expect(Math.abs(mc.equity[i] - ex[i])).toBeLessThan(4 * mc.stdErr + 1e-9));
    expect(sum(mc.equity)).toBeCloseTo(sum(pay), 12);
    expect(icm(Array(1000).fill(1), pay).samples!).toBeGreaterThanOrEqual(1000);
  });
});

describe('B-2 fix R-5 / T-1 / T-2: validation and numerics', () => {
  it('rejects bad sample counts and oversized exact requests with Vietnamese messages', () => {
    expect(() => icm(Array(20).fill(1), [1], undefined, { samples: NaN })).toThrow(/Số mẫu Monte Carlo/);
    expect(() => icm(Array(20).fill(1), [1], undefined, { samples: 0 })).toThrow(/Số mẫu Monte Carlo/);
    expect(() => icm(Array(EXACT_HARD_LIMIT + 1).fill(1), [1], undefined, { method: 'exact' })).toThrow(/Tính chính xác tối đa/);
  });

  it('huge / tiny stacks with a field: finite, conserved', () => {
    const pay = generatePayouts(1000, PAYOUT_CURVES.top15);
    const big = icmReport({ stacks: [1e308, 1e308, 5e307], payouts: pay, others: [{ count: 3, stack: 1e308 }] });
    expect(big.equity.every(Number.isFinite)).toBe(true);
    expect(sum(big.chipShare) + 3 * big.groupChipShare[0]).toBeCloseTo(1, 12);
    const tiny = icm([1e-320, 1e-321], [0.6, 0.4], [{ count: 2, stack: 1e-319 }]);
    expect(tiny.equity.every(Number.isFinite)).toBe(true);
    expect(sum(tiny.equity) + 2 * tiny.groupEach[0]).toBeCloseTo(1, 12);
  });
});

describe('B-2 fix R-6: busted (0-chip) players in the DP', () => {
  it('bubble factors with equal stacks (loser busts) match a zero-aware brute force', () => {
    const pay = [0.5, 0.3, 0.2];
    expect(bubbleFactor([10, 10, 5, 20], pay, 0, 1)).toBeCloseTo(2.030186255619781, 12);
    const cases: [number[], number[]][] = [
      [[10, 10, 5, 20], pay], [[8, 8, 8, 8, 8], [0.4, 0.3, 0.2, 0.1]], [[3, 7, 7, 12, 1, 7], [0.45, 0.27, 0.18, 0.1]], [[5, 5], [0.65, 0.35]],
    ];
    for (const [st, p] of cases) {
      for (let i = 0; i < st.length; i++) for (let j = 0; j < st.length; j++) {
        if (i === j) continue;
        const want = bfOracle(st, p, i, j);
        const got = bubbleFactor(st, p, i, j);
        if (Number.isFinite(want)) expect(got).toBeCloseTo(want, 10);
      }
    }
  });

  it('several busted table players split the remaining places', () => {
    // Two 0-chip players (after all-ins) are not valid inputs, so check via the DP through a bubble factor outcome
    // where the loser busts with a field: equals the explicit field computation.
    const pay = [0.4, 0.3, 0.2, 0.1];
    const bf = bubbleFactor([6, 6, 9], pay, 0, 1, { count: 2, stack: 4 });
    const explicit = bfOracle([6, 6, 9, 4, 4], pay, 0, 1);
    expect(bf).toBeCloseTo(explicit, 12);
  });
});
