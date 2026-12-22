// B-58 "Bàn của tôi": the push/fold node rule, degenerate nodes, the table plan, table spots, records and replays.
import { describe, expect, it } from 'vitest';
import { openShoveOk, pushFoldNodeOk, pushFoldSkip } from '../src/lib/drill';
import { isDegenerate, pickDrillNodes, StudyNode } from '../src/lib/study';

const open = (hero: number): StudyNode => ({ action: 'open', hero, opener: hero });
const call = (hero: number, opener: number): StudyNode => ({ action: 'call', hero, opener });

describe('pushFoldNodeOk (AC 4 open-rule fixture, call rule)', () => {
  const t = [15, 30, 20, 45, 12, 8]; // 6-max, action order UTG HJ CO BTN SB BB
  it('BTN 45bb with 12 / 8 behind: open allowed (BTN exception, eff 12)', () => {
    expect(pushFoldSkip(t, open(3))).toBeNull();
  });
  it('CO 20bb with the 45bb BTN behind: eff 20 > 12 → openDepth', () => {
    expect(pushFoldSkip(t, open(2))).toBe('openDepth');
  });
  it('the same table with the CO at 30bb: heroDeep', () => {
    expect(pushFoldSkip([15, 30, 30, 45, 12, 8], open(2))).toBe('heroDeep');
  });
  it('UTG 15bb: openDepth (eff 15 > 12)', () => {
    expect(pushFoldSkip(t, open(0))).toBe('openDepth');
  });
  it('an effective stack over 20bb excludes even the BTN / SB (heroDeep)', () => {
    expect(pushFoldSkip([10, 10, 10, 45, 30, 8], open(3))).toBe('heroDeep');
  });
  it('call nodes: the shover must be ≤ 20bb; the hero may be deeper', () => {
    expect(pushFoldNodeOk(t, call(3, 0))).toBe(true); // 45bb BTN vs a 15bb UTG
    expect(pushFoldSkip(t, call(5, 3))).toBe('deep'); // vs the 45bb BTN
    expect(pushFoldSkip(t, call(5, 1))).toBe('deep'); // vs the 30bb HJ
  });
  it('with every stack ≤ 20bb it agrees with openShoveOk (random drill unchanged)', () => {
    let seed = 1;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 2000; i++) {
      const n = [2, 6, 7, 8, 9][i % 5];
      const st = Array.from({ length: n }, () => 2 + Math.round(rand() * 36) / 2);
      for (let h = 0; h < n - 1; h++) expect(pushFoldNodeOk(st, open(h))).toBe(openShoveOk(st, h));
      for (let h = 1; h < n; h++) for (let k = 0; k < h; k++) expect(pushFoldNodeOk(st, call(h, k))).toBe(true);
    }
  });
});

describe('isDegenerate / pickDrillNodes(…, skipDegenerate)', () => {
  const rep = (f: number, mode: 'chipEV' | 'icm') => ({ rare: false, forced: false, freq: new Array<number>(169).fill(f), mode });
  const mixed = (mode: 'chipEV' | 'icm') => ({ ...rep(0, mode), freq: Array.from({ length: 169 }, (_, h) => (h < 20 ? 1 : 0)) });
  it('all-play is degenerate in both modes; all-fold only in chipEV', () => {
    expect(isDegenerate(rep(1, 'chipEV'))).toBe(true);
    expect(isDegenerate(rep(0.996, 'icm'))).toBe(true);
    expect(isDegenerate(rep(0, 'chipEV'))).toBe(true);
    expect(isDegenerate(rep(0.004, 'icm'))).toBe(false);
    expect(isDegenerate(mixed('chipEV'))).toBe(false);
    expect(isDegenerate({})).toBe(false);
  });
  it('an all-fold ICM report is kept, an all-fold chipEV report skipped (only with the flag)', () => {
    const nodes = [call(5, 0), call(5, 1), call(5, 2)];
    const chipFold = rep(0, 'chipEV'), icmFold = rep(0, 'icm'), allIn = rep(1, 'icm');
    const reps = [chipFold, allIn, icmFold];
    expect(pickDrillNodes(nodes, (n) => reps[n.opener], 3, true)).toEqual([icmFold]);
    expect(pickDrillNodes(nodes, (n) => reps[n.opener], 3)).toEqual(reps);
  });
});

