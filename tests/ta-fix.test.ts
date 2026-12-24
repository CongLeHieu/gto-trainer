// T-A fixer: regressions for the QA T-A findings (reviewer R-*, poker-critic P-*, performance F-*).
import { describe, expect, it } from 'vitest';
import { rng } from '../src/lib/cards';
import {
  defaultDrillConfig, DrillConfig, DrillGrade, drillRecord, DrillRecord, DrillScore, DrillSpot, generateSpot, hardClasses, heroDiffBb,
  pickDrillNodes as pickFromDrill, tourneyPrint,
} from '../src/lib/drill';
import {
  adaptStep, CLEAR_BB, clearClasses, dealForLevel, defaultLevelState, level1Dealable, levelBanner, levelConfig, levelConfigErrors, levelGate,
  levelDesc, levelLabel, LevelState, parseLevelState, WindowEntry,
} from '../src/lib/drillLevel';
import { replayGroups, replaySpot } from '../src/lib/drillReport';
import { HAND_CLASSES } from '../src/lib/hands';
import { evBand, pickDrillNodes, shownFreq } from '../src/lib/study';
import { deserializeSettings, serializeSettings, sitePreset, withEventType, withPayoutPreset } from '../src/lib/tournament';

const gg = sitePreset('gg');
const stars = sitePreset('stars');
const cfg = (patch: Partial<DrillConfig> = {}): DrillConfig => ({ ...defaultDrillConfig(gg), ...patch });
const idx = (l: string) => HAND_CLASSES.findIndex((h) => h.label === l);
const N = 169;
const NODE_ERR = 'Chọn ít nhất một loại tình huống';

describe('R-1: a config with no node type is rejected at every level', () => {
  const draft = cfg({ nodes: [] });
  it('Cấp 1 (which drills open shove anyway), Cấp 2 and Tự chọn all report it', () => {
    for (const l of [1, 2, null] as const) expect(levelConfigErrors(draft, l, gg), String(l)).toContain(NODE_ERR);
    // The promotion target would have failed: levelConfig(…, 2) keeps the empty node list.
    expect(levelConfig(draft, 2).nodes).toEqual([]);
  });
  it('a valid draft has no error at any level; errors are not duplicated', () => {
    for (const l of [1, 2, null] as const) expect(levelConfigErrors(cfg(), l, gg)).toEqual([]);
    expect(levelConfigErrors(draft, 2, gg).filter((e) => e === NODE_ERR)).toHaveLength(1);
  });
});

describe('P-1 / P-8: Cấp 2 gates on hard-dealt decisions; window entries keep `h`', () => {
  const e = (g: DrillGrade, h?: boolean): WindowEntry => ({ g, l: g === 'best' ? 0 : 1, s: 2, ...(h === undefined ? {} : { h }) });
  it('adaptStep stores h from the record', () => {
    const st: LevelState = { ...defaultLevelState(), level: 2 };
    const a = adaptStep(st, { grade: 'best', ev_loss_bb: 0, stake_bb: 1, spot: { level: 2, hard: true } });
    const b = adaptStep(a.state, { grade: 'best', ev_loss_bb: 0, stake_bb: 1, spot: { level: 2, hard: false } });
    expect(b.state.window.map((x) => x.h)).toEqual([true, false]);
  });
  it('levelGate at Cấp 2: ≥ 20 hard at ≥ 75% → up (for T-B), < 50% → down, fewer than 20 hard → nothing', () => {
    const hardRun = (good: number, n: number) => Array.from({ length: n }, (_, i) => e(i < good ? 'best' : 'mistake', true));
    expect(levelGate(2, hardRun(15, 20))).toBe('up');
    expect(levelGate(2, hardRun(14, 20))).toBeNull();
    expect(levelGate(2, hardRun(9, 20))).toBe('down');
    expect(levelGate(2, hardRun(0, 19))).toBeNull();
    // Non-hard entries never count at Cấp 2, legacy entries (no h) neither.
    expect(levelGate(2, [...hardRun(0, 10), ...Array.from({ length: 20 }, () => e('mistake'))])).toBeNull();
    // Cấp 1 still gates on every decision (promotion only).
    expect(levelGate(1, Array.from({ length: 30 }, () => e('best')))).toBe('up');
    expect(levelGate(1, Array.from({ length: 30 }, () => e('mistake')))).toBeNull();
  });
  it('parseLevelState: entries with and without h are kept (backward compatible); a non-boolean h → the default', () => {
    const w = [{ g: 'best', l: 0, s: 1 }, { g: 'mistake', l: 1, s: 2, h: true }, { g: 'best', l: 0, s: 1, h: false }];
    expect(parseLevelState(JSON.stringify({ v: 1, level: 2, auto: true, window: w })).window).toEqual(w);
    expect(parseLevelState(JSON.stringify({ v: 1, level: 2, auto: true, window: [{ g: 'best', l: 0, s: 1, h: 'yes' }] }))).toEqual(defaultLevelState());
  });
});

