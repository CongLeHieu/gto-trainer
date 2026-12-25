// QA B-18/B-68 tester: edge cases of the exact ICM and FGS.
import { describe, expect, it } from 'vitest';
import { icm, icmFinalEquity, icmReport, realisticField, bubbleFactorMatrix } from '../src/lib/icm';
import { rangePercent } from '../src/lib/hands';
import { futureGames, futureValue, gameFromSettings, gameKey, matrixTables, MultiGame, solveMultiPushFold } from '../src/lib/pushfoldMulti';
import { fgsTable } from '../src/lib/fgsPool';
import { generatePayouts, PAYOUT_CURVES, satellitePayouts, sitePreset, withFieldSize, withStage } from '../src/lib/tournament';
import { BB_ANTE, m, sum } from './helpers';
const mt = matrixTables(m);
const FT = [0.4, 0.25, 0.15, 0.1, 0.06, 0.04];
const game = (stacks: number[], patch: Partial<MultiGame> = {}): MultiGame => ({ stacks, ante: BB_ANTE, mode: 'icm', payouts: FT, field: [], fgs: 1, ...patch });
const finite = (r: ReturnType<typeof solveMultiPushFold>) => {
  const nums = [...r.push.flat(), ...r.call.flat(2), ...r.exploitabilityBySeat, r.exploitability];
  expect(nums.every(Number.isFinite)).toBe(true);
  expect([...r.push.flat(), ...r.call.flat(2)].every((x) => x >= 0 && x <= 1)).toBe(true);
};
const timed = <T,>(name: string, f: () => T): T => { const t = performance.now(); const r = f(); console.log(name, Math.round(performance.now() - t), 'ms'); return r; };
const show = (name: string, r: ReturnType<typeof solveMultiPushFold>) => console.log(name, 'conv', r.converged, 'expl', r.exploitabilityBySeat.map((x) => x.toFixed(4)).join(' '), 'push', r.push.map((p) => rangePercent(p).toFixed(1)).join(' '));

describe('ICM engine', () => {
  it('50,000 left, 0.1bb stack: pool conserved, monotone, positive', () => {
    const pay = generatePayouts(100_000, PAYOUT_CURVES.top15);
    const stacks = [0.1, 1, 5, 20, 60, 200, 25, 25, 25];
    const others = realisticField(50_000 - 9, 25);
    const r = timed('icmReport 50k', () => icmReport({ stacks, payouts: pay, others }));
    expect(sum(r.equity) + sum(others.map((g, i) => g.count * r.groupEach[i]))).toBeCloseTo(sum(pay.slice(0, 50_000)), 10);
    for (let i = 1; i < 6; i++) expect(r.equity[i]).toBeGreaterThan(r.equity[i - 1]);
    expect(r.equity[0]).toBeGreaterThan(0);
    expect(r.bf.flat().filter((x, k) => k % 10 !== 0).every((x) => x > 0.99)).toBe(true);
  });
  it('satellite: everyone gets a seat -> all equal; one from the bubble in [0, seat]', () => {
    const pay = satellitePayouts(20);
    expect(icm([0.1, 5, 90], pay, realisticField(17, 20)).equity.every((x) => Math.abs(x - 1 / 20) < 1e-12)).toBe(true);
    const e = icm([0.1, 5, 90], pay, realisticField(18, 20)).equity;
    expect(e.every((x) => x > 0 && x <= 1 / 20 + 1e-15)).toBe(true);
  });
  it('flat payouts to everybody: bubble factors are NaN (nothing changes), not Infinity noise', () => {
    const bf = bubbleFactorMatrix([1, 10, 30], satellitePayouts(20), realisticField(17, 20));
    console.log('bf all-seated', JSON.stringify(bf.map((r) => r.map(String))));
    expect(bf.flat().every(Number.isNaN)).toBe(true);
  });
  it('ITM, busted + tiny stacks', () => {
    const pay = generatePayouts(1000, PAYOUT_CURVES.top15);
    const f = realisticField(91, 30);
    const e = icmFinalEquity([0, 1e-7, 0.1, 0, 60], pay, f);
    expect(e.every(Number.isFinite)).toBe(true);
    expect(e[0]).toBe(e[3]);
    expect(e[1]).toBeGreaterThanOrEqual(e[0]);
    expect(e[2]).toBeGreaterThan(e[1]);
  });
});

