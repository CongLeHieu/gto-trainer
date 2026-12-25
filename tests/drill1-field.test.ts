// DRILL-1 Part 1 (B-59, B-32): the mid stage, realistic field tables (drillField.ts), the level policy and persistence.
import { describe, expect, it } from 'vitest';
import { rng } from '../src/lib/cards';
import {
  defaultDrillConfig, DrillConfig, drillMode, drillPko, drillRecord, DrillRecord, DrillStage, drillStageOf, drillStageSettings, historySummary, MIN_BB,
  modeLabel, PUSH_FOLD_MAX_BB, pushFoldNodeOk, readRecord, satelliteScenario, spotStageLabel,
} from '../src/lib/drill';
import { drawFieldStacks, fieldCandidates, fieldDraw, fieldMax, fieldSpot } from '../src/lib/drillField';
import { drawFieldStacks as satDrawFieldStacks } from '../src/lib/drillSatellite';
import { LEVEL_POLICY, levelConfigErrors, levelDesc, levelEvent, levelStages, DrillLevel } from '../src/lib/drillLevel';
import { levelSpotConfig, policyAllows } from '../src/lib/drillPolicy';
import { replaySpot, sessionReport } from '../src/lib/drillReport';
import { sitePreset, TournamentSettings, withEventType, withFieldSize, withStage } from '../src/lib/tournament';

const gg = sitePreset('gg'); // 8-max PKO, 1,000 runners
const cfg = (patch: Partial<DrillConfig> = {}): DrillConfig => ({ ...defaultDrillConfig(gg), ...patch });

describe('mid stage', () => {
  it('drillStageOf(mid) = mid; mid is drilled with ICM under auto; its label', () => {
    expect(drillStageOf('mid')).toBe('mid');
    expect(drillStageOf('early')).toBe('early');
    expect(drillMode({ model: 'auto', stage: 'mid' })).toBe('icm');
    const st = drillStageSettings(gg, cfg({ stage: 'mid' }));
    expect(st.playersLeft).toBe(500);
    expect(st.avgStackBb).toBe(40);
    expect(modeLabel('icm', 'mid')).toBe('ICM (gần chipEV)');
    expect(modeLabel('icm', 'bubble')).toBe('ICM');
    expect(modeLabel('chipEV', 'mid')).toBe('chipEV');
    // QA DRILL-1 P-1: with bounties ICM is far from chipEV, at every stage.
    expect(modeLabel('icm', 'mid', true)).toBe('ICM + PKO');
    expect(modeLabel('icm', 'bubble', true)).toBe('ICM + PKO');
  });
  it('defaultDrillConfig: field stacks; PKO and the satellite scenario apply to field stacks', () => {
    expect(defaultDrillConfig(gg).stacks).toBe('field');
    expect(drillPko({ pko: true, stacks: 'field' })).toBe(true);
    expect(drillPko({ pko: true, stacks: 'equal' })).toBe(false);
    expect(satelliteScenario({ eventType: 'satellite' }, { stage: 'bubble', stacks: 'field' })).toBe(true);
  });
  it('drawFieldStacks is re-exported from drillSatellite', () => {
    expect(satDrawFieldStacks).toBe(drawFieldStacks);
  });
});