// ---------------------------------------------------------------------------------------------
// Plan, spots, records, replays
// ---------------------------------------------------------------------------------------------
import { rng } from '../src/lib/cards';
import { defaultDrillConfig, DrillConfig, drillRecord, readRecord, scoreDecision } from '../src/lib/drill';
import { levelGroupOf, LEVEL_GROUPS, replayCounts, replaySpot, sessionReport } from '../src/lib/drillReport';
import { tablePlan } from '../src/lib/drillTable';
import { generateTableSpot } from '../src/lib/drillTableSpot';
import { positionLabels } from '../src/lib/pushfoldMulti';
import { solveMultiPushFold } from '../src/lib/pushfoldMulti';
import { STUDY_SOLVE, studyReport } from '../src/lib/study';
import { sitePreset, TournamentSettings, withStage } from '../src/lib/tournament';
import { m } from './helpers';

/** U-1 fixture: FT, 8-max, GG PKO; hero seat 4, button seat 2. */
const u1: TournamentSettings = {
  ...withStage(sitePreset('gg'), 'finalTable'), stacks: [45, 12, 28, 8, 60, 19, 33, 15], bounties: [3, 1, 2, 1, 5, 1.5, 2, 1], heroSeat: 4, buttonSeat: 2,
};
const tcfg = (patch: Partial<DrillConfig> = {}): DrillConfig => ({ ...defaultDrillConfig(u1), ...patch });
const labelOf = (plan: ReturnType<typeof tablePlan>, x: StudyNode) => `${x.action} ${positionLabels(plan.seats.length)[x.opener]}`;

describe('AC 1: config fields', () => {
  it('defaultDrillConfig: table with per-seat stacks (PKO on at every stage), random without; rotate off', () => {
    const d = defaultDrillConfig(u1);
    expect([d.source, d.rotate, d.pko]).toEqual(['table', false, true]);
    expect(defaultDrillConfig({ ...withStage(u1, 'early'), stacks: u1.stacks }).pko).toBe(true);
    const g = sitePreset('gg');
    expect([defaultDrillConfig(g).source, defaultDrillConfig(g).rotate]).toEqual(['random', false]);
    expect(defaultDrillConfig(withStage(g, 'early')).pko).toBe(false);
  });
});

describe('AC 3: U-1 plan', () => {
  it('turn 0: hero BB, calls vs UTG+1 / HJ / BTN, seats 5, 7, 1, 3 skipped as deep', () => {
    const p = tablePlan(u1, tcfg());
    expect(p.errors).toEqual([]);
    expect(positionLabels(8)[p.hero]).toBe('BB');
    expect(p.nodes.map((x) => labelOf(p, x))).toEqual(['call UTG+1', 'call HJ', 'call BTN']);
    expect(p.skipped.map((x) => [x.seat, x.reason])).toEqual([[5, 'deep'], [7, 'deep'], [1, 'deep'], [3, 'deep']]);
    expect(p.game!.stacks).toEqual([60, 19, 33, 15, 45, 12, 28, 8]);
    expect(p.game!.bounty!.units).toEqual([5, 1.5, 2, 1, 3, 1, 2, 1]);
    expect(p.game!.mode).toBe('icm');
    expect(p.game!.payouts!.length).toBe(8);
  });
  it('turn 1 with rotate: button s3, hero SB: open SB, calls vs s6, s8, s2', () => {
    const p = tablePlan(u1, tcfg({ rotate: true }), 1);
    expect(p.settings.buttonSeat).toBe(3);
    expect(positionLabels(8)[p.hero]).toBe('SB');
    expect(p.nodes.map((x) => (x.action === 'open' ? 'open' : p.seats[x.opener]))).toEqual(['open', 6, 8, 2]);
  });
  it('turn 2: hero BTN: open BTN (eff 8), calls vs s8 and s2', () => {
    const p = tablePlan(u1, tcfg({ rotate: true }), 2);
    expect(positionLabels(8)[p.hero]).toBe('BTN');
    expect(p.nodes.map((x) => (x.action === 'open' ? 'open' : p.seats[x.opener]))).toEqual(['open', 8, 2]);
  });
  it('without rotate, the turn does not move the button', () => {
    expect(tablePlan(u1, tcfg(), 3).settings.buttonSeat).toBe(2);
  });
});

