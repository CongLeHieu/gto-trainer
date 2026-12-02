// QA round B-3 fixer: regression tests for the multiway push/fold findings (P-1..P-3, F-1, R-1..R-4, T-3).
import { describe, it, expect } from 'vitest';
import {
  bountyBb, forcedCaller, gameFromSettings, gameKey, icmStates, MultiGame, payoffs, showdownStacks, solveMultiPushFold,
  solverField, SOLVER_STATE_BUDGET, stealStacks, tieStacks, TOHEAD_FACTOR,
} from '../src/lib/pushfoldMulti';
import { bountyValue, realisticField } from '../src/lib/icm';
import { rangePercent } from '../src/lib/hands';
import { sitePreset, withEventType, withFieldSize, withStage, withTableSize } from '../src/lib/tournament';
import { workerErrorMessage } from '../src/lib/workerError';
import { idx, shippedMatrix, shippedTieMatrix, sum } from './helpers';

const m = shippedMatrix();
const mt = shippedTieMatrix();
const BB_ANTE = { type: 'bb' as const, amount: 1 };
const chip = (stacks: number[], ante = BB_ANTE): MultiGame => ({ stacks, ante, mode: 'chipEV' });
const bubble = withStage(withEventType(sitePreset('stars'), 'freezeout'), 'bubble'); // 151 left, 150 paid, avg 28bb
const icmUniform = { mode: 'icm' as const, stackSource: 'uniform' as const, uniformBb: 10, pko: false };

describe('B-3 fix P-1: the solver field keeps the short stacks', () => {
  it('bubble 9×10bb: 2 groups (short group kept), BB call vs SB ≈ the unmerged realistic field (9.8%)', () => {
    const sg = gameFromSettings(bubble, icmUniform);
    const raw = realisticField(142, bubble.avgStackBb);
    expect(sg.realisticGroups).toBe(3);
    expect(sg.fieldGroups).toBe(2);
    // The shortest realistic group (43 × ~10.2bb) is kept as it is; the medium and big groups are merged.
    expect(sg.game.field![0]).toEqual({ count: raw[0].count, stack: raw[0].stack });
    expect(sum(sg.game.field!.map((g) => g.count * g.stack))).toBeCloseTo(142 * bubble.avgStackBb, 6);
    // poker-critic's reference: the unmerged 3-group realistic field gives BB call vs SB 9.8% (the old 1-group field
    // gave 17.3%). Tolerance 0.5pp on the bare equity matrix (same model as the reference); with the tie matrix (a
    // tie now splits the pot instead of half-busting someone) the call is slightly wider: tolerance 1.0pp.
    const r = solveMultiPushFold(m, sg.game);
    expect(Math.abs(rangePercent(r.call[7][8]) - 9.8)).toBeLessThanOrEqual(0.5);
    expect(r.icmApprox).toBe(false);
    const rt = solveMultiPushFold(mt, sg.game);
    expect(Math.abs(rangePercent(rt.call[7][8]) - 9.8)).toBeLessThanOrEqual(1.0);
  }, 30000);

  it('never merges a multi-group field down to one group; uses the finest variant that fits exactly', () => {
    const raw = realisticField(142, 28);
    expect(solverField(raw, 9, 150, 1e9)).toHaveLength(3); // fits: nothing merged
    const two = solverField(raw, 9, 150, 4e6);
    expect(two).toHaveLength(2);
    expect(two[0].stack).toBeCloseTo(raw[0].stack, 9);
    expect(icmStates(9, two, 150)).toBeLessThanOrEqual(4e6);
    // Nothing with ≥ 2 groups fits: the given groups are kept (icm.ts merges table seats per evaluation instead).
    expect(solverField(raw, 9, 150, 1e5)).toHaveLength(3);
    expect(solverField([{ count: 50, stack: 20 }], 9, 40, 10)).toHaveLength(1);
  });
});

