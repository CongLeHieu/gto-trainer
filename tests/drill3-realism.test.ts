// DRILL-3 (B-87…B-90, QA design review D-1…D-3): node-type share, players left per stage, final-table stacks, Cấp 1.
import { describe, expect, it } from 'vitest';
import { rng } from '../src/lib/cards';
import {
  defaultDrillConfig, DrillConfig, drillSeatRange, drillSeats, drillStageSettings, drawPlayersLeft, MIN_BB, playersLeftRange, pushFoldNodeOk, spotFromStacks, toSeatOrder,
} from '../src/lib/drill';
import { fieldCandidates, fieldDraw, fieldMax, fieldSpot, rescaleStacks } from '../src/lib/drillField';
import { CLEAR_BB, clearClasses, CLEAR_SIDE_MIN, clearSides, dealForLevel, level1Dealable, levelDesc } from '../src/lib/drillLevel';
import { balancedNodes, levelSpotConfig, NodeCounts, policyAllows } from '../src/lib/drillPolicy';
import { satelliteSpot } from '../src/lib/drillSatellite';
import { solveMultiPushFold } from '../src/lib/pushfoldMulti';
import { STUDY_SOLVE, studyReport } from '../src/lib/study';
import { sitePreset, withEventType, withFieldSize, withStage } from '../src/lib/tournament';
import { m } from './helpers';

const gg = sitePreset('gg'); // 8-max PKO, 1,000 runners, 150 paid
const cfg = (patch: Partial<DrillConfig> = {}): DrillConfig => ({ ...defaultDrillConfig(gg), ...patch });
const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);

describe('B-87: balancedNodes', () => {
  it('one type on: that type; both: 50/50 when level, the lagging type 75% of the time', () => {
    expect(balancedNodes(['call'], { open: 0, call: 9 })).toEqual(['call']);
    const rand = rng(1);
    const share = (g: NodeCounts) => Array.from({ length: 4000 }, () => balancedNodes(['open', 'call'], g, rand)[0]).filter((x) => x === 'open').length / 4000;
    expect(share({ open: 3, call: 3 })).toBeCloseTo(0.5, 1);
    expect(share({ open: 1, call: 3 })).toBeCloseTo(0.75, 1);
    expect(share({ open: 3, call: 1 })).toBeCloseTo(0.25, 1);
  });
  it('Cấp 2 field tables: the planned hands are 50 ± 3% calls (was about 60%)', () => {
    const rand = rng(2), g: NodeCounts = { open: 0, call: 0 };
    for (let i = 0; i < 2000; i++) {
      const c = levelSpotConfig(cfg(), 2, gg, rand);
      const d = fieldDraw(8, 28, balancedNodes(c.nodes, g, rand), [c.minBb, c.maxBb], rand);
      for (const x of fieldCandidates(d, rand).slice(0, 3)) g[x.action]++;
    }
    expect(Math.abs(g.call / (g.open + g.call) - 0.5)).toBeLessThan(0.03);
  });
});

describe('satellite scenario: the balanced type only picks the designated node (QA DRILL-3 P-1)', () => {
  it('an open spot keeps the hero\'s call nodes as extras; one node type on stays that type', () => {
    const sat = withFieldSize(withEventType(gg, 'satellite'), 200);
    const c = levelSpotConfig(cfg(), 2, sat, rng(1)), stage = drillStageSettings(sat, c), rand = rng(8);
    let calls = 0;
    for (let i = 0; i < 100; i++) {
      const { candidates: [first, ...rest] } = satelliteSpot(sat, c, stage, rand, ['open']);
      expect(first.action).toBe('open');
      if (rest.some((x) => x.action === 'call' && x.hero === first.hero)) calls++;
      const only = satelliteSpot(sat, { ...c, nodes: ['open'] }, stage, rand);
      expect(only.candidates.every((x) => x.action === 'open')).toBe(true);
    }
    expect(calls).toBeGreaterThan(60);
  });
});