/** Synthetic node report: diff per class, solver frequency 1 / 0 by sign (0.5 at 0). */
function report(diff: (h: number) => number, freq?: (h: number) => number) {
  const diffBb = Array.from({ length: N }, (_, h) => diff(h));
  const f = diffBb.map((d, h) => (freq ? freq(h) : d > 0 ? 1 : d < 0 ? 0 : 0.5));
  return { diffBb, freq: f, band: f.map((x, h) => evBand(x, diffBb[h])), shown: f.map((x, h) => shownFreq(x, diffBb[h])), chipValue: 1, mode: 'chipEV' as const };
}

describe('P-2: Cấp 1 draws shove / fold 50/50, then a clear hand of that answer', () => {
  it('one clear fold class among many clear shoves is dealt about half the time', () => {
    const fold = idx('72o');
    const r = report((h) => (h === fold ? -3 : 3));
    const rand = rng(21);
    let folds = 0;
    for (let i = 0; i < 2000; i++) if (dealForLevel(r, 1, 0, rand).cls === fold) folds++;
    expect(Math.abs(folds / 2000 - 0.5)).toBeLessThan(0.04);
  });
  it('one side empty → always the other side', () => {
    const r = report(() => 3);
    const rand = rng(22);
    for (let i = 0; i < 300; i++) expect(r.freq[dealForLevel(r, 1, 0, rand).cls]).toBe(1);
  });
});

describe('P-3: Cấp 1 clear hands are ≥ 1bb from the line; the fallback never deals a hard hand', () => {
  it('a non-hard, always-played class 0.6bb from the line is not clear; 1bb is', () => {
    const a = idx('J5o'), b = idx('T7o');
    const r = report((h) => (h === a ? 0.6 : h === b ? 1 : 3));
    const clear = new Set(clearClasses(r));
    expect(CLEAR_BB).toBe(1);
    expect(clear.has(a)).toBe(false);
    expect(clear.has(b)).toBe(true);
    for (const h of clear) expect(Math.abs(heroDiffBb(r, h))).toBeGreaterThanOrEqual(1);
  });
  it('no clear class: deals the non-hard classes, both sides, never a hard one', () => {
    // Mixed frequencies everywhere (nothing clear); a band of near-line hands is hard.
    const near = new Set(['A2o', 'K9o', 'Q8o', 'J9o', 'T9o'].map(idx));
    const r = report((h) => (near.has(h) ? 0.2 : HAND_CLASSES[h].type === 'offsuit' ? -0.8 : 0.8), () => 0.5);
    expect(clearClasses(r)).toEqual([]);
    const hard = new Set(hardClasses(r));
    expect(hard.size).toBeGreaterThan(0);
    const rand = rng(23);
    let plays = 0;
    for (let i = 0; i < 1000; i++) {
      const d = dealForLevel(r, 1, 0, rand);
      expect(hard.has(d.cls)).toBe(false);
      expect(d.hard).toBe(false);
      if (r.diffBb[d.cls] > 0) plays++;
    }
    expect(Math.abs(plays / 1000 - 0.5)).toBeLessThan(0.06);
  });
  it('level1Dealable: a clear hand of both answers (DRILL-3 D-1; prepare skips such spots at Cấp 1)', () => {
    expect(level1Dealable(report((h) => (h % 2 ? 3 : -3)))).toBe(true);
    expect(level1Dealable(report(() => 3))).toBe(false);
    expect(level1Dealable(report(() => 0.1))).toBe(false);
  });
});

describe('P-6 / R-7: level copy from the node types and the target level', () => {
  it('Cấp 2 promises call spots only when they are enabled', () => {
    // QA T-B T-3: the select shows the name only; the description line (levelDesc) carries the node-type promise.
    expect(levelLabel(2)).toBe('Cấp 2 — Trung bình');
    expect(levelDesc(2, ['open', 'call'])).toBe('bubble (ICM), tay sát ngưỡng, cả open shove và gặp shove');
    expect(levelDesc(2, ['open'])).toBe('bubble (ICM), tay sát ngưỡng, chỉ open shove');
    expect(levelDesc(2, ['call'])).toBe('bubble (ICM), tay sát ngưỡng, chỉ gặp shove');
    expect(levelDesc(1, [])).toBe('giữa giải (ICM gần chipEV), open shove ở BTN / SB với 8–13bb, tay rõ ràng (mô hình push/fold)');
    expect(levelDesc(1, ['open', 'call'])).toBe('giữa giải (ICM gần chipEV), open shove ở BTN / SB với 8–13bb, tay rõ ràng (mô hình push/fold)');
    expect(levelBanner({ dir: 'up', to: 2 }, ['open', 'call'])).toBe('Lên Cấp 2 — Trung bình: sang bubble, tay sát ngưỡng hơn và có cả tình huống gặp shove.');
    expect(levelBanner({ dir: 'up', to: 2 }, ['open'])).toBe('Lên Cấp 2 — Trung bình: sang bubble, tay sát ngưỡng hơn.');
    expect(levelBanner({ dir: 'down', to: 1 }, ['open'])).toBe('Xuống Cấp 1 — Cơ bản: về giữa giải, luyện lại các tay rõ ràng trước đã.');
  });
});

