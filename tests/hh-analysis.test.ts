// Phase 7 part 2: hero preflop decisions of parsed hands mapped to the push/fold and preflop models, scored by EV loss.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { heroPreflopSpots, parseHand } from '../src/lib/handHistory';
import { analyzeSpot, HhSolvers, planSpot, PreflopPlan, PushFoldPlan, summarize } from '../src/lib/hhAnalysis';
import { PREFLOP_GRID_ID } from '../src/lib/preflopGridId';
import { preflopService } from '../src/lib/preflopService';
import { studyReport } from '../src/lib/study';
import { m, solve } from './helpers';

const fx = (f: string) => readFileSync(new URL(`./fixtures/hh/${f}`, import.meta.url), 'utf8');
const BBA = fx('ps-bbante.txt');
const PKO = fx('ps-pko.txt');
const GG = fx('gg-bounty.txt');
const spots = (t: string) => { const h = parseHand(t); return { h, s: heroPreflopSpots(h) }; };
const plan1 = (t: string) => { const { h, s } = spots(t); return planSpot(h, s[0]); };

const DIR = new URL(`../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
const svc = preflopService({ m, fetchFile: async (name) => JSON.parse(readFileSync(new URL(`${name}.json`, DIR), 'utf8')), warn: () => undefined });
const solvers: HhSolvers = {
  pushFold: async (g, node) => studyReport(m, g, solve(g), node),
  preflop: (g, k) => svc.get(g, k),
};

const SHOVE = BBA.replace('Hero: raises 1200 to 2400', 'Hero: raises 20400 to 21600 and is all-in');
const VS_SHOVE = BBA.replace('Seat 1: p1 (30000 in chips)', 'Seat 1: p1 (12000 in chips)')
  .replace('p1: folds\np3: folds\nHero: raises 1200 to 2400', 'p1: raises 10800 to 12000 and is all-in\np3: folds\nHero: calls 12000');
const VS_RAISE = BBA.replace('p3: folds\nHero: raises 1200 to 2400', 'p3: raises 1200 to 2400\nHero: calls 2400');

describe('planSpot', () => {
  it('a BTN min-raise at 18bb, 5-handed, BB ante: preflop RFI at the 20bb 6-max grid game, with notes', () => {
    const p = plan1(BBA) as PreflopPlan;
    expect(p).toMatchObject({
      model: 'preflop', situation: 'rfi', action: 'raise',
      game: { n: 6, stackBb: 20, ante: { type: 'bb', amount: 1 }, openBb: 2 }, node: { kind: 'rfi', hero: 3, opener: 3 },
    });
    expect(p.notes).toEqual(['Stack hiệu dụng 18bb → dùng lời giải 20bb, mọi stack bằng nhau', 'Bàn 5 người: dùng lời giải 6-max, coi các ghế đầu đã fold']);
  });
  it('a BTN shove at 18bb: push/fold open node at the real stacks and ante', () => {
    const p = plan1(SHOVE) as PushFoldPlan;
    expect(p).toMatchObject({ model: 'pushfold', situation: 'rfi', action: 'play', node: { action: 'open', hero: 2, opener: 2 }, game: { ante: { type: 'bb', amount: 1 }, mode: 'chipEV' } });
    expect(p.game.stacks.map((x) => +x.toFixed(2))).toEqual([25, 20.83, 18, 11.67, 33.33]);
  });
  it('a call of a 10bb shove: push/fold call node', () => {
    expect(plan1(VS_SHOVE)).toMatchObject({ model: 'pushfold', situation: 'vsJam', action: 'play', node: { action: 'call', hero: 2, opener: 0 } });
  });
  it('facing an open raise: preflop vsRaise with the opener seat', () => {
    expect(plan1(VS_RAISE)).toMatchObject({ model: 'preflop', situation: 'vsRaise', action: 'call', node: { kind: 'vsRaise', hero: 3, opener: 2 } });
  });
  it('limped pots, 3-bets and short re-shoves are reported as not covered', () => {
    const { h, s } = spots(PKO);
    expect(planSpot(h, s[0])).toEqual({ model: null, reason: 'Pot đã có người limp: chưa có mô hình' });
    expect(planSpot(h, s[1]).model).toBeNull();
    expect((planSpot(h, s[1]) as { reason: string }).reason).toMatch(/3-bet/);
    expect((plan1(GG) as { reason: string }).reason).toMatch(/^Gặp open raise ở 10\.1bb/);
  });
});

describe('analyzeSpot (real solves)', () => {
  const run = async (t: string) => { const { h, s } = spots(t); return analyzeSpot(h, s[0], solvers); };
  it('push/fold: 77 shove BTN 18bb is the best play, 72o is not', async () => {
    const good = await run(SHOVE);
    expect(good.result).toMatchObject({ chosen: 'Shove', best: 'Shove', grade: 'best', lossBb: 0 });
    const bad = await run(SHOVE.replace('[7s 7c]', '[7s 2c]'));
    expect(bad.result).toMatchObject({ chosen: 'Shove', best: 'Fold' });
    expect((bad.result as { lossBb: number }).lossBb).toBeGreaterThan(0.3);
  });
  it('preflop grid: 77 BTN raise is fine, 72o raise loses EV vs fold', async () => {
    const good = await run(BBA);
    expect(good.result).toMatchObject({ chosen: 'Raise' });
    expect((good.result as { lossBb: number }).lossBb).toBeLessThan(0.3);
    const bad = await run(BBA.replace('[7s 7c]', '[7s 2c]'));
    expect(bad.result).toMatchObject({ chosen: 'Raise', best: 'Fold' });
    expect((bad.result as { lossBb: number }).lossBb).toBeGreaterThan(0);
  });
  it('a BTN flat of an open is not in the model (BB-only flats)', async () => {
    expect((await run(VS_RAISE)).result).toEqual({ model: null, reason: 'Mô hình chỉ cho BB call open (các vị trí khác 3-bet hoặc fold)' });
  });
  it('a failed solve becomes a not-covered result; summarize counts only scores', async () => {
    const { h, s } = spots(SHOVE);
    const r = await analyzeSpot(h, s[0], { ...solvers, pushFold: async () => { throw new Error('boom'); } });
    expect(r.result).toEqual({ model: null, reason: 'Lỗi khi giải: boom' });
    const ok = await run(SHOVE);
    expect(summarize([r.result, ok.result])).toMatchObject({ decisions: 2, scored: 1, totalLossBb: 0, byGrade: { best: 1 } });
  });
});
