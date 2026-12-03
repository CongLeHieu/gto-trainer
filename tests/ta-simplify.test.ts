// T-A simplify: regressions for the shared helpers and caches introduced by the cleanup (same behaviour as before).
import { describe, expect, it } from 'vitest';
import { rng } from '../src/lib/cards';
import {
  defaultDrillConfig, DrillConfig, DrillGrade, drillRecord, DrillRecord, DrillScore, DrillSpot, drillStats, generateSpot, groupBy, isGood,
  keyedStats, tourneyPrint,
} from '../src/lib/drill';
import { LEVEL_NAME, levelDesc, levelLabel, LEVELS, MAX_LEVEL } from '../src/lib/drillLevel';
import { LEVEL_GROUPS, levelGroupOf, positionOf, replayCounts, replaySpot } from '../src/lib/drillReport';
import { HAND_CLASSES } from '../src/lib/hands';
import {
  deserializeSettings, serializeSettings, sitePreset, storedPayout, withEventType, withFieldSize, withPayoutPreset,
} from '../src/lib/tournament';

const gg = sitePreset('gg');
const stars = sitePreset('stars');
const cfg = (patch: Partial<DrillConfig> = {}): DrillConfig => ({ ...defaultDrillConfig(gg), ...patch });
const idx = (l: string) => HAND_CLASSES.findIndex((h) => h.label === l);
const score = (grade: DrillGrade, lossBb: number): DrillScore => ({
  action: 'fold', best: 'play', evPlay: 0, evFold: 0, freqChosen: 0, lossBb, stakeBb: Math.max(lossBb, 1), lossShare: null, grade,
});
const rec = (sp: DrillSpot, hand: string, k = 0): DrillRecord =>
  drillRecord(sp, sp.candidates[k % sp.candidates.length], idx(hand), score('blunder', 3), 's', new Date('2026-12-03T10:00:00Z'), { hard: false, level: 1 });

describe('drillStats.hardGoodPct and isGood', () => {
  it('hardGoodPct = Best/Correct % of the hard-dealt decisions, 0 with none', () => {
    const row = (grade: DrillGrade, hard: boolean) => ({ grade, ev_loss_bb: 0, stake_bb: 1, ev_loss_icm: null, spot: { hard } });
    const s = drillStats([row('best', true), row('blunder', true), row('correct', true), row('mistake', true), row('best', false)]);
    expect([s.hardN, s.hardGood, s.hardGoodPct]).toEqual([4, 2, 50]);
    expect(drillStats([row('best', false)]).hardGoodPct).toBe(0);
    expect(drillStats([]).hardGoodPct).toBe(0);
  });
  it('isGood: Best and Correct only', () => {
    expect((['best', 'correct', 'inaccuracy', 'mistake', 'blunder'] as DrillGrade[]).map(isGood)).toEqual([true, true, false, false, false]);
  });
});

describe('groupBy / keyedStats', () => {
  it('groups in order of first element, elements in order; keyedStats keeps the group order and drops empty groups', () => {
    expect([...groupBy(['b1', 'a1', 'b2', 'c1', 'a2'], (x) => x[0])]).toEqual([['b', ['b1', 'b2']], ['a', ['a1', 'a2']], ['c', ['c1']]]);
    const row = (grade: DrillGrade, k: string) => ({ grade, ev_loss_bb: 0, stake_bb: 1, ev_loss_icm: null, k });
    const out = keyedStats([row('best', 'y'), row('blunder', 'x'), row('best', 'y')], [{ key: 'x', label: 'X' }, { key: 'z', label: 'Z' }, { key: 'y', label: 'Y' }], (r) => r.k);
    expect(out.map((g) => [g.key, g.label, g.stats.n])).toEqual([['x', 'X', 1], ['y', 'Y', 2]]);
  });
});

