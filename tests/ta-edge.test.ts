// T-A tester edge cases (T-2 levels, T-4 session report / replay) not covered by t2-levels / t4-report.
import { describe, expect, it } from 'vitest';
import { rng } from '../src/lib/cards';
import {
  defaultDrillConfig, DrillConfig, DrillGrade, drillRecord, DrillRecord, DrillScore, DrillSpot, generateSpot, MAX_BB, MIN_BB,
} from '../src/lib/drill';
import {
  adaptStep, clearClasses, dealForLevel, defaultLevelState, LEVEL_WINDOW, levelConfig, LevelState, parseLevelState,
} from '../src/lib/drillLevel';
import { levelGroupOf, positionOf, replaySpot, sessionReport, UNKNOWN } from '../src/lib/drillReport';
import { HAND_CLASSES } from '../src/lib/hands';
import { evBand, shownFreq } from '../src/lib/study';
import { sitePreset } from '../src/lib/tournament';
import { MAX_STACK_BB } from '../src/lib/pushfoldMulti';

const gg = sitePreset('gg');
const cfg = (patch: Partial<DrillConfig> = {}): DrillConfig => ({ ...defaultDrillConfig(gg), ...patch });
const idx = (l: string) => HAND_CLASSES.findIndex((h) => h.label === l);
const score = (grade: DrillGrade, lossBb: number): DrillScore => ({
  action: 'fold', best: 'play', evPlay: 0, evFold: 0, freqChosen: 0, lossBb, stakeBb: Math.max(lossBb, 1), lossShare: null, grade,
});
const rec = (sp: DrillSpot, hand: string, grade: DrillGrade, loss: number, at: string, opts: { level?: 1 | 2 | null; replay?: boolean } = {}): DrillRecord =>
  drillRecord(sp, sp.candidates[0], idx(hand), score(grade, loss), 's', new Date(at), { hard: false, ...opts });
const spOpen = generateSpot(gg, cfg({ tableSize: 8, stage: 'early', nodes: ['open'] }), rng(11));
const spCall = generateSpot(gg, cfg({ tableSize: 6, stage: 'bubble', nodes: ['call'] }), rng(12));

