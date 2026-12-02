import { describe, it, expect } from 'vitest';
import { solvePushFold } from '../src/lib/pushfold';
import {
  gameFromSettings, icmStates, MultiGame, multiGameErrors, payoffs, positionLabels, posts, seatOrder, showdownStacks,
  solveMultiPushFold, solverField, SOLVER_STATE_BUDGET, stealStacks,
} from '../src/lib/pushfoldMulti';
import { rangePercent } from '../src/lib/hands';
import { realisticField } from '../src/lib/icm';
import { sitePreset, withEventType, withStage, withTableSize } from '../src/lib/tournament';
import { rng } from '../src/lib/cards';
import { idx, shippedMatrix, sum } from './helpers';

const m = shippedMatrix();
const NO_ANTE = { type: 'none' as const, amount: 0 };
const BB_ANTE = { type: 'bb' as const, amount: 1 };
const pct = (r: number[]) => rangePercent(r);
const chip = (stacks: number[], ante = BB_ANTE): MultiGame => ({ stacks, ante, mode: 'chipEV' });

describe('multiway push/fold: game setup', () => {
  it('position labels for every table size', () => {
    expect(positionLabels(2)).toEqual(['SB', 'BB']);
    expect(positionLabels(6)).toEqual(['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB']);
    expect(positionLabels(8)).toEqual(['UTG', 'UTG+1', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB']);
    expect(positionLabels(9)).toEqual(['UTG', 'UTG+1', 'UTG+2', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB']);
    expect(positionLabels(3)).toEqual(['BTN', 'SB', 'BB']);
  });

  it('seat order follows the button (SB = button + 1, BB = button + 2; heads-up: button = SB)', () => {
    expect(seatOrder(9, 0)).toEqual([3, 4, 5, 6, 7, 8, 0, 1, 2]);
    expect(seatOrder(6, 4)).toEqual([1, 2, 3, 4, 5, 0]);
    expect(seatOrder(2, 1)).toEqual([1, 0]);
  });

  it('blinds and antes: BB ante posted by the BB only, classic ante by everyone, capped by the stack', () => {
    expect(posts(chip([10, 10, 10]))).toEqual({ blind: [0, 0.5, 1], ante: [0, 0, 1], live: [10, 10, 9] });
    const c = posts(chip([10, 0.4, 1], { type: 'classic', amount: 0.125 }));
    expect(c.blind).toEqual([0, 0.4, 1]);
    expect(c.ante).toEqual([0.125, 0, 0]);
    expect(c.live).toEqual([9.875, 0.4, 1]);
  });

  it('side pots: effective stack per confrontation, excess returned, chips conserved', () => {
    const g = chip([20, 5, 12, 8], { type: 'classic', amount: 0.25 });
    // Seat 0 (20bb) shoves, seat 1 (5bb) calls: effective = 4.75 live; dead = 4 antes + SB 0.5 + BB 1 (folded blinds).
    expect(showdownStacks(g, 0, 1, 0)).toEqual([20 - 0.25 + 4.75 + 2.5, 0, 12 - 0.25 - 0.5, 8 - 0.25 - 1]);
    expect(showdownStacks(g, 0, 1, 1)).toEqual([20 - 0.25 - 4.75, 5 - 0.25 + 4.75 + 2.5, 11.25, 6.75]);
    const rand = rng(3);
    for (let trial = 0; trial < 200; trial++) {
      const n = 2 + ((rand() * 8) | 0);
      const stacks = Array.from({ length: n }, () => 0.5 + rand() * 30);
      const ante = [NO_ANTE, BB_ANTE, { type: 'classic' as const, amount: 0.125 }][(rand() * 3) | 0];
      const gg = chip(stacks, ante);
      const total = sum(stacks);
      for (let k = 0; k < n; k++) {
        expect(sum(stealStacks(gg, k))).toBeCloseTo(total, 9);
        for (let j = k + 1; j < n; j++) {
          for (const w of [k, j]) {
            const f = showdownStacks(gg, k, j, w);
            expect(sum(f)).toBeCloseTo(total, 9);
            expect(Math.min(...f)).toBeGreaterThanOrEqual(-1e-12);
            // The loser busts exactly when he was not the bigger live stack.
            const { live } = posts(gg);
            const l = w === k ? j : k;
            expect(f[l] < 1e-9).toBe(live[l] <= live[w]);
          }
        }
      }
    }
  });

  it('ICM payoffs: a busted player takes the lowest place; $ is conserved', () => {
    const g: MultiGame = { stacks: [10, 5, 10], ante: NO_ANTE, mode: 'icm', payouts: [0.5, 0.3, 0.2] };
    const P = payoffs(g);
    const bust = P.kw[0][1]; // seat 0 (10bb) beats seat 1 (5bb): seat 1 busts in 3rd
    expect(bust[1]).toBeCloseTo(0.2, 12);
    expect(sum([...bust])).toBeCloseTo(1, 12);
    for (const u of P.steal) expect(sum([...u])).toBeCloseTo(1, 12);
  });

  it('validation errors are Vietnamese', () => {
    expect(multiGameErrors(chip([10]))[0]).toMatch(/Cần từ 2 đến 9/);
    expect(multiGameErrors(chip([10, 0]))[0]).toMatch(/stack/);
    expect(multiGameErrors({ stacks: [10, 10], ante: NO_ANTE, mode: 'icm' })[0]).toMatch(/bảng trả thưởng/);
    expect(() => solveMultiPushFold(m, chip([10]))).toThrow(/Cần từ 2/);
  });
});

describe('multiway push/fold: solver', () => {
  it('N = 2 reduces to the heads-up solver (range % within 1 point)', () => {
    for (const stack of [5, 10, 15]) {
      const hu = solvePushFold(m, stack);
      const r = solveMultiPushFold(m, chip([stack, stack], NO_ANTE), { target: 0.0005 });
      expect(r.converged).toBe(true);
      expect(Math.abs(pct(r.push[0]) - pct(hu.push))).toBeLessThan(1);
      expect(Math.abs(pct(r.call[0][1]) - pct(hu.call))).toBeLessThan(1);
    }
  });

  const sym = solveMultiPushFold(m, chip(Array(9).fill(10)));

  it('9-handed equal stacks: later positions shove wider, BB calls wider vs SB than vs UTG', () => {
    const p = sym.push.map(pct);
    for (let k = 1; k < 8; k++) expect(p[k]).toBeGreaterThan(p[k - 1]);
    expect(pct(sym.call[7][8])).toBeGreaterThan(pct(sym.call[0][8]));
    expect(sym.push[0][idx('AA')]).toBe(1);
    expect(sym.push[0][idx('72o')]).toBe(0);
    expect(sym.labels[0]).toBe('UTG');
  });

  it('reports exploitability below the target and reach probabilities', () => {
    expect(sym.converged).toBe(true);
    for (const e of sym.exploitabilityBySeat) expect(e).toBeLessThanOrEqual(sym.target);
    expect(sym.exploitability).toBeGreaterThanOrEqual(0);
    expect(sym.reach[0]).toBe(1);
    for (let k = 1; k < 9; k++) expect(sym.reach[k]).toBeLessThan(sym.reach[k - 1]);
  });

  it('antes widen the ranges', () => {
    const none = solveMultiPushFold(m, chip(Array(9).fill(10), NO_ANTE));
    for (let k = 0; k < 8; k++) expect(pct(sym.push[k])).toBeGreaterThan(pct(none.push[k]));
    expect(pct(sym.call[7][8])).toBeGreaterThan(pct(none.call[7][8]));
  });

  it('ICM calling ranges are tighter than chipEV on the bubble (late shoves may widen as callers tighten)', () => {
    const s = withTableSize(withStage(sitePreset('stars'), 'bubble'), 9);
    const choice = { stackSource: 'uniform' as const, uniformBb: 10, pko: false };
    const c = solveMultiPushFold(m, gameFromSettings(s, { ...choice, mode: 'chipEV' }).game);
    const sg = gameFromSettings(s, { ...choice, mode: 'icm' });
    expect(sg.errors).toEqual([]);
    expect(sg.others).toBe(s.playersLeft - 9);
    const i = solveMultiPushFold(m, sg.game);
    for (let k = 0; k < 8; k++) for (let j = k + 1; j < 9; j++) expect(pct(i.call[k][j])).toBeLessThan(pct(c.call[k][j]));
    expect(pct(i.call[7][8])).toBeLessThan(pct(c.call[7][8]) / 2);
    expect(i.chipValue).toBeGreaterThan(0);
  });

  it('PKO bounties widen calling for a covering stack', () => {
    // BB (25bb) covers the SB (8bb); bounty cash 0.25 buy-in at 20bb per buy-in = 5bb.
    const base = chip([8, 8, 8, 8, 8, 8, 8, 25]);
    const pko: MultiGame = { ...base, bounty: { units: Array(8).fill(1), share: 0.5, progressive: 0.5, buyIn: 20 } };
    const a = solveMultiPushFold(m, base), b = solveMultiPushFold(m, pko);
    expect(pct(b.call[6][7])).toBeGreaterThan(pct(a.call[6][7]) + 5);
    // The BB covers every opener: wider vs UTG too.
    expect(pct(b.call[0][7])).toBeGreaterThan(pct(a.call[0][7]));
  });

  it('is deterministic', () => {
    const g = chip([12, 7, 15, 9, 20, 6], { type: 'classic', amount: 0.125 });
    expect(solveMultiPushFold(m, g)).toEqual(solveMultiPushFold(m, g));
  });
});

describe('multiway push/fold: settings', () => {
  it('maps seats from the button and uses the settings stacks and bounties', () => {
    const s = { ...withEventType(sitePreset('gg'), 'pko'), stacks: [5, 6, 7, 8, 9, 10], bounties: [1, 2, 1, 1, 1, 3], buttonSeat: 2, playersLeft: 100 };
    const sg = gameFromSettings(s, { mode: 'chipEV', stackSource: 'settings', uniformBb: 10, pko: true });
    expect(sg.seats).toEqual([5, 6, 1, 2, 3, 4]); // UTG = seat 5, SB = seat 3, BB = seat 4
    expect(sg.game.stacks).toEqual([9, 10, 5, 6, 7, 8]);
    expect(sg.game.bounty!.units).toEqual([1, 3, 1, 2, 1, 1]);
    // chipEV: one buy-in = chips in play / prize pool (bb).
    expect(sg.game.bounty!.buyIn).toBeCloseTo((100 * s.avgStackBb) / (s.fieldSize * 0.5), 9);
    const uni = gameFromSettings(s, { mode: 'chipEV', stackSource: 'uniform', uniformBb: 12, pko: false });
    expect(uni.game.stacks).toEqual(Array(8).fill(12));
    expect(uni.game.bounty).toBeUndefined();
  });

  it('ICM needs players left ≥ seats', () => {
    const s = { ...sitePreset('stars'), playersLeft: 5 };
    expect(gameFromSettings(s, { mode: 'icm', stackSource: 'uniform', uniformBb: 10, pko: false }).errors[0]).toMatch(/Số người còn lại/);
  });

  it('solver field: never collapses a multi-group field to one average group (QA B-3 P-1)', () => {
    const groups = realisticField(1492, 30);
    const f = solverField(groups, 9, 1500);
    // No variant with ≥ 2 groups fits the exact DP: the realistic groups are kept (icm.ts merges seats per evaluation).
    expect(f.length).toBe(3);
    expect(icmStates(9, f.slice(0, 1), 1500)).toBeLessThanOrEqual(SOLVER_STATE_BUDGET);
    expect(sum(f.map((g) => g.count))).toBe(1492);
    expect(sum(f.map((g) => g.count * g.stack))).toBeCloseTo(sum(groups.map((g) => g.count * g.stack)), 6);
    expect(solverField(realisticField(20, 30), 9, 18)).toHaveLength(3); // small field: all three groups kept
  });
});