describe('level names and descriptions compose the labels', () => {
  it('levelLabel = name (desc); MAX_LEVEL is the last of LEVELS', () => {
    for (const l of LEVELS) for (const nodes of [['open'], ['call'], ['open', 'call'], []] as const) {
      expect(levelLabel(l, nodes)).toBe(`${LEVEL_NAME[l]} (${levelDesc(l, nodes)})`);
    }
    expect(levelDesc(2, [])).toBe('tay sát ngưỡng, theo loại tình huống đã chọn');
    expect(MAX_LEVEL).toBe(LEVELS[LEVELS.length - 1]);
  });
  it('report level groups come from LEVELS (a level never falls into "Không rõ")', () => {
    expect(LEVEL_GROUPS.map((g) => g.key)).toEqual([...LEVELS.map(String), 'custom', 'replay', 'unknown']);
    const r = rec(generateSpot(gg, cfg({ tableSize: 8, stage: 'early', nodes: ['open'] }), rng(5)), 'AA');
    for (const l of LEVELS) expect(levelGroupOf({ ...r, spot: { ...r.spot, level: l } })).toBe(String(l));
  });
});

describe('tourney fingerprint: shared rounding, memoised, unchanged values', () => {
  it('pinned fingerprints (computed before the cleanup)', () => {
    const cases: [ReturnType<typeof sitePreset>, string][] = [
      [gg, 'pko|150|e83f45d5|0.5/0.5'],
      [stars, 'reentry|150|e83f45d5|-'],
      [withEventType(gg, 'ko'), 'ko|150|e83f45d5|0.5/0'],
      [withPayoutPreset(gg, 'winnerHeavy'), 'pko|125|2f8e6537|0.5/0.5'],
      [withFieldSize(stars, 10000), 'reentry|1500|039447bc|-'],
      [withEventType(stars, 'satellite'), 'satellite|100|379c3a65|-'],
    ];
    for (const [s, print] of cases) {
      expect(tourneyPrint(s)).toBe(print);
      expect(tourneyPrint({ ...s })).toBe(print); // a copy (not memoised) hashes the same
    }
  });
  it('storedPayout is the stored custom-table rounding', () => {
    const custom = { ...gg, payoutPreset: 'custom' as const, payouts: [0.5, 0.3765435001, 0.1234564999] };
    expect(deserializeSettings(JSON.stringify(serializeSettings(custom)))!.payouts).toEqual(custom.payouts.map(storedPayout));
  });
});

describe('replayCounts (cheap pass) agrees with replaySpot', () => {
  const sp = generateSpot(gg, cfg({ tableSize: 8, stage: 'bubble', nodes: ['open'], pko: true }), rng(31));
  const chip = generateSpot(stars, { ...defaultDrillConfig(stars), tableSize: 9, stage: 'early', nodes: ['open'] }, rng(32));
  const good = [rec(sp, 'AA'), rec(sp, 'KK', 1), rec(chip, 'QQ')];
  const old = { ...good[0], spot: { ...good[0].spot } };
  delete old.spot.tourney;
  const bad = { ...good[1], hand: 'XX' };
  const records = [...good, old, bad];
  it('same n and changed count as building every spot, for several current settings', () => {
    for (const base of [gg, stars, withPayoutPreset(gg, 'winnerHeavy'), withEventType(gg, 'ko'), { ...gg, bounty: { ...gg.bounty!, share: 0.3 } }]) {
      const items = records.map((r) => replaySpot(base, r)).filter((x) => x !== null);
      expect(replayCounts(base, records)).toEqual({ n: items.length, changed: items.filter((x) => x.changed).length });
      expect(replayCounts(base, records)).toEqual(replayCounts(base, records)); // memoised per settings: same answer
    }
  });
  it('a malformed record is not counted, and its parsed spot is not shared with a corrected copy', () => {
    expect(replaySpot(gg, bad)).toBeNull();
    expect(positionOf({ ...bad, spot: { ...bad.spot, hero: bad.spot.n } })).toBe('Không rõ');
    expect(positionOf(bad)).not.toBe('Không rõ');
  });
});

describe('replay cache flag (C): from the record\'s stacks', () => {
  it('equal stacks → cached solve; random stacks → not cached', () => {
    const eq = generateSpot(gg, cfg({ tableSize: 8, stage: 'early', nodes: ['open'], stacks: 'equal' }), rng(7));
    const rnd = generateSpot(gg, cfg({ tableSize: 8, stage: 'early', nodes: ['open'], stacks: 'random' }), rng(8));
    expect(replaySpot(gg, rec(eq, 'AA'))!.cache).toBe(true);
    expect(replaySpot(gg, rec(rnd, 'AA'))!.cache).toBe(false);
  });
});