describe('AC 2: fieldDraw over 2,000 seeded draws per stage (8-max)', () => {
  for (const stage of ['mid', 'bubble', 'itm', 'finalTable'] as DrillStage[]) {
    it(stage, () => {
      const A = withStage(gg, stage).avgStackBb;
      const hi = fieldMax(A);
      const rand = rng(100 + stage.length);
      let sum = 0, cnt = 0;
      for (let i = 0; i < 2000; i++) {
        const d = fieldDraw(8, A, ['open', 'call'], [5, 20], rand);
        const { stacks, node } = d;
        expect(stacks.length).toBe(8);
        expect(stacks[node.hero]).toBeGreaterThanOrEqual(5);
        expect(stacks[node.hero]).toBeLessThanOrEqual(20);
        if (node.action === 'call') expect(stacks[node.opener]).toBeLessThanOrEqual(PUSH_FOLD_MAX_BB);
        const cands = fieldCandidates(d, rand);
        expect(cands.length).toBeGreaterThanOrEqual(1);
        expect(cands[0]).toEqual(node);
        for (const c of cands) {
          expect(pushFoldNodeOk(stacks, c)).toBe(true);
          expect(c.action).toBe(node.action);
        }
        stacks.forEach((v, p) => {
          if (p === node.hero) return;
          expect(v).toBeGreaterThanOrEqual(MIN_BB);
          expect(v).toBeLessThanOrEqual(hi);
          if (p !== node.opener) { sum += v; cnt++; }
        });
      }
      const mean = sum / cnt;
      expect(mean).toBeGreaterThan(0.85 * A);
      expect(mean).toBeLessThan(1.15 * A);
    });
  }
  it('candidates: designated node, then the hero\'s other nodes, then the others', () => {
    const rand = rng(7);
    for (let i = 0; i < 200; i++) {
      const d = fieldDraw(8, 30, ['call'], [5, 20], rand);
      const c = fieldCandidates(d, rand);
      const firstOther = c.findIndex((x) => x.hero !== d.node.hero);
      if (firstOther > 0) expect(c.slice(firstOther).every((x) => x.hero !== d.node.hero)).toBe(true);
    }
  });
  it('fallback: a draw that never passes ends with the hero opening from the BTN', () => {
    // A ≥ 40 makes UTG–CO opens of a 15–20bb hero fail (effective > 12bb); the BTN fallback always passes.
    const rand = rng(3);
    for (let i = 0; i < 300; i++) {
      const d = fieldDraw(8, 60, ['open'], [19, 20], rand);
      expect(pushFoldNodeOk(d.stacks, d.node)).toBe(true);
    }
    // A stub PRNG of zeros always seats the hero at UTG with 20bb behind 50bb seats (effective 20bb > 12bb): every
    // try is rejected, then the BTN.
    const d = fieldDraw(8, 60, ['open'], [20, 20], () => 0);
    expect(d.node).toEqual({ action: 'open', hero: 5, opener: 5 });
  });
  it('heroSeats btnSb: the hero at the BTN / SB in range, the other one a field seat (B-90), candidates BTN / SB only', () => {
    const rand = rng(9);
    for (let i = 0; i < 500; i++) {
      const d = fieldDraw(8, 40, ['open'], [10, 15], rand, 'btnSb');
      expect([5, 6]).toContain(d.node.hero);
      expect(d.stacks[d.node.hero]).toBeGreaterThanOrEqual(10);
      expect(d.stacks[d.node.hero]).toBeLessThanOrEqual(15);
      const other = d.stacks[11 - d.node.hero];
      const c = fieldCandidates(d, rand, 'btnSb');
      expect(c.length).toBe(other >= 10 && other <= 15 ? 2 : 1);
      expect(c.every((x) => x.hero === 5 || x.hero === 6)).toBe(true);
    }
  });
});

describe('fieldSpot', () => {
  it('final-table bubble: table + 1 left, labelled "Bubble bàn cuối"; the plain final table keeps its label', () => {
    const c = cfg({ stage: 'finalTable', ftBubble: true, model: 'icm' });
    const sp = fieldSpot(gg, c, drillStageSettings(gg, c), rng(1));
    expect(sp.settings.playersLeft).toBe(9);
    expect(sp.stage).toBe('finalTable');
    expect(spotStageLabel(sp)).toBe('Bubble bàn cuối');
    const c2 = cfg({ stage: 'finalTable', model: 'icm' });
    const sp2 = fieldSpot(gg, c2, drillStageSettings(gg, c2), rng(1));
    expect(sp2.settings.playersLeft).toBe(sp2.game.stacks.length); // 3–8 left (B-88)
    expect(spotStageLabel(sp2)).toBe('Bàn cuối (final table)');
  });
  it('bounties drawn when PKO is on', () => {
    const c = cfg({ stage: 'bubble', pko: true, model: 'icm' });
    const sp = fieldSpot(gg, c, drillStageSettings(gg, c), rng(2));
    expect(sp.game.bounty?.units.length).toBe(8);
    expect(sp.candidates.length).toBeGreaterThanOrEqual(1);
  });
});