describe('FGS', () => {
  const pko = { units: [1, 2, 3, 1.5], share: 0.5, progressive: 0.5, buyIn: 0.01 };
  it.each([
    ['HU 1', [10, 10], {}], ['HU 0.1bb', [0.1, 19.9], {}], ['HU BB 0.1', [19.9, 0.1], {}], ['HU fgs3', [6, 14], { fgs: 3 }],
    ['0.1bb at 5', [0.1, 8, 14, 0.4, 9], {}], ['3-handed fgs3', [4, 9, 14], { fgs: 3 }], ['4 fgs2', [4, 9, 14, 7], { fgs: 2 }],
    ['PKO 4', [4, 9, 14, 7], { bounty: pko }], ['KO 4', [4, 9, 14, 7], { bounty: { ...pko, progressive: 0 } }],
    ['satellite bubble', [1, 6, 14, 7], { payouts: satellitePayouts(10), field: realisticField(7, 8) }],
    ['no ante', [4, 9, 14, 7], { ante: { type: 'none', amount: 0 } }],
  ] as [string, number[], Partial<MultiGame>][])('%s solves, finite, deterministic with the pool table', async (name, stacks, patch) => {
    const g = game(stacks, patch);
    const r = timed(name, () => solveMultiPushFold(m, g, { evs: true }));
    show(name, r); finite(r);
    show(name + ' plain', solveMultiPushFold(m, { ...g, fgs: 0 }, { evs: true }));
    expect(r.converged).toBe(true);
    if ((g.fgs ?? 0) <= 1) {
      const future = (await fgsTable(m, g))!;
      const p = solveMultiPushFold(m, g, { evs: true, future });
      const flat = (x: typeof r) => [...x.push.flat(), ...x.call.flat(2), ...x.exploitabilityBySeat];
      const a = flat(r); const d = Math.max(...flat(p).map((x, i) => Math.abs(x - a[i])));
      let same = true; try { expect(p).toEqual(r); } catch { same = false; }
      console.log(name, 'pool vs inline: bit-identical', same, 'max range diff', d);
      expect(d).toBeLessThan(1e-9);
    }
  }, 60_000);
  it('value conserves the pool: field-free, with KO bounty paid out on top', () => {
    const v = futureValue(mt, game([4, 9, 14, 7], { fgs: 0 }));
    expect(sum(Array.from(v))).toBeCloseTo(sum(FT.slice(0, 4)), 12);
  });
  it('future games never contain a dead seat and keep the chips (field-free)', () => {
    for (const st of [[0.1, 8, 14, 0.4, 9], [0.1, 0.1], [1, 1, 1]]) for (const g of futureGames(game(st))) {
      expect(g.stacks.every((x) => x > 0)).toBe(true);
      expect(sum(g.stacks)).toBeCloseTo(sum(st), 9);
    }
  });
  it('big field from the settings: 50,000 left, 9-max, sub-game from SB', () => {
    const s = { ...withStage(withFieldSize(sitePreset('gg'), 100_000), 'mid'), playersLeft: 50_000 };
    const sg = gameFromSettings(s, { mode: 'icm', stackSource: 'uniform', uniformBb: 10, pko: false, fgs: 1 });
    expect(sg.errors).toEqual([]);
    const r = timed('50k fgs from SB', () => solveMultiPushFold(m, sg.game, { fromSeat: sg.game.stacks.length - 2 }));
    show('50k', r); finite(r);
  }, 60_000);
  it('fgs 0 and absent share one cache key', () => {
    const s = withStage(sitePreset('gg'), 'finalTable');
    const c = { mode: 'icm' as const, stackSource: 'uniform' as const, uniformBb: 10, pko: false };
    expect(gameKey(gameFromSettings(s, { ...c, fgs: 0 }).game)).toBe(gameKey(gameFromSettings(s, c).game));
  });
});
