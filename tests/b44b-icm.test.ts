// B-44b: preflop sub-games with ICM payoffs (docs/PREFLOP.md §9.5) — payoff generalization, the fold-value chain, the
// worker service request and the chipEV ↔ ICM comparison.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HAND_CLASSES } from '../src/lib/hands';
import {
  CHIP_EV_PAYOFF, PreflopGame, PreflopNodeSolution, PreflopOpenerResult, PREFLOP_SEAT_NODES, preflopSeatValues, preflopWalkValue, resultProfile,
  solvePreflopOpener,
} from '../src/lib/preflop';
import { preflopFoldValue, preflopIcmGame, preflopIcmGameErrors, preflopIcmPayoff } from '../src/lib/preflopIcm';
import { PREFLOP_GRID_ID } from '../src/lib/preflopGridId';
import { preflopService } from '../src/lib/preflopService';
import { icmComparison, icmComparisonText, PF_ICM_MOVED, preflopReport } from '../src/lib/preflopStudy';
import { defaultPlayersLeft, defaultSettings, TournamentSettings } from '../src/lib/tournament';
import { m } from './helpers';

const BB_ANTE = { type: 'bb' as const, amount: 1 };
const g6: PreflopGame = { n: 6, stackBb: 20, ante: BB_ANTE, openBb: 2 };

const settingsAt = (patch: Partial<TournamentSettings>): TournamentSettings => {
  const s = { ...defaultSettings(), ...patch };
  return { ...s, playersLeft: defaultPlayersLeft(s) };
};
const icmOf = (s: TournamentSettings, stackBb: number) => {
  const r = preflopIcmGame(s, stackBb);
  if (!('game' in r)) throw new Error(r.reason);
  return r.game;
};
/** % of the 1326 hands taking action `a` at a node. */
const pctOf = (node: { freq: Float64Array[] | number[][] }, a: number) =>
  (100 * HAND_CLASSES.reduce((x, h, i) => x + node.freq[a][i] * h.combos.length, 0)) / 1326;
const maxDiff = (a: PreflopOpenerResult, b: PreflopOpenerResult) => {
  let d = 0;
  a.open.freq.forEach((row, i) => row.forEach((f, h) => (d = Math.max(d, Math.abs(f - b.open.freq[i][h])))));
  for (const key of ['vsRaise', 'vsJam', 'vs3bet'] as const) {
    a[key].forEach((s, j) => s?.freq.forEach((row, i) => row.forEach((f, h) => (d = Math.max(d, Math.abs(f - b[key][j]!.freq[i][h]))))));
  }
  return d;
};

describe('chipEV payoffs through the generalized path', () => {
  const later = new Map<number, PreflopOpenerResult>();
  const chip = (k: number) => {
    if (!later.has(k)) later.set(k, solvePreflopOpener(m, g6, k));
    return later.get(k)!;
  };

  it('the fold-value chain is the folded stacks and conserves chips (Σ seat values = Σ stacks)', () => {
    const v = preflopFoldValue(m, g6, 2, (k) => resultProfile(chip(k)));
    // Opener 2 folding keeps his stack minus his ante share (bb ante: none) — the solver default.
    expect(v[2]).toBeCloseTo(20, 9);
    const sum = Array.from(v).reduce((a, b) => a + b, 0);
    expect(sum).toBeCloseTo(6 * 20, 6);
    const walk = preflopWalkValue(g6);
    expect(Array.from(walk).reduce((a, b) => a + b, 0)).toBeCloseTo(120, 9);
    const sv = preflopSeatValues(m, g6, 4, resultProfile(chip(4)), { foldValue: walk });
    expect(Array.from(sv).reduce((a, b) => a + b, 0)).toBeCloseTo(120, 6);
  });

  it('solving with an explicit chipEV payoff and fold value gives the default answer', () => {
    const v = preflopFoldValue(m, g6, 3, (k) => resultProfile(chip(k)));
    const r = solvePreflopOpener(m, g6, 3, { payoff: CHIP_EV_PAYOFF, foldValue: v });
    expect(maxDiff(r, chip(3))).toBeLessThan(1e-9);
  });
});

