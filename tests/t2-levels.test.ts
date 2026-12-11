// T-2: difficulty levels 1–2 and adaptive promotion / demotion (src/lib/drillLevel.ts).
import { describe, expect, it } from 'vitest';
import { rng } from '../src/lib/cards';
import { defaultDrillConfig, DrillGrade, generateSpot, hardClasses } from '../src/lib/drill';
import {
  adaptStep, clearClasses, DrillLevel, CLEAR_FREQ, dealForLevel, defaultLevelState, DEMOTE_MIN_N, LEVEL_WINDOW, LEVEL2_HARD_SHARE, LevelChange, levelConfig, levelKey,
  LevelState, MAX_LEVEL, parseLevelState, PROMOTE_MIN_N,
} from '../src/lib/drillLevel';
import { HAND_CLASSES } from '../src/lib/hands';
import { evBand, shownFreq } from '../src/lib/study';
import { sitePreset } from '../src/lib/tournament';

const N = 169;
const gg = sitePreset('gg');

/** Synthetic node report (as in drill.test.ts): pairs / suited play (+3bb), offsuit fold (−3bb), a few near the line. */
function fakeReport(diff: (h: number) => number) {
  const diffBb = Array.from({ length: N }, (_, h) => diff(h));
  const freq = diffBb.map((d) => (d > 0 ? 1 : d < 0 ? 0 : 0.5));
  return { diffBb, freq, band: freq.map((f, h) => evBand(f, diffBb[h])), shown: freq.map((f, h) => shownFreq(f, diffBb[h])), chipValue: 1, mode: 'chipEV' as const };
}
const label = (l: string) => HAND_CLASSES.findIndex((h) => h.label === l);
const near = new Set(['A2o', 'K9o', 'Q8o', 'J9o', 'T9o', '98o', '87o', '76o', '65o', 'A5o', 'K5o'].map(label));
const r = fakeReport((h) => (near.has(h) ? 0.2 : HAND_CLASSES[h].type === 'offsuit' ? -3 : 3));

describe('levelConfig', () => {
  const c = { ...defaultDrillConfig(gg), nodes: ['call' as const], hardShare: 0.3 };
  it('Tự chọn = identity; Cấp 1 = open shove only; Cấp 2 = the config nodes, hard share 0.8', () => {
    expect(levelConfig(c, null)).toBe(c);
    expect(levelConfig(c, 1).nodes).toEqual(['open']);
    expect(levelConfig(c, 2).nodes).toEqual(['call']);
    expect(levelConfig(c, 2).hardShare).toBe(LEVEL2_HARD_SHARE);
    // Everything else stays as configured.
    for (const l of [1, 2] as const) {
      const x = levelConfig(c, l);
      expect([x.stage, x.tableSize, x.minBb, x.maxBb, x.stacks, x.pko, x.model]).toEqual([c.stage, c.tableSize, c.minBb, c.maxBb, c.stacks, c.pko, c.model]);
    }
    expect(c.nodes).toEqual(['call']); // not mutated
  });
  it('AC 1: with no stored state the first spot is an open shove at Cấp 1', () => {
    const st = parseLevelState(null);
    expect(st).toEqual({ v: 1, level: 1, auto: true, window: [] });
    for (let seed = 1; seed <= 20; seed++) expect(generateSpot(gg, levelConfig(defaultDrillConfig(gg), st.level), rng(seed)).nodeType).toBe('open');
  });
});

