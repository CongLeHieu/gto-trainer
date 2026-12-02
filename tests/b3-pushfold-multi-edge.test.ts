// QA round B-3 (tester): edge cases of the multiway push/fold solver not covered by pushfoldMulti.test.ts.
import { describe, it, expect } from 'vitest';
import {
  gameFromSettings, MultiGame, multiGameErrors, payoffs, positionLabels, posts, seatOrder, solveMultiPushFold,
} from '../src/lib/pushfoldMulti';
import { HAND_CLASSES, rangePercent } from '../src/lib/hands';
import { sitePreset, withEventType, withStage, withTableSize } from '../src/lib/tournament';
import { idx, shippedMatrix, sum } from './helpers';

const m = shippedMatrix();
const NO_ANTE = { type: 'none' as const, amount: 0 };
const BB_ANTE = { type: 'bb' as const, amount: 1 };
const chip = (stacks: number[], ante = BB_ANTE): MultiGame => ({ stacks, ante, mode: 'chipEV' });
const pct = (r: number[]) => rangePercent(r);

describe('B-3 edge: setup', () => {
  it('position labels are unique, end with SB/BB, and have n entries for every n = 2..9', () => {
    for (let n = 2; n <= 9; n++) {
      const l = positionLabels(n);
      expect(l).toHaveLength(n);
      expect(new Set(l).size).toBe(n);
      expect(l.slice(-2)).toEqual(['SB', 'BB']);
    }
    expect(positionLabels(7)).toEqual(['UTG', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB']);
  });

  it('seat order is a permutation for every table size and button; BTN (or HU SB) = button seat', () => {
    for (let n = 2; n <= 9; n++) {
      for (let b = 0; b < n; b++) {
        const o = seatOrder(n, b);
        expect([...o].sort((x, y) => x - y)).toEqual(Array.from({ length: n }, (_, i) => i));
        expect(o[n === 2 ? 0 : n - 3]).toBe(b);
      }
    }
  });

  it('a BB shorter than the big blind posts all-in, no ante, live = stack', () => {
    const p = posts(chip([10, 10, 0.6]));
    expect(p.blind[2]).toBe(0.6);
    expect(p.ante[2]).toBe(0);
    expect(p.live[2]).toBe(0.6);
  });

  it('validation rejects bad inputs', () => {
    expect(multiGameErrors(chip(Array(10).fill(10)))).not.toEqual([]);
    expect(multiGameErrors(chip([10, NaN]))).not.toEqual([]);
    expect(multiGameErrors(chip([10, 100.5]))).not.toEqual([]);
    expect(multiGameErrors(chip([10, 100]))).toEqual([]);
    expect(multiGameErrors(chip([10, 10], { type: 'bb', amount: 2.5 }))).not.toEqual([]);
    expect(multiGameErrors(chip([10, 10], { type: 'classic', amount: -0.1 }))).not.toEqual([]);
    expect(multiGameErrors({ ...chip([10, 10]), mode: 'cash' as never })).not.toEqual([]);
    expect(multiGameErrors({ ...chip([10, 10, 10]), bounty: { units: [1, 1], share: 0.5, progressive: 0.5, buyIn: 20 } })).not.toEqual([]);
  });

  it('ICM with players left < seats reports only the players-left error (not a misleading "needs payout table")', () => {
    const s = { ...withTableSize(sitePreset('stars'), 9), playersLeft: 5 };
    const sg = gameFromSettings(s, { mode: 'icm', stackSource: 'uniform', uniformBb: 10, pko: false });
    expect(sg.errors).toHaveLength(1);
    expect(sg.errors[0]).toMatch(/Số người còn lại/);
  });
});

describe('B-3 edge: payoffs', () => {
  it('chipEV outcomes conserve chips for random per-seat stacks with classic ante', () => {
    const g = chip([3, 17, 0.8, 25, 9, 1.2, 40], { type: 'classic', amount: 0.25 });
    const P = payoffs(g);
    const total = sum(g.stacks);
    for (const u of P.steal) expect(sum([...u])).toBeCloseTo(total, 9);
    for (let k = 0; k < 6; k++) for (let j = k + 1; j < 7; j++) {
      expect(sum([...P.kw[k][j]])).toBeCloseTo(total, 9);
      expect(sum([...P.jw[k][j]])).toBeCloseTo(total, 9);
    }
  });

  it('ICM with equal stacks: every steal outcome gives the stealer the most $', () => {
    const g: MultiGame = { stacks: [10, 10, 10, 10], ante: BB_ANTE, mode: 'icm', payouts: [0.5, 0.3, 0.2] };
    const P = payoffs(g);
    for (let k = 0; k < 4; k++) {
      const u = [...P.steal[k]];
      if (k < 3) expect(Math.max(...u)).toBe(u[k]);
      expect(sum(u)).toBeCloseTo(1, 12);
    }
  });
});

describe('B-3 edge: solver', () => {
  it('UTG shove % and BB-vs-SB call % never widen as the uniform stack grows (9-max, BB ante, 3..20bb)', () => {
    let prevPush = Infinity, prevCall = Infinity;
    for (const s of [3, 5, 8, 12, 16, 20]) {
      const r = solveMultiPushFold(m, chip(Array(9).fill(s)));
      const p = pct(r.push[0]), c = pct(r.call[7][8]);
      expect(p).toBeLessThanOrEqual(prevPush + 0.5);
      expect(c).toBeLessThanOrEqual(prevCall + 0.5);
      prevPush = p; prevCall = c;
    }
  });

  it('AA is shoved by every opener and called by every caller (6-max, 15bb)', () => {
    const r = solveMultiPushFold(m, chip(Array(6).fill(15)));
    const aa = idx('AA');
    for (let k = 0; k < 5; k++) {
      expect(r.push[k][aa]).toBe(1);
      for (let j = k + 1; j < 6; j++) expect(r.call[k][j][aa]).toBe(1);
      for (let j = 0; j <= k; j++) expect(r.call[k][j]).toEqual([]);
    }
  });

  it('bounties worth 0 (units = 0) give the same result as no bounty', () => {
    const base = chip([8, 12, 10, 25]);
    const zero: MultiGame = { ...base, bounty: { units: [0, 0, 0, 0], share: 0.5, progressive: 0.5, buyIn: 20 } };
    expect(solveMultiPushFold(m, zero).push).toEqual(solveMultiPushFold(m, base).push);
  });

  it('overall exploitability = Σ reach × per-seat exploitability; reach consistent with shove frequencies', () => {
    const r = solveMultiPushFold(m, chip([12, 7, 15, 9, 20, 6], { type: 'classic', amount: 0.125 }));
    expect(r.exploitability).toBeCloseTo(sum(r.exploitabilityBySeat.map((e, k) => e * r.reach[k])), 12);
    const combos = HAND_CLASSES.map((h) => h.combos.length);
    for (let k = 1; k < r.n; k++) {
      const p = sum(r.push[k - 1].map((x, h) => x * combos[h])) / 1326;
      expect(r.reach[k]).toBeCloseTo(r.reach[k - 1] * (1 - p), 12);
    }
  });

  it('iteration cap 1: not converged, but all frequencies are valid probabilities', () => {
    const r = solveMultiPushFold(m, chip(Array(5).fill(10)), { maxIterations: 1 });
    expect(r.converged).toBe(false);
    expect(r.iterations.every((i) => i === 1)).toBe(true);
    for (const row of r.push) for (const x of row) expect(x >= 0 && x <= 1).toBe(true);
  });

  it('a huge target stops each opening seat at the first check (10 iterations)', () => {
    const r = solveMultiPushFold(m, chip(Array(4).fill(10)), { target: 1e9 });
    expect(r.converged).toBe(true);
    expect(r.iterations).toEqual([10, 10, 10]);
  });

  it('a 100bb stack (solver max) plus tiny stacks solves without NaN', () => {
    const r = solveMultiPushFold(m, chip([100, 0.5, 2, 0.3], { type: 'classic', amount: 0.125 }));
    for (const row of r.push) for (const x of row) expect(Number.isFinite(x)).toBe(true);
    expect(Number.isFinite(r.exploitability)).toBe(true);
  });

  it('ICM bubble from settings with PKO bounty solves with finite values', () => {
    const s = withTableSize(withStage(withEventType(sitePreset('gg'), 'pko'), 'bubble'), 9);
    const sg = gameFromSettings(s, { mode: 'icm', stackSource: 'uniform', uniformBb: 10, pko: true });
    expect(sg.errors).toEqual([]);
    expect(sg.game.bounty).toBeDefined();
    const r = solveMultiPushFold(m, sg.game);
    expect(Number.isFinite(r.exploitability)).toBe(true);
    expect(r.push[0][idx('AA')]).toBe(1);
  });
});