describe('ICM payoffs', () => {
  const s = settingsAt({ tableSize: 6, stage: 'bubble' });
  const icm = icmOf(s, 20);
  const later = (k: number) => resultProfile(solvePreflopOpener(m, g6, k));

  // QA B-44b R-5: winner-take-all ICM is exactly chipEV, so at a fixed iteration count the non-linear path (lotteries,
  // continuations, fold chain, and the ICM-only SRP stack-off of P-1, which keeps the mean chips) reproduces the chipEV
  // solve to rounding — strategies and EVs of every node. 15bb exercises the SRP stack-off (SPR < 3), 60bb the 4-bet to
  // size and the stack-off mixtures of 3-bet / 4-bet pots.
  const allDiff = (a: PreflopOpenerResult, b: PreflopOpenerResult) => {
    let d = 0;
    const cmp = (x: PreflopNodeSolution | null, y: PreflopNodeSolution | null) => {
      expect(x === null).toBe(y === null);
      if (!x || !y) return;
      x.freq.forEach((row, i) => row.forEach((f, h) => (d = Math.max(d, Math.abs(f - y.freq[i][h])))));
      x.ev.forEach((row, i) => row.forEach((e, h) => (d = Math.max(d, Math.abs(e - y.ev[i][h])))));
    };
    cmp(a.open, b.open);
    for (const key of PREFLOP_SEAT_NODES) a[key].forEach((x, j) => cmp(x, b[key][j]));
    return d;
  };
  it.each([
    ['6-max 20bb BTN', 20, 3], ['6-max 15bb BTN', 15, 3], ['6-max 60bb UTG+1', 60, 1],
  ])('winner-take-all ICM (one prize, no field) is chipEV: %s, strategies and EVs < 5e-4', (_, stackBb, k) => {
    const g = { ...g6, stackBb };
    const wta = { ...icmOf(s, stackBb), payouts: [1], field: [] };
    const pay = preflopIcmPayoff(wta);
    expect(pay.linear).toBe(false);
    const fixed = { target: 0, maxIterations: 200 };
    const v = preflopFoldValue(m, g, k, (j) => resultProfile(solvePreflopOpener(m, g, j)), pay);
    const r = solvePreflopOpener(m, g, k, { ...fixed, payoff: pay, foldValue: v });
    expect(allDiff(r, solvePreflopOpener(m, g, k, fixed))).toBeLessThan(5e-4); // rounding, grown by 200 iterations
  }, 60_000);

  it('on the bubble the BB calls an open jam tighter; the opener steals more, with small raises instead of jams', () => {
    const pay = preflopIcmPayoff(icm);
    const k = 3; // BTN of 6-max
    const v = preflopFoldValue(m, g6, k, later, pay);
    const r = solvePreflopOpener(m, g6, k, { payoff: pay, foldValue: v });
    const c = solvePreflopOpener(m, g6, k);
    expect(r.converged).toBe(true);
    const bb = 5;
    expect(pctOf(r.vsJam[bb]!, 1)).toBeLessThan(pctOf(c.vsJam[bb]!, 1) - 2);
    // Equal stacks on the bubble: both risk the same bust, but only the opener has fold equity. He opens wider and keeps the pot
    // small: a raise can still be given up, a jam cannot (until B-49 the model had him jam instead).
    expect(pctOf(r.open, 0)).toBeLessThan(pctOf(c.open, 0) - 3);
    expect(pctOf(r.open, 1)).toBeGreaterThan(pctOf(c.open, 1) + 5);
    expect(pctOf(r.open, 2)).toBeLessThan(pctOf(c.open, 2));
    // Fold values in bb-equivalents stay near the stack (a bb is worth chipValue of the pool).
    for (const x of v) expect(Math.abs(x - 20)).toBeLessThan(2);
  });

  it('the ICM game must hold the preflop game\'s seats, stacks and antes', () => {
    expect(preflopIcmGameErrors(g6, icm)).toEqual([]);
    expect(preflopIcmGameErrors({ ...g6, stackBb: 25 }, icm).length).toBe(1);
    expect(preflopIcmGameErrors({ ...g6, n: 7 }, icm).length).toBe(1);
    expect(preflopIcmGameErrors({ ...g6, ante: { type: 'none', amount: 0 } }, icm).length).toBe(1);
  });

  it('settings where ICM does not apply give a reason (satellite with everyone seated)', () => {
    const sat = settingsAt({ eventType: 'satellite', seats: 10, fieldSize: 100, tableSize: 6 });
    const r = preflopIcmGame({ ...sat, payouts: Array(10).fill(0.1), playersLeft: 10 }, 20);
    expect('reason' in r).toBe(true);
  });
});