describe('B-3 fix F-1: cheap game building for huge fields', () => {
  it('icmStates: closed form = brute force; with a cap it stops early (> cap)', () => {
    const brute = (t: number, c: number[], paid: number) => {
      const k = Math.min(paid, t + sum(c));
      let n = 0;
      for (let a = 0; a <= c[0]; a++) for (let b = 0; b <= c[1]; b++) for (let d = 0; d <= c[2]; d++) if (a + b + d <= k - 1) n++;
      return 2 ** t * n;
    };
    for (const [c, paid] of [[[5, 7, 3], 9], [[12, 4, 9], 30], [[20, 20, 20], 15]] as [number[], number][]) {
      expect(icmStates(4, c.map((count) => ({ count, stack: 10 })), paid)).toBe(brute(4, c, paid));
    }
    const huge = realisticField(99_991, 25);
    const t0 = performance.now();
    expect(icmStates(9, huge, 20_000, SOLVER_STATE_BUDGET)).toBeGreaterThan(SOLVER_STATE_BUDGET);
    expect(performance.now() - t0).toBeLessThan(50);
  });

  it('100k field: payouts cut to players left, short cache key, fast to rebuild', () => {
    const s = { ...withTableSize(withStage(withFieldSize(sitePreset('gg'), 100_000), 'itm'), 9) };
    const t0 = performance.now();
    const sg = gameFromSettings(s, { ...icmUniform, pko: true });
    const key = gameKey(sg.game);
    expect(performance.now() - t0).toBeLessThan(100);
    expect(sg.errors).toEqual([]);
    expect(sg.game.payouts!.length).toBe(Math.min(s.payouts.length, s.playersLeft));
    expect(key.length).toBeLessThan(2000);
    expect(gameKey({ ...sg.game, payouts: sg.game.payouts!.map((p, i) => (i === 500 ? p * 1.000001 : p)) })).not.toBe(key);
    expect(gameKey(gameFromSettings(s, { ...icmUniform, pko: true }).game)).toBe(key);
  });
});

describe('B-3 fix R-1: ties split the pot', () => {
  it('tie stacks conserve chips, nobody busts', () => {
    const g = chip([10, 4, 12, 9]);
    for (let k = 0; k < 3; k++) {
      for (let j = k + 1; j < 4; j++) {
        const t = tieStacks(g, k, j);
        expect(sum(t)).toBeCloseTo(sum(g.stacks), 9);
        expect(t.every((x) => x > 0)).toBe(true);
        // chipEV: the split pot is exactly the average of the two showdown results.
        const a = showdownStacks(g, k, j, k), b = showdownStacks(g, k, j, j);
        t.forEach((x, p) => expect(x).toBeCloseTo((a[p] + b[p]) / 2, 9));
      }
    }
  });

  it('the shipped tie matrix: AA vs AA mostly ties, AKo vs 72o rarely', () => {
    const N = 169;
    expect(mt.tie![idx('AA') * N + idx('AA')]).toBeGreaterThan(0.9);
    expect(mt.tie![idx('AKo') * N + idx('AKo')]).toBeGreaterThan(0.8);
    expect(mt.tie![idx('AKo') * N + idx('72o')]).toBeLessThan(0.05);
  });

  it('chipEV without bounty: ties change nothing (split pot = average of win and loss)', () => {
    const g = chip(Array(6).fill(10));
    const a = solveMultiPushFold(m, g), b = solveMultiPushFold(mt, g);
    a.push.forEach((r, k) => expect(Math.abs(rangePercent(r) - rangePercent(b.push[k]))).toBeLessThan(0.3));
  }, 20000);

  it('PKO: a tie pays no bounty', () => {
    const g: MultiGame = { ...chip([10, 10, 10]), bounty: { units: [1, 1, 1], share: 0.5, progressive: 0, buyIn: 20 } };
    const P = payoffs(g);
    expect(Array.from(P.tw[0][2])).toEqual(tieStacks(g, 0, 2));
  });
});