describe('AC 2: plan errors', () => {
  it('no per-seat stacks', () => {
    expect(tablePlan(sitePreset('gg'), tcfg()).errors).toEqual(['Bàn của tôi cần stack từng ghế trong Thiết lập giải']);
  });
  it('a stack over 100bb', () => {
    const s = { ...u1, stacks: [45, 12, 28, 8, 160, 19, 33, 15] };
    expect(tablePlan(s, tcfg()).errors).toEqual(['Stack trên 100bb (ghế 5): push/fold không mô hình hoá được']);
  });
  it('no drillable node: the rotate hint only when rotation is off', () => {
    const deep = { ...u1, stacks: [45, 30, 28, 8, 60, 39, 33, 25] };
    expect(tablePlan(deep, tcfg()).errors[0]).toBe('Bàn này không có tình huống push/fold (người shove ≤ 20bb) cho ghế của bạn — thử bật Xoay button');
    expect(tablePlan(deep, tcfg({ rotate: true })).errors[0]).toBe('Bàn này không có tình huống push/fold (người shove ≤ 20bb) cho ghế của bạn');
  });
});

describe('AC 5: generateTableSpot', () => {
  it('deterministic with a seeded PRNG; shuffled plan nodes; table info, stage, labels, pool', () => {
    const a = generateTableSpot(u1, tcfg(), 0, rng(5));
    const b = generateTableSpot(u1, tcfg(), 0, rng(5));
    expect(a.candidates).toEqual(b.candidates);
    expect(new Set(a.candidates.map((x) => x.opener))).toEqual(new Set(tablePlan(u1, tcfg()).nodes.map((x) => x.opener)));
    expect(a.stage).toBe('finalTable');
    expect(a.labels).toEqual(positionLabels(8));
    expect(a.table).toEqual({ seats: [5, 6, 7, 8, 1, 2, 3, 4], stage: 'finalTable', avg: u1.avgStackBb });
    expect(a.pool).toBeGreaterThan(0);
  });
  it('throws a non-retry DrillSetupError on plan errors', () => {
    try {
      generateTableSpot(sitePreset('gg'), tcfg(), 0);
      expect.unreachable();
    } catch (e) {
      expect((e as Error).name).toBe('DrillSetupError');
      expect((e as { retry: boolean }).retry).toBe(false);
    }
  });
});

