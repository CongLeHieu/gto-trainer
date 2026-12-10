// T-4: session report v1 and "Drill lại" replay spots (src/lib/drillReport.ts).
import { describe, expect, it } from 'vitest';
import { rng } from '../src/lib/cards';
import {
  defaultDrillConfig, DrillConfig, DrillGrade, drillRecord, DrillRecord, DrillScore, DrillSpot, drillStats, generateSpot, historySummary,
  parseLocalHistory, readRecord,
} from '../src/lib/drill';
import { depthBucket, levelGroupOf, replaySpot, sessionReport, UNKNOWN } from '../src/lib/drillReport';
import { HAND_CLASSES } from '../src/lib/hands';
import { withFieldSize, withEventType, sitePreset, withStage } from '../src/lib/tournament';

const gg = sitePreset('gg'); // PKO, 8-max, BB ante
const stars = sitePreset('stars'); // 9-max re-entry
const cfg = (patch: Partial<DrillConfig> = {}, base = gg): DrillConfig => ({ ...defaultDrillConfig(base), ...patch });
const idx = (l: string) => HAND_CLASSES.findIndex((h) => h.label === l);

const score = (grade: DrillGrade, lossBb: number, action: 'play' | 'fold' = 'fold', icm = false): DrillScore => ({
  action, best: action === 'fold' ? 'play' : 'fold', evPlay: 0, evFold: 0, freqChosen: 0, lossBb, stakeBb: Math.max(lossBb, 1),
  lossShare: icm ? lossBb / 1000 : null, grade,
});

let clock = Date.parse('2026-12-03T10:00:00Z');
/** A record of a generated spot (seeded) at its first candidate. */
function rec(sp: DrillSpot, hand: string, grade: DrillGrade, loss: number, opts: { level?: 1 | 2 | null; replay?: boolean; at?: number } = {}): DrillRecord {
  const at = new Date(opts.at ?? (clock += 60_000));
  return drillRecord(sp, sp.candidates[0], idx(hand), score(grade, loss, 'fold', sp.game.mode === 'icm'), 's1', at, { hard: false, level: opts.level, replay: opts.replay });
}

describe('sessionReport', () => {
  const sp1 = generateSpot(gg, cfg({ tableSize: 8, stage: 'early', nodes: ['open'] }), rng(1));
  const sp2 = generateSpot(gg, cfg({ tableSize: 6, stage: 'bubble', nodes: ['call'], pko: true }), rng(2));
  const recs = [
    rec(sp1, 'AA', 'blunder', 5, { level: 1 }), rec(sp1, 'KK', 'best', 0, { level: 1 }), rec(sp2, 'Q9o', 'mistake', 0.5, { level: 2 }),
    rec(sp2, 'Q9o', 'mistake', 0.7, { level: 2 }), rec(sp2, 'JTs', 'inaccuracy', 0.2, { level: null }), rec(sp1, '72o', 'correct', 0.01, { replay: true }),
  ];
  const old = { ...recs[1], spot: { ...recs[1].spot } };
  delete old.spot.level; // a B-6 record
  const all = [...recs, old];

  it('totals match drillStats; header: start, n, minutes', () => {
    const rep = sessionReport(all);
    // QA T-A P-5: the headline stats leave the "Drill lại" replays out; they have their own stats.
    const played = all.filter((r) => !r.spot.replay);
    expect(rep.stats).toEqual(drillStats(played));
    expect(rep.replay).toEqual(drillStats(all.filter((r) => r.spot.replay)));
    expect(sessionReport(played).replay).toBeNull();
    expect(rep.n).toBe(7);
    expect(rep.start).toBe(recs[0].created_at);
    expect(rep.minutes).toBe(5); // 6 decisions one minute apart
    expect(sessionReport([]).n).toBe(0);
    expect(sessionReport([]).minutes).toBe(0);
  });
  it('every breakdown sums to n (without replays, QA T-A P-5; by level with them); empty groups hidden', () => {
    const rep = sessionReport(all);
    for (const g of [rep.byStage, rep.byNode, rep.byPosition, rep.byDepth, rep.byLevel]) {
      expect(g.reduce((a, x) => a + x.stats.n, 0)).toBe(g === rep.byLevel ? 7 : 6);
      expect(g.every((x) => x.stats.n > 0)).toBe(true);
    }
    expect(rep.byStage.map((g) => g.key)).toEqual(['early', 'bubble']);
    expect(rep.byNode.map((g) => g.key)).toEqual(['open', 'call']);
  });
  it('per level: Cấp 1 / Cấp 2 / Tự chọn / Drill lại / Không rõ (old records)', () => {
    const rep = sessionReport(all);
    expect(rep.byLevel.map((g) => [g.label, g.stats.n])).toEqual([['Cấp 1', 2], ['Cấp 2', 2], ['Tự chọn', 1], ['Drill lại', 1], [UNKNOWN, 1]]);
    expect(levelGroupOf(old)).toBe('unknown');
  });
  it('invalid spots count in the totals and show under "Không rõ" in the position and stack tables', () => {
    const bad = { ...recs[0], spot: { ...recs[0].spot, n: 12 } };
    const bad2 = { ...recs[0], spot: 'nope' as unknown as DrillRecord['spot'] };
    const rep = sessionReport([...recs, bad, bad2]);
    expect(rep.n).toBe(8);
    expect(rep.byPosition.find((g) => g.key === UNKNOWN)?.stats.n).toBe(2);
    expect(rep.byDepth.find((g) => g.key === UNKNOWN)?.stats.n).toBe(2);
    expect(rep.byPosition.reduce((a, x) => a + x.stats.n, 0)).toBe(7); // 8 without the one replay (QA T-A P-5)
  });
  it('depth buckets are upper-inclusive', () => {
    expect([2, 7, 7.5, 10, 10.5, 15, 15.5, 20].map(depthBucket)).toEqual(['≤ 7bb', '≤ 7bb', '7–10bb', '7–10bb', '10–15bb', '10–15bb', '15–20bb', '15–20bb']);
    expect(depthBucket(NaN)).toBe(UNKNOWN);
  });
  it('worst mistakes: grade filter, EV lost desc then oldest first, dedupe by spot, cap', () => {
    const rep = sessionReport(all);
    // Q9o at the same spot twice → once, the worse (0.7). Best / Correct never listed.
    expect(rep.worst.map((r) => [r.hand, r.ev_loss_bb])).toEqual([['AA', 5], ['Q9o', 0.7], ['JTs', 0.2]]);
    const ties = [rec(sp1, 'A2o', 'mistake', 0.5, { at: 3e12 }), rec(sp1, 'A3o', 'mistake', 0.5, { at: 2e12 })];
    expect(sessionReport(ties).worst.map((r) => r.hand)).toEqual(['A3o', 'A2o']);
    const many = Array.from({ length: 25 }, (_, i) => rec(sp1, HAND_CLASSES[i].label, 'blunder', 1 + i));
    const w = sessionReport(many).worst;
    expect(w).toHaveLength(10);
    expect(w[0].ev_loss_bb).toBe(25);
    expect(sessionReport(many, 3).worst).toHaveLength(3);
  });
});

