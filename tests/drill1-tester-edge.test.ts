// DRILL-1 tester round: edge cases of the field tables, the level policy and the drill sub-game plan that the developer
// tests do not cover. Tests marked "QA DRILL-1 T-n" reproduce findings of qa/reports/DRILL-1/tester.md and fail until
// they are fixed.
import { describe, expect, it } from 'vitest';
import { rng } from '../src/lib/cards';
import {
  defaultDrillConfig, DrillConfig, drillStageOf, drillStageSettings, DRILL_STAGE_LABELS, OPEN_SHOVE_MAX_BB, pushFoldNodeOk, satelliteScenario,
  spotStageLabel,
} from '../src/lib/drill';
import { fieldCandidates, fieldDraw, fieldMax, fieldSpot } from '../src/lib/drillField';
import { DrillLevel, levelConfig, levelConfigErrors, levelStages, stageConfig } from '../src/lib/drillLevel';
import { levelSpotConfig, policyAllows } from '../src/lib/drillPolicy';
import { drillSolvePlan, subgameFrom } from '../src/lib/pushfoldMulti';
import { icmPoolSize } from '../src/lib/icmPool';
import { sitePreset, withEventType, withFieldSize } from '../src/lib/tournament';

const gg = sitePreset('gg'); // 8-max PKO, 1,000 runners
const cfg = (patch: Partial<DrillConfig> = {}): DrillConfig => ({ ...defaultDrillConfig(gg), ...patch });

describe('fieldDraw edge cases', () => {
  it('falls back to an open from the BTN when every draw is rejected (UTG, 20bb hero, deep table)', () => {
    // rand constant 0.01: the hero is always UTG (an early seat), 20bb deep among 40bb seats → effective 20bb > 12bb
    // (openDepth) on every try → the FIELD_TRIES fallback.
    const d = fieldDraw(8, 40, ['open'], [20, 20], () => 0.01);
    expect(d.node).toEqual({ action: 'open', hero: 5, opener: 5 });
    expect(d.stacks[5]).toBe(20);
    expect(pushFoldNodeOk(d.stacks, d.node)).toBe(true);
    expect(fieldCandidates(d, () => 0.01)[0]).toEqual(d.node);
  });
  it('heads-up: the hero is the SB / button for an open and the BB for a call', () => {
    const rand = rng(9);
    for (let i = 0; i < 300; i++) {
      const o = fieldDraw(2, 30, ['open'], [5, 20], rand, 'btnSb');
      expect(o.node).toEqual({ action: 'open', hero: 0, opener: 0 });
      const c = fieldDraw(2, 30, ['call'], [5, 20], rand);
      expect(c.node).toEqual({ action: 'call', hero: 1, opener: 0 });
      expect(c.stacks[0]).toBeLessThanOrEqual(20);
    }
  });
  it('a one-point hero range gives exactly that stack; field seats stay in [2, min(100, 3A)] for a small average', () => {
    const rand = rng(4);
    for (let i = 0; i < 500; i++) {
      const d = fieldDraw(9, 8, ['open', 'call'], [7.5, 7.5], rand);
      expect(d.stacks[d.node.hero]).toBe(7.5);
      for (const [p, v] of d.stacks.entries()) {
        if (p === d.node.hero || (d.node.action === 'call' && p === d.node.opener)) continue;
        expect(v).toBeGreaterThanOrEqual(2);
        expect(v).toBeLessThanOrEqual(fieldMax(8));
      }
    }
  });
  it('btnSb: the BTN and the SB are both in the hero range, at every table size', () => {
    const rand = rng(12);
    for (const n of [3, 6, 7, 8, 9]) {
      for (let i = 0; i < 200; i++) {
        const d = fieldDraw(n, 40, ['open'], [10, 15], rand, 'btnSb');
        expect([n - 3, n - 2]).toContain(d.node.hero);
        for (const p of [n - 3, n - 2]) {
          expect(d.stacks[p]).toBeGreaterThanOrEqual(10);
          expect(d.stacks[p]).toBeLessThanOrEqual(15);
        }
        for (const x of fieldCandidates(d, rand, 'btnSb')) expect([n - 3, n - 2]).toContain(x.hero);
      }
    }
  });
});