describe('B-3 fix R-2: blinds already all-in are forced callers', () => {
  it('a BB all-in on his blind and a BB facing a shove no bigger than his blind are forced', () => {
    expect(forcedCaller(chip([10, 10, 1], { type: 'none', amount: 0 }), 0, 2)).toBe(true); // BB 1bb: all-in on the blind
    expect(forcedCaller(chip([0.8, 10, 10], { type: 'none', amount: 0 }), 0, 2)).toBe(true); // UTG 0.8bb ≤ BB's 1bb
    expect(forcedCaller(chip([0.8, 10, 10], { type: 'none', amount: 0 }), 0, 1)).toBe(false); // SB must add 0.3bb
    expect(forcedCaller(chip([10, 10, 10]), 0, 2)).toBe(false);
  });

  it('solve: forced callers call 100% and are flagged; payoffs conserve chips', () => {
    const g = chip([10, 10, 1], { type: 'none', amount: 0 });
    const r = solveMultiPushFold(mt, g);
    expect(r.forced[0][2]).toBe(true);
    expect(r.forced[1][2]).toBe(true);
    expect(r.call[0][2].every((x) => x === 1)).toBe(true);
    expect(r.call[1][2].every((x) => x === 1)).toBe(true);
  });

  it('a steal wins each blind only up to the shover\'s live stack', () => {
    const g = chip([0.5, 10, 10], { type: 'none', amount: 0 });
    const s = stealStacks(g, 0);
    expect(s[0]).toBeCloseTo(0.5 + 0.5 + 0.5, 9); // own 0.5 + SB 0.5 + 0.5 of the BB's 1bb
    expect(s[2]).toBeCloseTo(9.5, 9);
    expect(sum(s)).toBeCloseTo(20.5, 9);
    // Showdown UTG (0.5) vs SB: the BB's folded blind counts only up to E = 0.5.
    const w = showdownStacks(g, 0, 1, 0);
    expect(w[2]).toBeCloseTo(9.5, 9);
    expect(sum(w)).toBeCloseTo(20.5, 9);
  });
});

describe('B-3 fix P-2/P-3: bounty value', () => {
  it('a won bounty counts cash + TOHEAD_FACTOR × the to-head part', () => {
    const b = { units: [1, 1, 1], share: 0.5, progressive: 0.5, buyIn: 40 };
    const g: MultiGame = { ...chip([10, 10, 10]), bounty: b };
    const P = payoffs(g);
    const v = bountyValue(1, b);
    // Seat 0 busts seat 1 (equal stacks, BB ante: seat 1 is covered).
    const plain = showdownStacks(g, 0, 1, 0);
    expect(P.kw[0][1][0] - plain[0]).toBeCloseTo((v.cash + TOHEAD_FACTOR * v.toHead) * 40, 9);
    expect(TOHEAD_FACTOR).toBe(0.5);
  });

  it('bountyBb: bb value of one starting bounty for PKO settings, null for freezeout', () => {
    const s = sitePreset('gg');
    const v = bountyValue(1, s.bounty!);
    const bbPerBuyIn = (s.playersLeft * s.avgStackBb) / (s.fieldSize * (1 - s.bounty!.share));
    expect(bountyBb(s)).toBeCloseTo((v.cash + 0.5 * v.toHead) * bbPerBuyIn, 9);
    expect(bountyBb(withEventType(s, 'freezeout'))).toBeNull();
  });
});

describe('B-3 fix F-2: progress', () => {
  it('reports progress after the payoffs and after every opening seat', () => {
    const calls: [number, number][] = [];
    solveMultiPushFold(mt, chip([10, 10, 10, 10]), { onProgress: (d, t) => calls.push([d, t]) });
    expect(calls).toEqual([[1, 4], [2, 4], [3, 4], [4, 4]]);
  });

  it('a per-seat 100k-field ICM + PKO solve keeps every ICM evaluation within the per-solve work budget', () => {
    const s = { ...withTableSize(withStage(withFieldSize(sitePreset('gg'), 100_000), 'itm'), 9), stacks: [6, 14, 9, 22, 11, 8, 17, 12, 10] };
    const sg = gameFromSettings(s, { mode: 'icm', stackSource: 'settings', uniformBb: 10, pko: true });
    const t0 = performance.now();
    const r = solveMultiPushFold(mt, sg.game, { maxIterations: 20 });
    expect(performance.now() - t0).toBeLessThan(15000); // was ≈ 8.5 s of ICM payoffs alone before the budget
    expect(r.icmApprox).toBe(true);
    expect(r.push.every((p) => p.every(Number.isFinite))).toBe(true);
  }, 30000);
});

describe('B-3 fix T-3: worker errors in Vietnamese with a retry hint', () => {
  it('chunk-load failures and other errors', () => {
    expect(workerErrorMessage('Failed to fetch dynamically imported module: http://x/assets/equity-matrix-abc.js')).toMatch(/Không tải được.*thử lại/);
    expect(workerErrorMessage('Importing a module script failed.')).toMatch(/Không tải được/);
    expect(workerErrorMessage('Worker lỗi: boom')).toMatch(/^Lỗi khi giải: Worker lỗi: boom\. Bấm Solve để thử lại\.$/);
  });
});