describe('dealing per level', () => {
  const hard = new Set(hardClasses(r));
  it('clearClasses ∩ hardClasses = ∅, and clear = solver frequency ≤ 2% or ≥ 98%', () => {
    const clear = clearClasses(r);
    expect(clear.length).toBeGreaterThan(0);
    for (const h of clear) {
      expect(hard.has(h)).toBe(false);
      expect(r.freq[h] <= CLEAR_FREQ || r.freq[h] >= 1 - CLEAR_FREQ).toBe(true);
    }
    // Mixed frequencies are never clear, even far from the line.
    const mixed = { ...r, freq: r.freq.map(() => 0.5) };
    expect(clearClasses(mixed)).toEqual([]);
  });
  it('AC 1: 200 seeded Cấp 1 deals never deal a hard class, never flagged hard', () => {
    const rand = rng(7);
    for (let i = 0; i < 200; i++) {
      const d = dealForLevel(r, 1, 0.6, rand);
      expect(hard.has(d.cls)).toBe(false);
      expect(d.hard).toBe(false);
      expect(d.cards[0]).not.toBe(d.cards[1]);
    }
  });
  it('Cấp 1 without any clear class: any non-hard class (QA T-A P-3: never a hard hand)', () => {
    const mixed = { ...r, freq: r.freq.map(() => 0.5) };
    const seen = new Set<number>();
    const rand = rng(3);
    for (let i = 0; i < 400; i++) seen.add(dealForLevel(mixed, 1, 0, rand).cls);
    expect(seen.size).toBeGreaterThan(100);
  });
  it('AC 2: Cấp 2 deals from the hard classes with frequency 0.8 ± 0.05 over 2,000 seeded deals', () => {
    const rand = rng(11);
    let drawn = 0, inHard = 0;
    for (let i = 0; i < 2000; i++) {
      const d = dealForLevel(r, 2, 0.1, rand); // the config's share is ignored at Cấp 2
      if (d.hard) drawn++;
      if (hard.has(d.cls)) inHard++;
    }
    expect(Math.abs(drawn / 2000 - 0.8)).toBeLessThanOrEqual(0.05);
    const hardCombos = [...hard].reduce((a, h) => a + HAND_CLASSES[h].combos.length, 0) / 1326;
    expect(Math.abs(inHard / 2000 - (0.8 + 0.2 * hardCombos))).toBeLessThanOrEqual(0.05);
  });
  it('Tự chọn uses the config share', () => {
    const rand = rng(5);
    let drawn = 0;
    for (let i = 0; i < 2000; i++) if (dealForLevel(r, null, 0.3, rand).hard) drawn++;
    expect(Math.abs(drawn / 2000 - 0.3)).toBeLessThanOrEqual(0.05);
  });
  it('AC 2: Cấp 2 offers call spots when enabled', () => {
    const c = levelConfig({ ...defaultDrillConfig(gg), nodes: ['open', 'call'] }, 2);
    const types = new Set(Array.from({ length: 40 }, (_, i) => generateSpot(gg, c, rng(i + 1)).nodeType));
    expect(types).toEqual(new Set(['open', 'call']));
  });
});