describe('B-88: players left', () => {
  const range = (s: typeof gg, stage: 'mid' | 'bubble' | 'itm' | 'finalTable' | 'early') => playersLeftRange(withStage(s, stage), stage);
  it('ranges at 1,000 runners', () => {
    expect(range(gg, 'early')).toEqual([1000, 1000]);
    expect(range(gg, 'mid')).toEqual([300, 600]);
    expect(range(gg, 'bubble')).toEqual([151, 165]);
    expect(range(gg, 'itm')).toEqual([90, 150]);
    expect(range(gg, 'finalTable')).toEqual([3, 8]);
  });
  it('small fields: the preset when the range is empty; mid and ITM never below one table when it is not', () => {
    for (const f of [2, 3, 6, 9, 18, 45, 100]) {
      const s = withFieldSize(gg, f);
      for (const stage of ['mid', 'itm', 'finalTable'] as const) {
        const [lo, hi] = range(s, stage), preset = withStage(s, stage).playersLeft;
        expect(lo).toBeLessThanOrEqual(hi);
        expect(hi).toBeLessThanOrEqual(f);
        if (lo !== hi && stage !== 'finalTable') expect(lo).toBeGreaterThan(8);
        if (lo === hi && f < 18) expect(lo).toBe(stage === 'itm' ? Math.max(2, Math.min(preset, s.payouts.length)) : preset); // ITM: in the money (realism P-6)
      }
    }
  });
  it('a satellite stage always keeps more players than seats, or the preset', () => {
    const sat = withFieldSize(withEventType(gg, 'satellite'), 100); // 10 seats
    expect(range(sat, 'mid')[0]).toBeGreaterThan(10);
    expect(range(sat, 'finalTable')).toEqual([8, 8]); // everyone seated: the config error's stage, as before
  });
  it('draws cover the range; Cấp 4 deals 3- to 8-handed final tables that fit the level', () => {
    const rand = rng(3), s = withStage(gg, 'finalTable');
    expect(new Set(Array.from({ length: 300 }, () => drawPlayersLeft(s, 'finalTable', rand)))).toEqual(new Set([3, 4, 5, 6, 7, 8]));
    for (let i = 0; i < 60; i++) {
      const c = levelSpotConfig(cfg(), 4, gg, rand);
      const sp = fieldSpot(gg, c, drillStageSettings(gg, c), rand);
      expect(sp.game.stacks.length).toBe(sp.settings.playersLeft);
      expect(policyAllows(4, { spot: sp, r: { node: sp.candidates[0], stacks: sp.game.stacks } })).toBe(true);
    }
  });
  it('D-2: seats of evenly split tables (9 left at 8-max = 5-handed)', () => {
    expect([2, 5, 8, 9, 10, 16, 17, 151].map((left) => drillSeats(left, { tableSize: 8 }))).toEqual([2, 5, 8, 5, 5, 8, 6, 8]);
    expect(drillSeats(3, { tableSize: 2 })).toBe(2);
    // The config note's seat range looks at every players-left value (100 runners ITM: 10–15 left).
    const seats = (f: number, stage: 'itm' | 'finalTable' | 'mid') => drillSeatRange(withStage(withFieldSize(gg, f), stage), { tableSize: 8, stage });
    expect(seats(100, 'itm')).toEqual([5, 8]);
    expect(seats(1000, 'finalTable')).toEqual([3, 8]);
    expect(seats(1000, 'mid')).toEqual([8, 8]);
  });
});

describe('B-89: final-table stacks', () => {
  it('rescaleStacks: the sum is the total, fixed seats kept, bounds and the 0.5bb grid respected', () => {
    expect(rescaleStacks([10, 20, 30, 40], [0], 130, 2, 90)).toEqual([10, 26.5, 40, 53.5]);
    expect(rescaleStacks([10, 30, 30, 30], [0], 100.5, 2, 90)).toEqual([10, 30.5, 30, 30]);
    expect(rescaleStacks([5, 2, 2], [0], 400, 2, 90)).toEqual([5, 90, 90]); // out of reach: at the bounds
    expect(rescaleStacks([5, 9, 9], [0], 6, 2, 90)).toEqual([5, 2, 2]);
  });
  it('the final table and its bubble sum to seats × average; the hero stays in range and the node drillable', () => {
    const rand = rng(4);
    for (const ftBubble of [false, true]) for (let i = 0; i < 300; i++) {
      const c = cfg({ stage: 'finalTable', model: 'icm', minBb: 3, maxBb: 20, ...(ftBubble ? { ftBubble } : {}) });
      const sp = fieldSpot(gg, c, drillStageSettings(gg, c), rand);
      const st = sp.game.stacks, node = sp.candidates[0];
      expect(st.length).toBe(ftBubble ? 5 : sp.settings.playersLeft);
      expect(sum(st)).toBeCloseTo(st.length * 30, 6);
      expect(sp.settings.avgStackBb).toBeCloseTo(30, 6);
      expect(Math.min(...st)).toBeGreaterThanOrEqual(MIN_BB);
      expect(Math.max(...st)).toBeLessThanOrEqual(fieldMax(30));
      expect(st[node.hero]).toBeGreaterThanOrEqual(3);
      expect(st[node.hero]).toBeLessThanOrEqual(20);
      expect(pushFoldNodeOk(st, node)).toBe(true);
    }
  });
});