describe('AC 9–12: records and replays', () => {
  const spot = generateTableSpot(u1, tcfg(), 0, rng(3));
  const res = solveMultiPushFold(m, spot.game, STUDY_SOLVE);
  const node = spot.candidates[0];
  const r = studyReport(m, spot.game, res, node);
  const rec = drillRecord(spot, node, 0, scoreDecision(r, 0, 'fold'), 'sess', new Date('2026-12-10T00:00:00Z'), { hard: false, level: null });

  it('record: stage, level null, table keys; JSON < 1,000 bytes', () => {
    expect(rec.stage).toBe('finalTable');
    expect(rec.spot.level).toBeNull();
    expect(rec.spot.table).toEqual({ stage: 'finalTable', avg: u1.avgStackBb, seats: [5, 6, 7, 8, 1, 2, 3, 4] });
    expect(JSON.stringify(rec).length).toBeLessThan(1000);
    expect(readRecord(JSON.parse(JSON.stringify(rec)))).not.toBeNull();
  });
  it('a mid-stage table record is stored with stage mid (B-59: the DB check accepts it), table.stage mid', () => {
    const mid = { ...withStage(u1, 'mid'), stacks: u1.stacks, bounties: u1.bounties, heroSeat: 4, buttonSeat: 2 };
    const sp = generateTableSpot(mid, tcfg(), 0, rng(1));
    expect(sp.stage).toBe('mid');
    expect(sp.table!.stage).toBe('mid');
    expect(sp.game.mode).toBe('icm'); // B-59 AC 9: table mode at the mid stage solves with ICM
  });
  it('replay rebuild: the game deep-equals the original on unchanged settings; not changed; table kept', () => {
    const it0 = replaySpot(u1, JSON.parse(JSON.stringify(rec)))!;
    expect(it0).not.toBeNull();
    expect(it0.spot.game).toEqual(spot.game);
    expect(it0.changed).toBe(false);
    expect(it0.cache).toBe(true);
    expect(it0.spot.table).toEqual(spot.table);
    expect(it0.spot.settings.heroSeat).toBe(4);
    expect(it0.spot.settings.buttonSeat).toBe(2);
    expect(replayCounts(u1, [rec])).toEqual({ n: 1, changed: 0 });
  });
  it('replay rebuild also on another table rotation and heads-up', () => {
    const sp = generateTableSpot(u1, tcfg({ rotate: true }), 5, rng(2));
    const n0 = sp.candidates[0];
    const rr = studyReport(m, sp.game, solveMultiPushFold(m, sp.game, STUDY_SOLVE), n0);
    const rc = drillRecord(sp, n0, 0, scoreDecision(rr, 0, 'fold'), 's', new Date(), { level: null });
    expect(replaySpot(u1, rc)!.spot.game).toEqual(sp.game);
    const hu: TournamentSettings = { ...u1, stage: 'finalTable', stacks: [12, 9], bounties: [2, 3], heroSeat: 2, buttonSeat: 1, playersLeft: 2 };
    const sh = generateTableSpot(hu, tcfg(), 0, rng(4));
    const nh = sh.candidates[0];
    const rh = studyReport(m, sh.game, solveMultiPushFold(m, sh.game, STUDY_SOLVE), nh);
    const ch = drillRecord(sh, nh, 0, scoreDecision(rh, 0, 'fold'), 's', new Date(), { level: null });
    expect(replaySpot(hu, ch)!.spot.game).toEqual(sh.game);
  });
  it('validation: stacks in (0, 100], bounties > 0, malformed table → null (never throws)', () => {
    const mod = (patch: object) => ({ ...rec, spot: { ...rec.spot, ...patch } });
    expect(replaySpot(u1, mod({ stacks: [60, 19, 33, 15, 45, 12, 28, 100] }))).not.toBeNull();
    expect(replaySpot(u1, mod({ stacks: [60, 19, 33, 15, 45, 12, 28, 100.5] }))).toBeNull();
    expect(replaySpot(u1, mod({ bounties: [5, 1.5, 2, 1, 3, 1, 2, 0.5] }))).not.toBeNull();
    expect(replaySpot(u1, mod({ bounties: [5, 1.5, 2, 1, 3, 1, 2, 0] }))).toBeNull();
    for (const table of [
      { ...rec.spot.table, stage: 'late' }, { ...rec.spot.table, avg: 0 }, { ...rec.spot.table, avg: 1001 },
      { ...rec.spot.table, seats: [1, 2, 3, 4, 5, 6, 7, 7] }, { ...rec.spot.table, seats: [1, 2, 3] }, { ...rec.spot.table, seats: [0, 1, 2, 3, 4, 5, 6, 7] },
      null, 'x', { stage: 'finalTable' },
    ]) expect(replaySpot(u1, mod({ table }))).toBeNull();
  });
  it("levelGroupOf 'table'; LEVEL_GROUPS has Bàn của tôi after Tự chọn; not counted as custom", () => {
    expect(levelGroupOf(rec)).toBe('table');
    const keys = LEVEL_GROUPS.map((g) => g.key);
    expect(keys.indexOf('table')).toBe(keys.indexOf('custom') + 1);
    expect(LEVEL_GROUPS.find((g) => g.key === 'table')!.label).toBe('Bàn của tôi');
    const custom = { ...rec, spot: { ...rec.spot, table: undefined } };
    delete (custom.spot as { table?: unknown }).table;
    const rep = sessionReport([rec, custom]);
    expect(rep.byLevel.map((g) => [g.key, g.stats.n])).toEqual([['custom', 1], ['table', 1]]);
  });
});