describe('QA DRILL-1 T-1: the drilled hero stack stays in "Stack của bạn từ … đến … bb"', () => {
  // Every candidate of a field spot is a hand the user may be dealt. The config panel promises the HERO's stack range
  // (DrillTab "Stack của bạn từ"), but fieldCandidates adds "every other node" of the table, whose hero is a field seat
  // (up to min(100, 3A) bb). Seen in the browser: Tự chọn 5–15bb drills a 40.5bb BTN open; Cấp 4 (3–20bb) a 69.5bb BB call.
  for (const stage of ['mid', 'bubble', 'itm', 'finalTable'] as const) {
    it(stage, () => {
      const c = cfg({ stage, model: 'icm', minBb: 5, maxBb: 15 });
      const st = drillStageSettings(gg, c);
      const rand = rng(31);
      const out: number[] = [];
      for (let i = 0; i < 100; i++) {
        const sp = fieldSpot(gg, c, st, rand);
        for (const node of sp.candidates) {
          const v = sp.game.stacks[node.hero];
          if (v < 5 || v > 15) out.push(v);
        }
      }
      expect(out).toEqual([]);
    });
  }
});

describe('QA DRILL-1 T-2: policyAllows tells the final table from the final-table bubble', () => {
  // Cấp 3 draws the FT bubble (finalTable + ftBubble: one player more than the table) and Cấp 4 the final table, but
  // both spots have stage 'finalTable', so after a promotion Cấp 3 → 4 the queued FT-bubble hands are kept (seen in the
  // browser: 3 "Bubble bàn cuối" hands with the Cấp 4 timebank), and after Cấp 4 → 3 the final-table hands are kept.
  const spotOf = (level: DrillLevel, ftBubble: boolean) => {
    const c = stageConfig(cfg(), level, gg, ftBubble ? { stage: 'finalTable', ftBubble: true } : { stage: 'finalTable' });
    const sp = fieldSpot(gg, c, drillStageSettings(gg, c), rng(3));
    return { spot: sp, r: { node: sp.candidates[0], stacks: sp.game.stacks } };
  };
  it('labels differ (sanity)', () => {
    expect(spotStageLabel(spotOf(3, true).spot)).toBe('Bubble bàn cuối');
    expect(spotStageLabel(spotOf(4, false).spot)).toBe(DRILL_STAGE_LABELS.finalTable);
  });
  it('Cấp 4 drops a queued FT-bubble spot', () => {
    expect(policyAllows(4, spotOf(3, true))).toBe(false);
  });
  it('Cấp 3 drops a queued final-table spot', () => {
    expect(policyAllows(3, spotOf(4, false))).toBe(false);
  });
});

describe('QA DRILL-1 T-3: satellite event, Cấp 2–4 drill the satellite bubble (spec AC 3)', () => {
  // The levels drop only "seated" stages (everyone left has a seat). In a small satellite (30 runners, 3 seats) the ITM
  // and final-table presets still have more players than seats (10 and 8 left), so Cấp 3 / 4 drill ordinary
  // "Bubble bàn cuối" / "Bàn cuối" field spots, while the level description says "bubble satellite (ICM)".
  const sat30 = withFieldSize(withEventType(gg, 'satellite'), 30);
  for (const lv of [2, 3, 4] as DrillLevel[]) {
    it(`Cấp ${lv}, 30 runners`, () => {
      const rand = rng(lv);
      for (let i = 0; i < 20; i++) {
        const c = levelSpotConfig(cfg(), lv, sat30, rand);
        expect(satelliteScenario(drillStageSettings(sat30, c), c)).toBe(true);
      }
    });
  }
});