const score = (grade: DrillGrade, lossBb: number): DrillScore => ({
  action: 'fold', best: 'play', evPlay: 0, evFold: 0, freqChosen: 0, lossBb, stakeBb: Math.max(lossBb, 1), lossShare: null, grade,
});
const rec = (sp: DrillSpot, hand: string, at = '2026-12-03T10:00:00Z'): DrillRecord =>
  drillRecord(sp, sp.candidates[0], idx(hand), score('blunder', 3), 's', new Date(at), { hard: false, level: 1 });

describe('P-4: tournament fingerprint in the record; the replay flags a changed structure', () => {
  const sp = generateSpot(gg, cfg({ tableSize: 8, stage: 'bubble', nodes: ['open'], pko: true }), rng(31));
  const r = rec(sp, 'AA');
  it('stored in the spot jsonb (small, within the 4000-byte check)', () => {
    expect(r.spot.tourney).toBe(tourneyPrint(sp.settings));
    expect(r.spot.tourney).toMatch(/^pko\|\d+\|[0-9a-f]{8}\|0\.5\/0\.5$/);
    expect(new TextEncoder().encode(JSON.stringify(r.spot)).length).toBeLessThan(4000);
  });
  it('a custom payout table reloaded from storage (8 significant digits) keeps its fingerprint', () => {
    // 0.1234564999 rounds to 123456 at 1e-6, but its stored form 0.1234565 to 123457.
    const custom = { ...gg, payoutPreset: 'custom' as const, payouts: [0.5, 0.3765435001, 0.1234564999] };
    const reloaded = deserializeSettings(JSON.stringify(serializeSettings(custom)))!;
    expect(reloaded.payouts).not.toEqual(custom.payouts);
    expect(tourneyPrint(reloaded)).toBe(tourneyPrint(custom));
  });
  it('unchanged settings → changed false; other payouts / event type / bounty share → true; no fingerprint → unknown', () => {
    expect(replaySpot(gg, r)?.changed).toBe(false);
    expect(replaySpot(withPayoutPreset(gg, 'winnerHeavy'), r)?.changed).toBe(true);
    expect(replaySpot(withEventType(gg, 'ko'), r)?.changed).toBe(true);
    expect(replaySpot({ ...gg, bounty: { ...gg.bounty!, share: 0.3 } }, r)?.changed).toBe(true);
    const old = { ...r, spot: { ...r.spot } };
    delete old.spot.tourney;
    expect(replaySpot(gg, old)).not.toBeNull();
    expect('changed' in replaySpot(gg, old)!).toBe(false);
  });
  it('chipEV non-PKO spot: unchanged settings → changed false', () => {
    const s2 = generateSpot(stars, { ...defaultDrillConfig(stars), tableSize: 9, stage: 'early', nodes: ['open'] }, rng(32));
    expect(replaySpot(stars, rec(s2, 'KK'))?.changed).toBe(false);
  });
});

describe('F-3: replay items grouped by game (one solve per group)', () => {
  it('items of one game are one group (in order); other games separate', () => {
    const sp = generateSpot(gg, cfg({ tableSize: 8, stage: 'early', nodes: ['open'] }), rng(41));
    const other = generateSpot(gg, cfg({ tableSize: 8, stage: 'early', nodes: ['open'] }), rng(42));
    // Three mistakes at different nodes of the same solved game (as an ICM solve deals 3 hands), one at another game.
    const at = (s: DrillSpot, k: number, hand: string) => drillRecord(s, s.candidates[k % s.candidates.length], idx(hand), score('blunder', 3), 's', new Date(), { level: 1 });
    const items = [at(sp, 0, 'AA'), at(other, 0, 'KK'), at(sp, 1, 'QQ'), at(sp, 2, 'JJ')].map((x) => replaySpot(gg, x)!);
    expect(items.every(Boolean)).toBe(true);
    const groups = replayGroups(items);
    expect(groups.map((g) => g.map((x) => HAND_CLASSES[x.cls].label))).toEqual([['AA', 'QQ', 'JJ'], ['KK']]);
    expect(replayGroups([])).toEqual([]);
  });
});

describe('F-1: pickDrillNodes lives in study.ts (the worker does not load drill.ts)', () => {
  it('drill.ts re-exports the same function', () => {
    expect(pickFromDrill).toBe(pickDrillNodes);
  });
});