describe('sessionReport edge cases', () => {
  it('Postgres timestamptz strings (+00:00, trimmed microseconds) give the right start, end and minutes', () => {
    const a = { ...rec(spOpen, 'AA', 'blunder', 3, '2026-12-03T10:00:00Z'), created_at: '2026-12-03T10:00:00+00:00' };
    const b = { ...rec(spOpen, 'KK', 'best', 0, '2026-12-03T10:00:00Z'), created_at: '2026-12-03T10:00:00.5+00:00' };
    const c = { ...rec(spOpen, 'QQ', 'best', 0, '2026-12-03T10:00:00Z'), created_at: '2026-12-03T10:12:29.123456+00:00' };
    const rep = sessionReport([c, b, a]);
    expect(rep.start).toBe(a.created_at);
    expect(rep.end).toBe(c.created_at);
    expect(rep.minutes).toBe(12);
  });
  it('an unparseable created_at never yields NaN minutes', () => {
    const r = { ...rec(spOpen, 'AA', 'best', 0, '2026-12-03T10:00:00Z'), created_at: 'garbage' };
    const rep = sessionReport([r, rec(spOpen, 'KK', 'best', 0, '2026-12-03T10:30:00Z')]);
    expect(Number.isFinite(rep.minutes)).toBe(true);
  });
  it('one decision: 0 minutes, every breakdown has one group of 1', () => {
    const rep = sessionReport([rec(spOpen, 'AA', 'mistake', 0.5, '2026-12-03T10:00:00Z', { level: 1 })]);
    expect(rep.minutes).toBe(0);
    for (const g of [rep.byStage, rep.byNode, rep.byPosition, rep.byDepth, rep.byLevel]) expect(g.map((x) => x.stats.n)).toEqual([1]);
    expect(rep.worst).toHaveLength(1);
  });
  it('worstN = 0 lists nothing; Best/Correct with a positive EV loss are never listed', () => {
    const rs = [rec(spOpen, 'AA', 'blunder', 3, '2026-12-03T10:00:00Z'), rec(spOpen, 'A5o', 'correct', 0.04, '2026-12-03T10:01:00Z')];
    expect(sessionReport(rs, 0).worst).toEqual([]);
    expect(sessionReport(rs).worst.map((r) => r.hand)).toEqual(['AA']);
  });
  it('dedupe: same spot and loss keeps the oldest; different node / bounties are different spots', () => {
    const old = rec(spOpen, 'AA', 'blunder', 3, '2026-12-03T10:00:00Z');
    const dup = rec(spOpen, 'AA', 'blunder', 3, '2026-12-03T10:05:00Z');
    const otherBounty = { ...dup, created_at: '2026-12-03T10:06:00Z', spot: { ...dup.spot, bounties: dup.spot.stacks.map(() => 2) } };
    const w = sessionReport([dup, otherBounty, old]).worst;
    expect(w).toHaveLength(2);
    expect(w[0]).toBe(old);
  });
  it('open from the BB (hero = n − 1) or a call with opener = hero is "Không rõ" (invalid spot)', () => {
    const r = rec(spOpen, 'AA', 'best', 0, '2026-12-03T10:00:00Z');
    const n = r.spot.n;
    expect(positionOf({ ...r, spot: { ...r.spot, hero: n - 1, opener: n - 1 } })).toBe(UNKNOWN);
    const c = rec(spCall, 'AA', 'best', 0, '2026-12-03T10:00:00Z');
    expect(positionOf({ ...c, spot: { ...c.spot, opener: c.spot.hero } })).toBe(UNKNOWN);
    expect(positionOf(c)).not.toBe(UNKNOWN);
  });
  it('level group: replay wins over a level; an unknown level value is "unknown"', () => {
    const r = rec(spOpen, 'AA', 'best', 0, '2026-12-03T10:00:00Z');
    expect(levelGroupOf({ ...r, spot: { ...r.spot, level: 1, replay: true } })).toBe('replay');
    expect(levelGroupOf({ ...r, spot: { ...r.spot, level: 5 as unknown as 1 } })).toBe('unknown');
    expect(levelGroupOf({ ...r, spot: { ...r.spot, level: '1' as unknown as 1 } })).toBe('unknown');
  });
});