describe('adaptStep (AC 3)', () => {
  // Cấp 2 answers are hard-dealt unless said otherwise (QA T-A P-1: Cấp 2 gates on the hard-dealt decisions).
  const rec = (grade: DrillGrade, level: DrillLevel | null | undefined, extra: { replay?: true; loss?: number; stake?: number; hard?: boolean } = {}) => ({
    grade, ev_loss_bb: extra.loss ?? (grade === 'best' ? 0 : 1), stake_bb: extra.stake ?? 2,
    spot: { level, hard: extra.hard ?? level === 2, ...(extra.replay ? { replay: extra.replay } : {}) },
  });
  /** Feeds answers; returns the state and the 1-based answer index of each change. */
  const feed = (st: LevelState, grades: DrillGrade[], level = st.level) => {
    const changes: [number, string][] = [];
    for (const [i, g] of grades.entries()) {
      const x = adaptStep(st, rec(g, st.level ?? level));
      st = x.state;
      if (x.change) changes.push([i + 1, x.change.dir]);
    }
    return { st, changes };
  };
  /** n answers with `good` Best/Correct in every 10 (best = 0 loss; the rest lose 1bb of 2bb at stake → accuracy). */
  const pattern = (n: number, goodPer10: number): DrillGrade[] => Array.from({ length: n }, (_, i) => (i % 10 < goodPer10 ? 'best' : 'mistake'));

  it('30 answers at 90% Best/Correct and accuracy ≥ 90 promote 1 → 2 on the 30th, not the 29th', () => {
    // 9 best + 1 mistake per 10: loss 3bb / stake 60bb → accuracy 95.
    const st0 = { ...defaultLevelState() };
    const a = feed(st0, pattern(29, 9));
    expect(a.changes).toEqual([]);
    expect(a.st.window).toHaveLength(29);
    const b = adaptStep(a.st, rec('best', 1));
    expect(b.change).toEqual({ dir: 'up', to: 2 });
    expect(b.state.level).toBe(2);
    expect(b.state.window).toEqual([]); // cleared after a change
    expect(PROMOTE_MIN_N).toBe(30);
  });
  it('20 hard answers at 45% demote 2 → 1, but 19 do not (QA T-A P-1 / P-8: n ≥ 20 hard decisions, Best/Correct < 50%)', () => {
    const st0: LevelState = { ...defaultLevelState(), level: 2 };
    const bad = Array.from({ length: 19 }, (_, i): DrillGrade => (i % 20 < 9 ? 'best' : 'mistake')); // 9 / 19
    const a = feed(st0, bad);
    expect(a.changes).toEqual([]);
    expect(a.st.level).toBe(2);
    const b = adaptStep(a.st, rec('mistake', 2)); // 9 / 20 = 45%
    expect([b.change, b.state.level, b.state.window.length]).toEqual([{ dir: 'down', to: 1 }, 1, 0]);
    expect(DEMOTE_MIN_N).toBe(20);
  });
  it('Cấp 2: only hard-dealt answers gate; EV accuracy is not used (QA T-A P-1)', () => {
    // 30 non-hard blunders: in the window (progress line), but no hard decision → no demotion.
    const st0: LevelState = { ...defaultLevelState(), level: 2 };
    let st = st0, change = null as LevelChange;
    for (let i = 0; i < 30; i++) ({ state: st, change } = adaptStep(st, rec('blunder', 2, { hard: false, loss: 2, stake: 2 })));
    expect([change, st.level, st.window.length]).toEqual([null, 2, 30]);
    // Hard answers all Best/Correct but with big non-hard losses around them: accuracy far below 60, no demotion.
    st = st0;
    for (let i = 0; i < 40; i++) {
      const hard = i % 2 === 0;
      ({ state: st, change } = adaptStep(st, rec(hard ? 'correct' : 'blunder', 2, { hard, loss: hard ? 0 : 5, stake: 5 })));
      expect(change).toBeNull();
    }
    expect(st.level).toBe(2);
    // Hard answers wrong: demoted once 20 hard ones are in the window, whatever the stakes.
    st = st0;
    let at = 0;
    for (let i = 0; i < 40 && !at; i++) {
      const hard = i % 3 !== 2;
      ({ state: st, change } = adaptStep(st, rec(hard ? 'inaccuracy' : 'best', 2, { hard, loss: hard ? 0.05 : 0, stake: hard ? 0.1 : 10 })));
      if (change) at = i + 1;
    }
    expect(at).toBe(29); // the 20th hard answer (2 of every 3)
  });
  it('Cấp 1 never demotes; the max level never promotes', () => {
    const a = feed(defaultLevelState(), pattern(60, 0));
    expect(a.changes).toEqual([]);
    expect(a.st.level).toBe(1);
    expect(a.st.window).toHaveLength(LEVEL_WINDOW);
    const b = feed({ ...defaultLevelState(), level: MAX_LEVEL }, pattern(60, 10));
    expect(b.changes).toEqual([]);
    expect(b.st.level).toBe(MAX_LEVEL);
  });
  it('auto off never changes the level, but the window still updates', () => {
    const a = feed({ ...defaultLevelState(), auto: false }, pattern(40, 10));
    expect(a.changes).toEqual([]);
    expect(a.st.window).toHaveLength(LEVEL_WINDOW);
    const b = feed({ ...defaultLevelState(), level: 2, auto: false }, pattern(40, 0));
    expect(b.st.level).toBe(2);
  });
  it('replay, Tự chọn and other-level answers are ignored', () => {
    const st = defaultLevelState();
    expect(adaptStep(st, rec('best', 1, { replay: true })).state).toBe(st);
    expect(adaptStep(st, rec('best', null)).state).toBe(st);
    expect(adaptStep(st, rec('best', undefined)).state).toBe(st);
    expect(adaptStep(st, rec('best', 2)).state).toBe(st); // dealt at Cấp 2, level changed manually since
    const custom: LevelState = { ...st, level: null };
    expect(adaptStep(custom, rec('best', null)).state).toBe(custom);
  });
  it('the next change needs a fresh window (hysteresis)', () => {
    const up = feed(defaultLevelState(), pattern(30, 10));
    expect(up.changes).toEqual([[30, 'up']]);
    // At Cấp 2 straight after the promotion: 19 bad hard answers do not demote yet.
    const after = feed(up.st, pattern(19, 0));
    expect(after.changes).toEqual([]);
  });
});