describe('replaySpot', () => {
  const roundTrip = (base: typeof gg, c: DrillConfig, seed: number, hand = '72o', current = base) => {
    const sp = generateSpot(base, c, rng(seed));
    const r = rec(sp, hand, 'blunder', 3, { level: 1 });
    const back = JSON.parse(JSON.stringify(r)) as DrillRecord; // as stored
    const item = replaySpot(current, back);
    expect(item).not.toBeNull();
    const g = item!.spot.game;
    expect(g.stacks).toEqual(sp.game.stacks);
    expect(g.bounty?.units).toEqual(sp.game.bounty?.units);
    expect(g.ante).toEqual(sp.game.ante);
    expect(g.mode).toBe(sp.game.mode);
    expect(item!.spot.candidates).toEqual([sp.candidates[0]]);
    expect(item!.spot.nodeType).toBe(sp.candidates[0].action);
    expect(item!.spot.stage).toBe(sp.stage);
    expect(item!.cls).toBe(idx(hand));
    expect(item!.hard).toBe(false);
    expect(item!.spot.settings.playersLeft).toBe(sp.settings.playersLeft);
    return { sp, item: item! };
  };
  it('round trip: 8-max PKO chipEV early (default)', () => {
    const { sp, item } = roundTrip(gg, cfg({ stage: 'early', tableSize: 8, model: 'chipEV', pko: true }), 3);
    expect(item.spot.game.bounty?.buyIn).toBeCloseTo(sp.game.bounty!.buyIn, 9);
  });
  it('round trip: 8-max chipEV without bounties, open and call nodes', () => {
    for (const nodes of [['open'], ['call']] as const) roundTrip(stars, cfg({ stage: 'early', tableSize: 8, nodes: [...nodes] }, stars), 4);
  });
  it('round trip: 9-max ICM PKO bubble (field model, payouts, players left)', () => {
    const { sp, item } = roundTrip(gg, cfg({ stage: 'bubble', tableSize: 9, pko: true, model: 'icm' }), 5, 'K9o');
    expect(item.spot.game.payouts).toEqual(sp.game.payouts);
    expect(item.spot.game.field).toEqual(sp.game.field);
  });
  it('round trip: short-handed 4-left SNG bubble rebuilds with n seats', () => {
    const sng = withFieldSize(withEventType(gg, 'sng'), 9);
    const sp = generateSpot(sng, cfg({ stage: 'bubble', tableSize: 9, model: 'icm', pko: false }), rng(1));
    expect(sp.game.stacks.length).toBeLessThan(9);
    const { item } = roundTrip(sng, cfg({ stage: 'bubble', tableSize: 9, model: 'icm', pko: false }), 1);
    expect(item.spot.game.stacks).toHaveLength(sp.game.stacks.length);
  });
  it('the recorded field size overrides a changed field size in the current settings', () => {
    const base = withFieldSize(gg, 1000);
    const c = cfg({ stage: 'bubble', tableSize: 8, pko: false, model: 'icm' });
    const { sp, item } = roundTrip(base, c, 6, 'A5s', withFieldSize(gg, 5000));
    expect(item.spot.settings.fieldSize).toBe(1000);
    expect(item.spot.game.payouts).toEqual(sp.game.payouts);
  });
  it('the recorded ante is used even when the settings changed it', () => {
    const sp = generateSpot(gg, cfg({ stage: 'early', tableSize: 8 }), rng(9));
    const r = rec(sp, 'AKo', 'mistake', 1);
    const item = replaySpot({ ...gg, ante: { type: 'classic', amount: 0.125 } }, r);
    expect(item!.spot.game.ante).toEqual(sp.game.ante);
  });
  it('invalid summaries → null', () => {
    const sp = generateSpot(gg, cfg({ stage: 'bubble', tableSize: 6, pko: true, nodes: ['call'] }), rng(2));
    const r = rec(sp, 'AKo', 'mistake', 1);
    const bad = (spot: Record<string, unknown>, extra: Partial<DrillRecord> = {}) => replaySpot(gg, { ...r, ...extra, spot: { ...r.spot, ...spot } as DrillRecord['spot'] });
    expect(bad({})).not.toBeNull();
    for (const s of [
      { n: 1 }, { n: 10 }, { n: 6.5 }, { stacks: r.spot.stacks.slice(1) }, { stacks: r.spot.stacks.map(() => 0) }, { stacks: r.spot.stacks.map(() => 101) }, // B-58: stacks in (0, 100]
      { stacks: r.spot.stacks.map(() => NaN) }, { hero: 6 }, { hero: -1 }, { opener: r.spot.hero + 1 }, { opener: r.spot.hero },
      { bounties: [1, 2] }, { bounties: 'x' }, { mode: 'cash' }, { ante: null }, { ante: { type: 'x', amount: 1 } }, { playersLeft: 3 }, { fieldSize: 'big' },
    ]) expect(bad(s)).toBeNull();
    expect(bad({}, { hand: 'XYz' })).toBeNull();
    expect(replaySpot(gg, { ...r, spot: null as unknown as DrillRecord['spot'] })).toBeNull();
  });
});