describe('replaySpot edge cases', () => {
  const base = rec(spOpen, '72o', 'blunder', 3, '2026-12-03T10:00:00Z');
  const withSpot = (spot: Record<string, unknown>) => ({ ...base, spot: { ...base.spot, ...spot } as DrillRecord['spot'] });
  it('stacks exactly MIN_BB / MAX_BB are accepted', () => {
    const n = base.spot.n;
    const stacks = Array.from({ length: n }, (_, i) => (i % 2 ? MIN_BB : MAX_BB));
    const item = replaySpot(gg, withSpot({ stacks }));
    expect(item).not.toBeNull();
    expect(item!.spot.game.stacks).toEqual(stacks);
  });
  it('heads-up (n = 2) rebuilds on a 2-seat table; 3 seats rebuild with 3 seats', () => {
    for (const [n, hero] of [[2, 0], [3, 0], [3, 1], [5, 2]] as const) {
      const stacks = Array.from({ length: n }, (_, i) => 6 + i);
      const bounties = base.spot.bounties ? stacks.map(() => 1) : undefined;
      const item = replaySpot(gg, withSpot({ n, stacks, hero, opener: hero, bounties, playersLeft: n }));
      expect(item, `n=${n} hero=${hero}`).not.toBeNull();
      expect(item!.spot.game.stacks).toEqual(stacks);
      expect(item!.spot.labels).toHaveLength(n);
      expect(item!.spot.candidates).toEqual([{ action: 'open', hero, opener: hero }]);
    }
  });
  it('a replay of a replay rebuilds the same spot (idempotent)', () => {
    const a = replaySpot(gg, JSON.parse(JSON.stringify(base)))!;
    const again = drillRecord(a.spot, a.spot.candidates[0], a.cls, score('mistake', 1), 's', new Date('2026-12-03T11:00:00Z'), { hard: false, replay: true });
    const b = replaySpot(gg, JSON.parse(JSON.stringify(again)))!;
    expect(b.spot.game.stacks).toEqual(a.spot.game.stacks);
    expect(b.spot.game.ante).toEqual(a.spot.game.ante);
    expect(b.spot.game.bounty?.units).toEqual(a.spot.game.bounty?.units);
    expect(b.spot.settings.playersLeft).toBe(a.spot.settings.playersLeft);
    expect(b.spot.settings.fieldSize).toBe(a.spot.settings.fieldSize);
    expect(b.cls).toBe(a.cls);
  });
  it('hard flag: copied when recorded, absent otherwise', () => {
    expect(replaySpot(gg, withSpot({ hard: true }))!.hard).toBe(true);
    const noHard = withSpot({});
    delete (noHard.spot as { hard?: boolean }).hard;
    expect(replaySpot(gg, noHard)!.hard).toBeUndefined();
  });
  it('more invalid summaries → null (no throw)', () => {
    const n = base.spot.n;
    for (const s of [
      { stacks: base.spot.stacks.map(String) }, { stacks: [...base.spot.stacks.slice(1), 0] }, { stacks: [...base.spot.stacks.slice(1), MAX_STACK_BB + 0.01] }, // B-58: (0, MAX_STACK_BB]
      { bounties: Array(n).fill(0) }, { bounties: Array(n).fill(Infinity) }, { fieldSize: 0 }, { fieldSize: 1e9 }, { playersLeft: 1 },
      { playersLeft: base.spot.fieldSize + 1 }, { ante: { type: 'bb', amount: -1 } }, { ante: { type: 'bb', amount: NaN } }, { hero: 1.5, opener: 1.5 },
    ]) expect(() => replaySpot(gg, withSpot(s))).not.toThrow(), expect(replaySpot(gg, withSpot(s)), JSON.stringify(s)).toBeNull();
    expect(replaySpot(gg, { ...base, stage: 'cash' as unknown as DrillRecord['stage'] })).toBeNull();
  });
});