describe('AC 3: levels draw only their stages', () => {
  const pko = gg; // PKO event
  const freeze = withEventType(gg, 'freezeout');
  const draws = (lv: DrillLevel, s: TournamentSettings, n = 200) => {
    const rand = rng(lv * 31);
    return Array.from({ length: n }, () => levelSpotConfig(cfg(), lv, s, rand));
  };
  it('Cấp 1 always mid, open only, BTN / SB, 8–13bb, ICM, field stacks', () => {
    for (const c of draws(1, pko)) {
      expect([c.stage, c.nodes, c.heroSeats, c.minBb, c.maxBb, c.model, c.stacks]).toEqual(['mid', ['open'], 'btnSb', 8, 13, 'icm', 'field']);
    }
  });
  it('Cấp 2 always bubble; Cấp 4 always the final table (no FT bubble)', () => {
    for (const c of draws(2, pko)) expect([c.stage, c.ftBubble, c.hardShare, c.minBb, c.maxBb]).toEqual(['bubble', undefined, 0.8, 5, 15]);
    for (const c of draws(4, pko)) expect([c.stage, c.ftBubble, c.hardShare, c.minBb, c.maxBb]).toEqual(['finalTable', undefined, 0.9, 3, 15]);
  });
  it('Cấp 3: itm and the FT bubble, each in 35–65% of the calls', () => {
    const cs = draws(3, pko);
    const itm = cs.filter((c) => c.stage === 'itm' && !c.ftBubble).length;
    const ftb = cs.filter((c) => c.stage === 'finalTable' && c.ftBubble).length;
    expect(itm + ftb).toBe(200);
    expect(itm / 200).toBeGreaterThanOrEqual(0.35);
    expect(itm / 200).toBeLessThanOrEqual(0.65);
  });
  it('model ICM, field stacks at every level; PKO from Cấp 2 when the event has a bounty (realism-2 D-13)', () => {
    for (const lv of [1, 2, 3, 4] as DrillLevel[]) {
      for (const c of draws(lv, pko, 20)) expect([c.model, c.stacks, c.pko]).toEqual(['icm', 'field', lv > 1]);
      for (const c of draws(lv, freeze, 20)) expect([c.model, c.stacks, c.pko]).toEqual(['icm', 'field', false]);
    }
  });
  it('satellite event: Cấp 2–4 give satellite-scenario spots (seated stages dropped → bubble)', () => {
    const sat = withFieldSize(withEventType(gg, 'satellite'), 100); // 10 seats
    for (const lv of [2, 3, 4] as DrillLevel[]) {
      expect(levelStages(cfg(), lv, sat)).toEqual([{ stage: 'bubble' }]);
      for (const c of draws(lv, sat, 20)) expect(satelliteScenario(drillStageSettings(sat, c), c)).toBe(true);
    }
    expect(levelConfigErrors(cfg(), 3, sat)).toEqual([]);
    expect(levelDesc(3, ['open', 'call'], levelEvent(sat))).toBe('bubble satellite (ICM), tay sát ngưỡng, cả open shove và gặp shove, RNG');
  });
  it('level copy: from Cấp 2 PKO is named in a bounty event; Cấp 1 says that it leaves bounties out', () => {
    expect(levelDesc(4, ['open', 'call'], levelEvent(pko))).toBe('bàn cuối (ICM + PKO), tay sát ngưỡng, cả open shove và gặp shove, RNG, timebank 10 s');
    expect(levelDesc(1, ['open'], levelEvent(pko))).toBe('giữa giải (ICM gần chipEV, chưa tính bounty), open shove ở BTN / SB với 8–13bb, tay rõ ràng (mô hình push/fold)');
    expect(levelDesc(2, ['open'], levelEvent(pko))).toBe('bubble (ICM + PKO), tay sát ngưỡng, chỉ open shove');
    expect(levelDesc(3, ['call'], levelEvent(pko))).toBe('ITM và bubble bàn cuối (ICM + PKO), tay sát ngưỡng, chỉ gặp shove, RNG');
    expect(levelDesc(1, ['open'], levelEvent(freeze))).toBe('giữa giải (ICM gần chipEV), open shove ở BTN / SB với 8–13bb, tay rõ ràng (mô hình push/fold)');
  });
  it('level errors: the draft stack range does not matter under a level; no node type does', () => {
    expect(levelConfigErrors(cfg({ minBb: 30 }), 2, gg)).toEqual([]);
    expect(levelConfigErrors(cfg({ nodes: [] }), 2, gg)).toEqual(['Chọn ít nhất một loại tình huống']);
    expect(levelConfigErrors(cfg({ minBb: 30 }), null, gg).length).toBeGreaterThan(0);
  });
  it('AC 1 (lib part): 20 Cấp 1 spots — open from BTN / SB at 8–13bb, another seat > 20bb in ≥ 50% of them', () => {
    const rand = rng(77);
    let deep = 0;
    for (let i = 0; i < 20; i++) {
      const c = levelSpotConfig(cfg(), 1, gg, rand);
      const sp = fieldSpot(gg, c, drillStageSettings(gg, c), rand);
      expect(sp.stage).toBe('mid');
      expect(sp.game.mode).toBe('icm');
      const st = sp.game.stacks;
      for (const node of sp.candidates) {
        expect(node.action).toBe('open');
        expect([st.length - 3, st.length - 2]).toContain(node.hero);
        expect(st[node.hero]).toBeGreaterThanOrEqual(8);
        expect(st[node.hero]).toBeLessThanOrEqual(13);
      }
      if (st.some((v, p) => p !== sp.candidates[0].hero && v > 20)) deep++;
    }
    expect(deep).toBeGreaterThanOrEqual(10);
  });
});