describe('records: regressions', () => {
  const sp = generateSpot(gg, cfg({ stage: 'early', tableSize: 8 }), rng(1));
  const base = drillRecord(sp, sp.candidates[0], idx('AA'), score('blunder', 4), 's1', new Date('2026-12-03T00:00:00Z'));
  it('readRecord accepts records with and without level / replay', () => {
    const withKeys = drillRecord(sp, sp.candidates[0], idx('AA'), score('blunder', 4), 's1', new Date(), { hard: true, level: 2, replay: true });
    expect(withKeys.spot.level).toBe(2);
    expect(withKeys.spot.replay).toBe(true);
    expect(base.spot).not.toHaveProperty('level');
    expect(base.spot).not.toHaveProperty('replay');
    expect(drillRecord(sp, sp.candidates[0], 0, score('best', 0), 's', new Date(), { level: null }).spot.level).toBeNull();
    for (const r of [base, withKeys]) expect(readRecord(JSON.parse(JSON.stringify(r)))).toEqual(r);
    expect(parseLocalHistory(JSON.stringify([base, withKeys]))).toHaveLength(2);
  });
  it('drillStats and historySummary are unchanged by the new keys', () => {
    const tagged = { ...base, spot: { ...base.spot, level: 1 as const, replay: true as const } };
    expect(drillStats([tagged])).toEqual(drillStats([base]));
    expect(historySummary([tagged])).toEqual(historySummary([base]));
  });
  it('withStage of the settings does not leak into a replay (stage comes from the record)', () => {
    const r = drillRecord(sp, sp.candidates[0], idx('AA'), score('blunder', 4), 's1');
    expect(replaySpot(withStage(gg, 'finalTable'), r)!.spot.stage).toBe('early');
  });
});