describe('level policy: config hygiene', () => {
  it('stageConfig never carries ftBubble / heroSeats from the draft into another level or stage', () => {
    const dirty = cfg({ ftBubble: true, heroSeats: 'btnSb' });
    for (const lv of [2, 4] as DrillLevel[]) {
      const c = stageConfig(dirty, lv, gg, { stage: lv === 2 ? 'bubble' : 'finalTable' });
      expect(c.ftBubble).toBeUndefined();
      expect(c.heroSeats).toBeUndefined();
    }
    const c3 = stageConfig(dirty, 3, gg, { stage: 'itm' });
    expect(c3.ftBubble).toBeUndefined();
  });
  it('levelConfig(…, null) is the config itself; Cấp 1 keeps the hard share, Cấp 2 overrides it', () => {
    const c = cfg({ hardShare: 0.3 });
    expect(levelConfig(c, null)).toBe(c);
    expect(levelConfig(c, 1).hardShare).toBe(0.3);
    expect(levelConfig(c, 1).nodes).toEqual(['open']);
    expect(levelConfig(c, 2).hardShare).toBe(0.8);
  });
  it('levelStages is memoised per settings object but keyed by table size and node types', () => {
    const a = levelStages(cfg({ tableSize: 8 }), 3, gg);
    const b = levelStages(cfg({ tableSize: 2 }), 3, gg);
    expect(a.map((x) => x.stage)).toEqual(['itm', 'finalTable']);
    expect(b.map((x) => x.stage)).toEqual(['itm', 'finalTable']);
    expect(levelStages(cfg({ nodes: [] }), 3, gg)).toEqual([]);
  });
  it('a level ignores the draft stack range and stage errors but not a bad hard share', () => {
    expect(levelConfigErrors(cfg({ minBb: 1, maxBb: 99, stage: 'early' }), 4, gg)).toEqual([]);
    expect(levelConfigErrors(cfg({ hardShare: 2 }), 4, gg).length).toBe(1);
  });
  it('every level draws a stage whose spot has at least one candidate (100 spots per level, 8-max PKO)', () => {
    for (const lv of [1, 2, 3, 4] as DrillLevel[]) {
      const rand = rng(50 + lv);
      for (let i = 0; i < 100; i++) {
        const c = levelSpotConfig(cfg(), lv, gg, rand);
        const sp = fieldSpot(gg, c, drillStageSettings(gg, c), rand);
        expect(sp.candidates.length).toBeGreaterThan(0);
        for (const node of sp.candidates) expect(policyAllows(lv, { spot: sp, r: { node, stacks: sp.game.stacks } })).toBe(true);
      }
    }
  });
  it('drillStageOf maps every settings stage to a drill stage', () => {
    expect(['early', 'mid', 'nearBubble', 'bubble', 'itm', 'ftBubble', 'finalTable'].map((s) => drillStageOf(s as never)))
      .toEqual(['early', 'mid', 'bubble', 'bubble', 'itm', 'finalTable', 'finalTable']);
  });
});

describe('drill sub-game plan and pool size edge cases', () => {
  const o = (opener: number) => ({ opener });
  it('drillSolvePlan: empty, count 0 and a designated node at seat 0', () => {
    expect(drillSolvePlan([], 3)).toEqual({ fromSeat: 0, nodes: [] });
    // count 0 still covers the designated node
    expect(drillSolvePlan([o(4), o(2)], 0)).toEqual({ fromSeat: 4, nodes: [o(4)] });
    expect(drillSolvePlan([o(0), o(5), o(3)], 3)).toEqual({ fromSeat: 0, nodes: [o(0), o(5), o(3)] });
  });
  it('drillSolvePlan: the designated node stays first; nodes inside its sub-game before earlier openers', () => {
    const p = drillSolvePlan([o(3), o(1), o(5), o(2), o(4)], 3);
    expect(p.nodes[0]).toEqual(o(3));
    expect(p.fromSeat).toBe(3);
    expect(p.nodes).toEqual([o(3), o(5), o(4)]);
    const q = drillSolvePlan([o(3), o(1), o(2)], 2);
    expect(q).toEqual({ fromSeat: 2, nodes: [o(3), o(2)] });
  });
  it('subgameFrom clamps to 0..n − 2 and floors', () => {
    expect(subgameFrom(8, undefined)).toBe(0);
    expect(subgameFrom(8, -3)).toBe(0);
    expect(subgameFrom(8, 7)).toBe(6);
    expect(subgameFrom(8, 2.9)).toBe(2);
    expect(subgameFrom(2, 5)).toBe(0);
    expect(subgameFrom(8, NaN)).toBe(0);
  });
  it('icmPoolSize: 0 helpers up to 2 cores (or unknown), at most 3', () => {
    expect([undefined, 0, 1, 2, 3, 4, 5, 6, 64].map((c) => icmPoolSize(c))).toEqual([0, 0, 0, 0, 1, 2, 3, 3, 3]);
  });
  it('OPEN_SHOVE_MAX_BB guard: an early-seat field open deeper than 12bb effective is never a candidate', () => {
    const rand = rng(77);
    for (let i = 0; i < 300; i++) {
      const d = fieldDraw(9, 30, ['open'], [5, 20], rand);
      for (const x of fieldCandidates(d, rand)) {
        if (x.hero < 6) {
          const eff = Math.min(d.stacks[x.hero], Math.max(...d.stacks.slice(x.hero + 1)));
          expect(eff).toBeLessThanOrEqual(OPEN_SHOVE_MAX_BB);
        }
      }
    }
  });
});