describe('B-90 / D-1: Cấp 1', () => {
  it('hero 8–13bb at the BTN / SB, the other one from the field; the copy names the model', () => {
    const rand = rng(5);
    let deep = 0;
    for (let i = 0; i < 200; i++) {
      const c = levelSpotConfig(cfg(), 1, gg, rand);
      const { stacks, node } = fieldDraw(8, 40, c.nodes, [c.minBb, c.maxBb], rand, c.heroSeats);
      expect([5, 6]).toContain(node.hero);
      expect(stacks[node.hero]).toBeGreaterThanOrEqual(8);
      expect(stacks[node.hero]).toBeLessThanOrEqual(13);
      if (stacks[11 - node.hero] > 13) deep++;
    }
    expect(deep).toBeGreaterThan(120);
    expect(levelDesc(1, ['open'])).toBe('giữa giải (ICM gần chipEV), open shove ở BTN / SB với 8–13bb, tay rõ ràng (mô hình push/fold)');
  });
  it('a 10bb SB without bounties: no fold is 1bb from the line, yet both answers are dealt', () => {
    const c = cfg({ stage: 'mid', model: 'icm', pko: false });
    const s = withEventType(gg, 'freezeout');
    const node = { action: 'open' as const, hero: 6, opener: 6 };
    const sp = spotFromStacks(s, c, toSeatOrder([35, 22.5, 48, 18, 60, 28, 10, 33]), 500, undefined, () => ({ nodeType: 'open', candidates: [node] }));
    const r = studyReport(m, sp.game, solveMultiPushFold(m, sp.game, { ...STUDY_SOLVE, fromSeat: 6 }), node);
    expect(clearClasses(r).filter((h) => r.freq[h] < 0.5)).toEqual([]);
    expect(level1Dealable(r)).toBe(true);
    const rand = rng(6);
    const deals = Array.from({ length: 400 }, () => dealForLevel(r, 1, 0, rand));
    expect(deals.every((d) => !d.hard)).toBe(true);
    const folds = deals.filter((d) => r.freq[d.cls] <= 0.02).length;
    expect(folds).toBeGreaterThan(150);
    expect(folds).toBeLessThan(250);
  }, 30000);
  it('clearSides: a side with enough clear classes keeps the 1bb rule; a one-sided spot is not a Cấp 1 spot', () => {
    // Classes 0–99 shove; 100–168 fold, `near` of them only 0.6bb from the line.
    const report = (near: number) => {
      const diffBb = Array.from({ length: 169 }, (_, h) => (h < 100 ? 3 : h < 169 - near ? -3 : -0.6));
      const freq = diffBb.map((d) => (d > 0 ? 1 : 0));
      return { diffBb, freq, shown: freq } as unknown as Parameters<typeof clearSides>[0];
    };
    expect(clearSides(report(5)).fold.every((h) => h < 164)).toBe(true);
    expect(clearSides(report(69)).fold.length).toBeGreaterThanOrEqual(CLEAR_SIDE_MIN);
    expect(CLEAR_BB).toBe(1);
    expect(level1Dealable(report(5), 100)).toBe(false); // too few classes for the variety asked
    expect(level1Dealable(report(5), 3)).toBe(true);
    const all = { diffBb: new Array(169).fill(3), freq: new Array(169).fill(1), shown: new Array(169).fill(1) } as unknown as Parameters<typeof clearSides>[0];
    expect(level1Dealable(all)).toBe(false);
  });
});