describe('levels edge cases', () => {
  const N = 169;
  const report = (freq: (h: number) => number, diff: (h: number) => number) => {
    const diffBb = Array.from({ length: N }, (_, h) => diff(h));
    const f = Array.from({ length: N }, (_, h) => freq(h));
    return { diffBb, freq: f, band: f.map((x, h) => evBand(x, diffBb[h])), shown: f.map((x, h) => shownFreq(x, diffBb[h])), chipValue: 1, mode: 'chipEV' as const };
  };
  it('clearClasses: frequency 0.02 / 0.98 included, just inside excluded, NaN excluded', () => {
    const fs = [0.02, 0.98, 0.0201, 0.9799, NaN];
    const r = report((h) => (h < fs.length ? fs[h] : 1), () => 5);
    const c = new Set(clearClasses(r));
    expect([0, 1, 2, 3, 4].map((h) => c.has(h))).toEqual([true, true, false, false, false]);
  });
  it('Cấp 1 dealing is combo-weighted over the clear classes (AA 6 combos : AKo 12 combos)', () => {
    const clear = new Set([idx('AA'), idx('AKo')]);
    const r = report((h) => (clear.has(h) ? 1 : 0.5), (h) => (clear.has(h) ? 5 : 0));
    expect(new Set(clearClasses(r))).toEqual(clear);
    const rand = rng(5);
    let aa = 0, ako = 0;
    for (let i = 0; i < 3000; i++) {
      const d = dealForLevel(r, 1, 0, rand);
      if (d.cls === idx('AA')) aa++; else if (d.cls === idx('AKo')) ako++;
    }
    expect(aa + ako).toBe(3000);
    expect(ako / aa).toBeGreaterThan(1.75);
    expect(ako / aa).toBeLessThan(2.25);
  });
  it('levelConfig never mutates the config; Cấp 2 keeps a call-only config', () => {
    const c = cfg({ nodes: ['call'], hardShare: 0.3 });
    const copy = JSON.parse(JSON.stringify(c));
    expect(levelConfig(c, 2).nodes).toEqual(['call']);
    expect(levelConfig(c, 1).nodes).toEqual(['open']);
    expect(c).toEqual(copy);
  });

  const r = (grade: DrillGrade, level: unknown, loss = grade === 'best' ? 0 : 1, stake = 2, replay?: unknown) =>
    ({ grade, ev_loss_bb: loss, stake_bb: stake, spot: { level, replay } });
  it('adaptStep does not mutate the input state', () => {
    const st: LevelState = { v: 1, level: 1, auto: true, window: [] };
    const snap = JSON.stringify(st);
    adaptStep(st, r('best', 1));
    expect(JSON.stringify(st)).toBe(snap);
  });
  it('adaptStep: a level stored as a string is not counted; replay === true is excluded', () => {
    const st = defaultLevelState();
    expect(adaptStep(st, r('best', '1')).state).toBe(st);
    // replay must be the boolean true to be excluded.
    expect(adaptStep(st, r('best', 1, 0, 2, true)).state).toBe(st);
  });
  it('adaptStep with auto off keeps a sliding window of at most LEVEL_WINDOW', () => {
    let st: LevelState = { v: 1, level: 2, auto: false, window: [] };
    for (let i = 0; i < 45; i++) st = adaptStep(st, r(i % 2 ? 'best' : 'blunder', 2)).state;
    expect(st.window).toHaveLength(LEVEL_WINDOW);
    expect(st.level).toBe(2);
    expect(st.window[LEVEL_WINDOW - 1].g).toBe('blunder'); // the 45th (i = 44)
  });
  it('adaptStep at Cấp 2: demotion is driven by Best/Correct on hard hands (QA T-A P-1), not by EV accuracy', () => {
    // 20 hard answers; accuracy = 100 × (1 − loss / stake) no longer matters at Cấp 2.
    const run = (good: number, lossEach: number) => {
      let st: LevelState = { v: 1, level: 2, auto: true, window: [] };
      let change = null as string | null;
      for (let i = 0; i < 20; i++) {
        const x = adaptStep(st, { ...r(i < good ? 'correct' : 'inaccuracy', 2, lossEach, 1), spot: { level: 2, hard: true } });
        st = x.state;
        change = x.change?.dir ?? change;
      }
      return change;
    };
    expect(run(20, 0.41)).toBe('up'); // accuracy 59, all Best/Correct: promotes to Cấp 3 (T-B), never down
    expect(run(10, 0)).toBeNull(); // 50%: stays
    expect(run(9, 0)).toBe('down'); // 45%
  });
  it('parseLevelState: more malformed inputs fall back to the default; valid edge states are kept', () => {
    for (const raw of ['null', '[]', '"x"', '1', '{"v":"1","level":1,"auto":true,"window":[]}', '{"v":1,"level":0,"auto":true,"window":[]}',
      '{"v":1,"level":1.5,"auto":true,"window":[]}', '{"v":1,"level":"1","auto":true,"window":[]}', '{"v":1,"auto":true,"window":[]}',
      '{"v":1,"level":1,"auto":true,"window":[{"g":"best","l":1e400,"s":1}]}', '{"v":1,"level":1,"auto":true,"window":[null]}',
      '{"v":1,"level":1,"auto":true,"window":{}}']) {
      expect(parseLevelState(raw), raw).toEqual(defaultLevelState());
    }
    expect(parseLevelState('{"v":1,"level":null,"auto":false,"window":[{"g":"best","l":0,"s":0}],"x":1}'))
      .toEqual({ v: 1, level: null, auto: false, window: [{ g: 'best', l: 0, s: 0 }] });
    const w = Array.from({ length: 31 }, (_, i) => ({ g: 'best', l: 0, s: i }));
    expect(parseLevelState(JSON.stringify({ v: 1, level: 2, auto: true, window: w })).window.map((e) => e.s)).toEqual(w.slice(1).map((e) => e.s));
  });
});