describe('AC 4: policyAllows', () => {
  // 8 seats, 8 left (no final-table bubble) unless `extra.settings` says otherwise.
  const spot = (stage: DrillStage, extra: object = {}) => ({ stage, settings: { playersLeft: 8 }, ...extra });
  const s = (stage: DrillStage, node: { action: 'open' | 'call'; hero: number; opener: number }, extra: object = {}) => ({
    spot: spot(stage, extra), r: { node, stacks: [10, 10, 10, 10, 10, 10, 10, 10] },
  });
  it('Cấp 1 keeps mid BTN / SB opens only; replays, table spots and Tự chọn keep everything', () => {
    expect(policyAllows(1, s('mid', { action: 'open', hero: 5, opener: 5 }))).toBe(true);
    expect(policyAllows(1, s('mid', { action: 'open', hero: 6, opener: 6 }))).toBe(true);
    expect(policyAllows(1, s('mid', { action: 'open', hero: 2, opener: 2 }))).toBe(false);
    expect(policyAllows(1, s('bubble', { action: 'open', hero: 5, opener: 5 }))).toBe(false);
    expect(policyAllows(1, s('mid', { action: 'call', hero: 6, opener: 2 }))).toBe(false);
    expect(policyAllows(1, { ...s('bubble', { action: 'call', hero: 6, opener: 2 }), replay: {} })).toBe(true);
    expect(policyAllows(1, s('bubble', { action: 'call', hero: 6, opener: 2 }, { table: { stage: 'bubble', avg: 30, seats: [] } }))).toBe(true);
    expect(policyAllows(null, s('early', { action: 'call', hero: 6, opener: 2 }))).toBe(true);
  });
  it('Cấp 2–4: stage of the level, any node type; satellite bubble spots at Cấp 2–4', () => {
    expect(policyAllows(2, s('bubble', { action: 'call', hero: 6, opener: 2 }))).toBe(true);
    expect(policyAllows(2, s('mid', { action: 'open', hero: 5, opener: 5 }))).toBe(false);
    // QA DRILL-1 T-2: Cấp 3 keeps the final-table bubble (9 left at 8 seats), not the final table; Cấp 4 the reverse.
    expect(policyAllows(3, s('finalTable', { action: 'open', hero: 1, opener: 1 }, { settings: { playersLeft: 9 } }))).toBe(true);
    expect(policyAllows(3, s('finalTable', { action: 'open', hero: 1, opener: 1 }))).toBe(false);
    expect(policyAllows(4, s('finalTable', { action: 'open', hero: 1, opener: 1 }))).toBe(true);
    expect(policyAllows(4, s('finalTable', { action: 'open', hero: 1, opener: 1 }, { settings: { playersLeft: 9 } }))).toBe(false);
    expect(policyAllows(3, s('itm', { action: 'open', hero: 1, opener: 1 }))).toBe(true);
    expect(policyAllows(4, s('itm', { action: 'open', hero: 1, opener: 1 }))).toBe(false);
    expect(policyAllows(4, s('bubble', { action: 'open', hero: 1, opener: 1 }, { sat: 10 }))).toBe(true);
  });
  it('policy table: the gates and modes of the spec', () => {
    expect(LEVEL_POLICY[1].deal).toBe('clear');
    expect(LEVEL_POLICY[4].modes).toEqual({ rng: true, timebank: 10 });
  });
});