describe('parseLevelState (AC 4)', () => {
  const ok = { v: 1, level: 2, auto: false, window: [{ g: 'best', l: 0, s: 1.5 }] };
  it('a valid state round-trips', () => {
    expect(parseLevelState(JSON.stringify(ok))).toEqual(ok);
    expect(parseLevelState(JSON.stringify({ ...ok, level: null }))).toEqual({ ...ok, level: null });
  });
  it('garbage, wrong version, level 0, NaN / negative numbers, bad grades → the default (no throw); level 5 is clamped (QA T-B R-2)', () => {
    const d = defaultLevelState();
    expect(parseLevelState(JSON.stringify({ ...ok, level: 5 }))).toEqual({ ...ok, level: 4, window: [] });
    for (const raw of [
      '{{', 'null', '[]', '5', '"x"', JSON.stringify({ ...ok, v: 2 }), JSON.stringify({ ...ok, level: 0 }),
      JSON.stringify({ ...ok, level: '1' }), JSON.stringify({ ...ok, auto: 'yes' }), JSON.stringify({ ...ok, window: {} }),
      JSON.stringify({ ...ok, window: [{ g: 'best', l: -1, s: 1 }] }), JSON.stringify({ ...ok, window: [{ g: 'perfect', l: 0, s: 1 }] }),
      JSON.stringify({ ...ok, window: [{ g: 'best', l: 0, s: 1e400 }] }), '{"v":1,"level":1,"auto":true,"window":[{"g":"best","l":NaN,"s":1}]}',
      JSON.stringify({ ...ok, window: [null] }),
    ]) expect(parseLevelState(raw)).toEqual(d);
    expect(parseLevelState(null)).toEqual(d);
    expect(parseLevelState('')).toEqual(d);
  });
  it('the window is trimmed to its last 30 entries; extra keys dropped', () => {
    const window = Array.from({ length: 45 }, (_, i) => ({ g: 'mistake', l: i, s: 50, x: 1 }));
    const st = parseLevelState(JSON.stringify({ ...ok, window }));
    expect(st.window).toHaveLength(LEVEL_WINDOW);
    expect(st.window[0]).toEqual({ g: 'mistake', l: 15, s: 50 });
  });
  it('separate keys for signed out and each user', () => {
    expect(levelKey(undefined)).toBe('gto.drillLevel:anon');
    expect(levelKey('u1')).toBe('gto.drillLevel:u1');
    expect(levelKey('u1')).not.toBe(levelKey('u2'));
  });
});