describe('service: getIcm', () => {
  const DIR = new URL(`../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
  const svc = preflopService({ m, fetchFile: async (name) => JSON.parse(readFileSync(new URL(`${name}.json`, DIR), 'utf8')), saveData: () => true, warn: () => undefined });
  const s = settingsAt({ tableSize: 6, stage: 'bubble' });
  const g: PreflopGame = { n: 6, stackBb: 20, ante: s.ante, openBb: s.open.openBb };

  it('answers the ICM sub-game with the chipEV answer beside it, then from its cache', async () => {
    const icm = icmOf(s, 20);
    const a = await svc.getIcm(g, 3, icm);
    expect(a.icm).toBeDefined();
    expect(a.icm!.chipEv!.source).toBe('grid');
    expect(a.icm!.chipValue).toBeGreaterThan(0);
    expect(a.converged).toBe(true);
    expect(a.cached).toBe(false);
    const b = await svc.getIcm(g, 3, icm);
    expect(b.cached).toBe(true);
    // Another payout table is another answer.
    const c = await svc.getIcm(g, 3, { ...icm, payouts: icm.payouts!.map((p, i) => (i === 0 ? p * 0.9 : p)) });
    expect(c.cached).toBe(false);
  }, 60_000);

  it('rejects an ICM game that does not fit the spot', async () => {
    await expect(svc.getIcm({ ...g, stackBb: 25 }, 3, icmOf(s, 20))).rejects.toThrow(/stack/);
  });
});

describe('icmComparison', () => {
  it('per action % in both models and the classes whose mix moved ≥ PF_ICM_MOVED', () => {
    const c = solvePreflopOpener(m, g6, 3);
    const s = settingsAt({ tableSize: 6, stage: 'bubble' });
    const pay = preflopIcmPayoff(icmOf(s, 20));
    const r = solvePreflopOpener(m, g6, 3, { payoff: pay, foldValue: preflopFoldValue(m, g6, 3, (k) => resultProfile(solvePreflopOpener(m, g6, k)), pay) });
    const node = { kind: 'vsJam' as const, hero: 5, opener: 3 };
    const ri = preflopReport(r, node), rc = preflopReport(c, node);
    const cmp = icmComparison(ri, rc);
    expect(cmp.rows.map((x) => x.action)).toEqual(ri.actions);
    expect(cmp.rows[1].icm).toBeLessThan(cmp.rows[1].chip);
    expect(cmp.movedCount).toBe(cmp.moved.filter(Boolean).length);
    expect(cmp.movedCount).toBeGreaterThan(0);
    HAND_CLASSES.forEach((_, h) => {
      const tv = ri.actions.reduce((x, _, i) => x + Math.abs(ri.freq[i][h] - rc.freq[i][h]), 0) / 2;
      if (cmp.moved[h]) expect(tv).toBeGreaterThanOrEqual(PF_ICM_MOVED);
    });
    const text = icmComparisonText(cmp, 'vsJam');
    // QA B-44b U-6: "chipEV → ICM: Call x% → y% (±d điểm %) · … · Fold …", plays first, fold last.
    expect(text).toMatch(/^chipEV → ICM: Call [\d.]+% → [\d.]+% \([−+-][\d.]+ điểm %\)/);
    expect(text.indexOf('Call')).toBeLessThan(text.indexOf('Fold'));
    expect(cmp.chipReach).toBe('ok');
    expect(cmp.ownRanges).toBe(false);
    expect(text).not.toMatch(/từng mô hình/);
    // Same report: nothing moved.
    expect(icmComparison(rc, rc).movedCount).toBe(0);
  }, 30_000);
});