describe('persistence: mid records', () => {
  const c = cfg({ stage: 'mid', model: 'icm' });
  const sp = fieldSpot(gg, c, drillStageSettings(gg, c), rng(5));
  const score = { action: 'fold' as const, best: 'play' as const, evPlay: 1, evFold: 0.9, freqChosen: 0, lossBb: 0.5, stakeBb: 0.5, lossShare: 0.001, grade: 'mistake' as const };
  const rec: DrillRecord = drillRecord(sp, sp.candidates[0], 0, score, 'sess', new Date('2026-12-20T10:00:00Z'), { level: 1 });
  it('readRecord keeps a mid record; history and the session report list "Giữa giải (mid)"', () => {
    expect(rec.stage).toBe('mid');
    const back = readRecord(JSON.parse(JSON.stringify(rec)))!;
    expect(back).not.toBeNull();
    expect(historySummary([back]).byStage.map((g) => g.key)).toEqual(['mid']);
    expect(sessionReport([back]).byStage.map((g) => g.label)).toEqual(['Giữa giải (mid)']);
  });
  it('a mid field record (seats above 20bb) replays', () => {
    expect(rec.spot.stacks.some((v) => v > 20)).toBe(true);
    const it0 = replaySpot(gg, JSON.parse(JSON.stringify(rec)))!;
    expect(it0).not.toBeNull();
    expect(it0.spot.stage).toBe('mid');
    expect(it0.spot.game.stacks).toEqual(sp.game.stacks);
  });
});

describe('level stages: the final-table bubble needs a field larger than the table (review fix)', () => {
  it('a field no larger than the table drops the FT-bubble stage, so every Cấp 3 spot fits the level', () => {
    const small = withFieldSize(gg, 8);
    const c = cfg({ tableSize: 8 });
    expect(levelStages(c, 3, small).some((x) => x.ftBubble)).toBe(false);
    const rand = rng(7);
    for (let i = 0; i < 30; i++) {
      const sc = levelSpotConfig(c, 3, small, rand);
      const spot = fieldSpot(small, sc, drillStageSettings(small, sc), rand);
      expect(policyAllows(3, { spot, r: { node: spot.candidates[0], stacks: spot.game.stacks } })).toBe(true);
    }
    // A larger field keeps both stages.
    expect(levelStages(c, 3, gg).map((x) => x.stage)).toEqual(['itm', 'finalTable']);
  });
});
