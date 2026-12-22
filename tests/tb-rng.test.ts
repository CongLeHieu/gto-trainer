// T-B / T-5: RNG mode (mixed hands by frequency with a roll 0–99) and levels 3–4.
import { describe, expect, it } from 'vitest';
import { rng as seeded } from '../src/lib/cards';
import { defaultDrillConfig, drillRecord, DrillScore, drillStats, generateSpot, scoreDecision } from '../src/lib/drill';
import {
  adaptStep, dealForLevel, defaultLevelState, LEVEL3_HARD_SHARE, LEVEL4_TIMEBANK_S, levelBanner, levelConfig, levelDesc, levelGate, levelModes,
  LevelChange, LEVELS, LEVEL_NAME, LevelState, MAX_LEVEL, parseLevelState, WindowEntry,
} from '../src/lib/drillLevel';
import { LEVEL_GROUPS, levelGroupOf, replaySpot } from '../src/lib/drillReport';
import { atLeast, scoreModes } from '../src/lib/drillTimebank';
import {
  dealRng, drawRoll, isMixed, mixedClasses, PURE_LINE, RNG_MIXED_SHARE, RNG_NOTE, RNG_RULE, rngAction, rngInfo, rngLine, rngThreshold,
} from '../src/lib/drillRng';
import { HAND_CLASSES } from '../src/lib/hands';
import { sitePreset } from '../src/lib/tournament';

const N = 169;
const idx = (l: string) => HAND_CLASSES.findIndex((h) => h.label === l);

/** A synthetic chipEV report: every class pure fold with a 2bb gap, then the given overrides (freq, diff bb). */
function report(over: Record<string, [number, number]> = {}) {
  const freq = new Array<number>(N).fill(0), diffBb = new Array<number>(N).fill(-2);
  for (const [l, [f, d]] of Object.entries(over)) { freq[idx(l)] = f; diffBb[idx(l)] = d; }
  const evFold = new Array<number>(N).fill(10);
  return { freq, diffBb, evFold, evAction: diffBb.map((d) => 10 + d), chipValue: 1, mode: 'chipEV' as const, shown: freq.slice() };
}

describe('mixed hands', () => {
  it('mixed iff 0.10 ≤ freq ≤ 0.90 and |diff| < 0.30bb', () => {
    const r = report({ A5s: [0.1, 0.29], K9o: [0.9, -0.29], Q8s: [0.09, 0.01], J7s: [0.91, 0.01], T9s: [0.5, 0.3], '22': [0.5, -0.31] });
    expect(['A5s', 'K9o', 'Q8s', 'J7s', 'T9s', '22'].map((l) => isMixed(r, idx(l)))).toEqual([true, true, false, false, false, false]);
    expect(mixedClasses(r)).toEqual([idx('A5s'), idx('K9o')].sort((a, b) => a - b));
  });
  it('ICM: the EV gap is in bb of the hero\'s own stack (heroDiffBb)', () => {
    const r = { ...report({ A5s: [0.5, 0.2] }), mode: 'icm' as const, chipValue: 1, heroChipValue: 0.5 };
    expect(isMixed(r, idx('A5s'))).toBe(false); // 0.2 table bb = 0.4bb of the hero's stack
    expect(isMixed({ ...r, heroChipValue: 2 }, idx('A5s'))).toBe(true);
  });
});

describe('roll and threshold', () => {
  it('roll is an integer 0–99, uniform', () => {
    expect(drawRoll(() => 0)).toBe(0);
    expect(drawRoll(() => 0.999999999)).toBe(99);
    const r = seeded(7), counts = new Array<number>(10).fill(0);
    for (let i = 0; i < 20000; i++) counts[Math.floor(drawRoll(r) / 10)]++;
    for (const c of counts) expect(Math.abs(c - 2000)).toBeLessThan(200);
  });
  it('T = round(100·freq); the roll says play iff roll < T', () => {
    expect(rngThreshold(0.424)).toBe(42);
    expect(rngThreshold(0.425)).toBe(43);
    expect(rngAction(41, 42)).toBe('play');
    expect(rngAction(42, 42)).toBe('fold');
    expect(rngAction(0, 10)).toBe('play');
  });
});

describe('RNG grading', () => {
  const r = report({ A5s: [0.42, 0.04], AA: [1, 5] });
  const a5 = idx('A5s');
  const sc = (a: 'play' | 'fold') => scoreDecision(r, a5, a);
  // QA T-B P-1: the solver frequencies of mixed hands are not converged, so the roll never changes the grade.
  it('mixed, following the roll → tagged followed, the EV grade as is (true EV loss kept)', () => {
    const fold = sc('fold'); // EV-worse by 0.04bb
    const x = rngInfo(r, a5, 77, fold);
    expect(fold.grade).toBe('correct');
    expect(fold.lossBb).toBeCloseTo(0.04, 9);
    expect(x).toEqual({ roll: 77, t: 42, mixed: true, followed: true });
    expect(rngLine(x, 'shove')).toBe('Đúng tần suất: RNG 77 → fold (solver shove 42%)');
  });
  it('mixed, against the roll → tagged not followed, the EV grade as is (no Inaccuracy floor, QA T-B P-1)', () => {
    const play = sc('play'); // EV-best, but roll 77 ≥ 42 says fold
    expect(play.grade).toBe('best');
    const x = rngInfo(r, a5, 77, play);
    expect(play.lossBb).toBe(0);
    expect(x.followed).toBe(false);
    expect(rngLine(x, 'shove')).toBe('Sai tần suất: RNG 77 → nên fold (solver shove 42%)');
    const y = rngInfo(r, a5, 3, sc('fold'));
    expect(sc('fold').grade).toBe('correct');
    expect(rngLine(y, 'call')).toBe('Sai tần suất: RNG 3 → nên call (solver call 42%)');
    const worse: DrillScore = { ...sc('fold'), grade: 'mistake' };
    expect(rngInfo(r, a5, 3, worse).followed).toBe(false); // the tag only; the grade is the caller's
  });
  it('pure hands are graded exactly as without RNG', () => {
    const s = scoreDecision(r, idx('AA'), 'fold');
    const x = rngInfo(r, idx('AA'), 10, s);
    expect(x).toEqual({ roll: 10, t: 100, mixed: false, followed: false });
    expect(scoreModes(r, idx('AA'), 'fold', 10)).toEqual({ score: s, rng: x });
    expect(rngLine(x, 'shove')).toBe(PURE_LINE);
  });
  it('a timeout never follows the roll', () => {
    const x = rngInfo(r, a5, 77, sc('fold'), true);
    expect(x.followed).toBe(false);
    // QA T-B P-7: no "Sai tần suất" for a frequency choice that never happened.
    expect(rngLine(x, 'shove', true)).toBe('RNG 77 → lẽ ra fold (solver shove 42%)');
  });
  it('atLeast', () => {
    expect(atLeast('best', 'inaccuracy')).toBe('inaccuracy');
    expect(atLeast('blunder', 'inaccuracy')).toBe('blunder');
  });
  it('the honest note says Nash push/fold is almost pure', () => {
    expect(RNG_NOTE).toMatch(/gần như thuần/);
    expect(RNG_NOTE).toMatch(/không phải để kiếm thêm EV/);
    // QA T-B P-2 / P-3: no "every node has mixed hands", the real gap bound, the roll rule.
    expect(RNG_NOTE).toMatch(/một nửa số node không có tay hỗn hợp/);
    expect(RNG_NOTE).toMatch(/< 0\.3bb, thường < 0\.05bb/);
    expect(RNG_NOTE).toMatch(/shove\/call nếu RNG < tần suất solver/);
    expect(RNG_RULE('call')).toBe('nếu tay hỗn hợp: call khi RNG < tần suất call của solver (%), ngược lại fold; tay thuần: bỏ qua RNG');
  });
});

describe('RNG dealing', () => {
  it('25% of deals from the mixed classes (flagged hard), the rest from the fallback', () => {
    const r = report({ A5s: [0.42, 0.04], K9o: [0.3, -0.1] });
    const mixed = new Set(mixedClasses(r));
    const rand = seeded(3);
    let fromMixed = 0, fallback = 0;
    const n = 8000;
    for (let i = 0; i < n; i++) {
      let fb = false;
      const d = dealRng(r, () => { fb = true; return { cards: [0, 1], cls: 0, hard: false }; }, rand);
      if (fb) fallback++;
      else { expect(mixed.has(d.cls)).toBe(true); expect(d.hard).toBe(true); fromMixed++; }
    }
    expect(Math.abs(fromMixed / n - RNG_MIXED_SHARE)).toBeLessThan(0.02);
    expect(fromMixed + fallback).toBe(n);
  });
  it('no mixed class at the node → level dealing as usual', () => {
    const r = report();
    let calls = 0;
    for (let i = 0; i < 200; i++) dealRng(r, () => { calls++; return { cards: [0, 1], cls: 0, hard: false }; });
    expect(calls).toBe(200);
  });
});

describe('levels 3–4', () => {
  it('four levels; names; MAX_LEVEL = 4', () => {
    expect(LEVELS).toEqual([1, 2, 3, 4]);
    expect(MAX_LEVEL).toBe(4);
    expect(LEVEL_NAME[3]).toBe('Cấp 3 — Nâng cao');
    expect(LEVEL_NAME[4]).toBe('Cấp 4 — Chuyên gia');
    expect(levelDesc(3, ['open', 'call'])).toBe('ITM và bubble bàn cuối (ICM), tay sát ngưỡng, cả open shove và gặp shove, RNG');
    expect(levelDesc(4, ['open'])).toBe(`bàn cuối (ICM), tay sát ngưỡng, chỉ open shove, RNG, timebank ${LEVEL4_TIMEBANK_S} s`);
  });
  it('modes: Cấp 1–2 none, Cấp 3 RNG, Cấp 4 RNG + 10 s (QA T-B P-8); Tự chọn = the independent toggles', () => {
    const c = { rng: true, speed: true, secs: 15 };
    expect(levelModes(1, c)).toEqual({ rng: false, timebank: null });
    expect(levelModes(2, c)).toEqual({ rng: false, timebank: null });
    expect(levelModes(3, c)).toEqual({ rng: true, timebank: null });
    expect(levelModes(4, c)).toEqual({ rng: true, timebank: 10 });
    expect(levelModes(null, c)).toEqual({ rng: true, timebank: 15 });
    expect(levelModes(null, { rng: false, speed: true, secs: 5 })).toEqual({ rng: false, timebank: 5 });
    expect(levelModes(null, { rng: true, speed: false, secs: 5 })).toEqual({ rng: true, timebank: null });
  });
  it('hard share 0.9 at Cấp 3–4 (config and dealing)', () => {
    const c = defaultDrillConfig(sitePreset('gg'));
    expect(levelConfig(c, 3).hardShare).toBe(LEVEL3_HARD_SHARE);
    expect(levelConfig(c, 4).hardShare).toBe(0.9);
    expect(levelConfig(c, 4).nodes).toEqual(c.nodes);
    const r = report({ A5s: [0.42, 0.04] });
    const rand = seeded(11);
    let hard = 0;
    for (let i = 0; i < 4000; i++) if (dealForLevel(r, 3, 0, rand).hard) hard++;
    expect(Math.abs(hard / 4000 - 0.9)).toBeLessThan(0.02);
  });
  it('gates: same hard-hand thresholds at Cấp 3 / 4 (Cấp 3 → 4 also frequency + speed); Cấp 4 never promotes; timeouts count as hard', () => {
    const e = (good: boolean, x: Partial<WindowEntry> = { h: true }): WindowEntry => ({ g: good ? 'best' : 'inaccuracy', l: 0, s: 1, ...x });
    const run = (good: number, n: number, x?: Partial<WindowEntry>) => Array.from({ length: n }, (_, i) => e(i < good, x));
    // Cấp 3 → 4 needs ≥ 5 mixed hands with ≥ 70% "Đúng tần suất" and ≥ 10 timed answers with median ≤ 6 s (QA T-B P-4).
    expect(levelGate(3, run(15, 20))).toBeNull();
    expect(levelGate(3, run(15, 20, { h: true, f: true, ms: 3000 }))).toBe('up');
    expect(levelGate(3, run(9, 20))).toBe('down');
    // 20 timeouts on clear (not hard) hands: they count, and demote Cấp 4.
    expect(levelGate(4, run(0, 20, { h: false, t: true }))).toBe('down');
    expect(levelGate(4, run(0, 19, { h: false, t: true }))).toBeNull();
    let st: LevelState = { ...defaultLevelState(), level: 3 };
    let change: LevelChange = null;
    const mixed = { roll: 1, t: 40, mixed: true, followed: true };
    for (let i = 0; i < 20 && !change; i++) ({ state: st, change } = adaptStep(st, { grade: 'best', ev_loss_bb: 0, stake_bb: 1, spot: { level: 3, hard: true, rng: mixed, ms: 2500 } }));
    expect(change).toEqual({ dir: 'up', to: 4 });
    expect(st.level).toBe(4);
    let st4: LevelState = { ...defaultLevelState(), level: 4 };
    for (let i = 0; i < 40; i++) {
      const x = adaptStep(st4, { grade: 'best', ev_loss_bb: 0, stake_bb: 1, spot: { level: 4, hard: true } });
      expect(x.change).toBeNull();
      st4 = x.state;
    }
    const t = adaptStep({ ...defaultLevelState(), level: 4 }, { grade: 'inaccuracy', ev_loss_bb: 0.1, stake_bb: 0.1, spot: { level: 4, hard: false, timeout: true } });
    expect(t.state.window[0]).toEqual({ g: 'inaccuracy', l: 0.1, s: 0.1, h: false, t: true });
  });
  it('banners', () => {
    expect(levelBanner({ dir: 'up', to: 3 }, ['open'])).toBe('Lên Cấp 3 — Nâng cao: sang ITM / bubble bàn cuối, bật chế độ RNG (tay hỗn hợp chơi theo tần suất).');
    expect(levelBanner({ dir: 'up', to: 4 }, ['open'])).toBe('Lên Cấp 4 — Chuyên gia: sang bàn cuối, thêm timebank 10 giây mỗi tay.');
    expect(levelBanner({ dir: 'down', to: 3 }, ['open'])).toBe('Xuống Cấp 3 — Nâng cao: về ITM / bubble bàn cuối, tắt timebank.');
    expect(levelBanner({ dir: 'down', to: 2 }, ['open'])).toBe('Xuống Cấp 2 — Trung bình: về bubble, tắt RNG.');
  });
  it('parseLevelState accepts levels 3–4 and window entries with `t`; rejects a non-boolean `t`; clamps level 5 (QA T-B R-2)', () => {
    const ok = { v: 1, level: 4, auto: true, window: [{ g: 'inaccuracy', l: 0.1, s: 0.1, h: false, t: true }] };
    expect(parseLevelState(JSON.stringify(ok))).toEqual(ok);
    expect(parseLevelState(JSON.stringify({ ...ok, level: 3 })).level).toBe(3);
    expect(parseLevelState(JSON.stringify({ ...ok, level: 5, auto: false }))).toEqual({ v: 1, level: 4, auto: false, window: [] });
    expect(parseLevelState(JSON.stringify({ ...ok, window: [{ g: 'best', l: 0, s: 1, t: 1 }] }))).toEqual(defaultLevelState());
  });
  it('report level groups include Cấp 3 and Cấp 4', () => {
    expect(LEVEL_GROUPS.slice(0, 4).map((g) => g.label)).toEqual(['Cấp 1', 'Cấp 2', 'Cấp 3', 'Cấp 4']);
  });
});

describe('records and replays', () => {
  const gg = sitePreset('gg');
  const sp = generateSpot(gg, defaultDrillConfig(gg), seeded(5));
  const score: DrillScore = { action: 'fold', best: 'play', evPlay: 11, evFold: 10, freqChosen: 0.5, lossBb: 0.04, stakeBb: 0.04, lossShare: null, grade: 'inaccuracy' };
  const rec = drillRecord(sp, sp.candidates[0], idx('A5s'), score, 's', new Date(), {
    hard: true, level: 4, rng: { roll: 3, t: 42, mixed: true, followed: false }, timeout: true, tb: 8, ms: 8000,
  });
  it('spot keys rng / timeout / tb / ms; the spot stays well under the 4000-byte DB check', () => {
    expect(rec.spot).toMatchObject({ level: 4, rng: { roll: 3, t: 42, mixed: true, followed: false }, timeout: true, tb: 8, ms: 8000 });
    expect(new TextEncoder().encode(JSON.stringify(rec.spot)).length).toBeLessThan(1000);
    expect(levelGroupOf(rec)).toBe('4');
  });
  it('drillStats: "Đúng tần suất x/y tay hỗn hợp"', () => {
    const follow = { ...rec, spot: { ...rec.spot, rng: { roll: 50, t: 42, mixed: true, followed: true } } };
    const pure = { ...rec, spot: { ...rec.spot, rng: { roll: 50, t: 100, mixed: false, followed: true } } };
    const s = drillStats([rec, follow, pure]);
    expect([s.mixedN, s.mixedFollowed]).toEqual([2, 1]);
  });
  it('a replay of an RNG record is drilled in RNG mode (new roll); others not', () => {
    expect(replaySpot(gg, rec)?.rng).toBe(true);
    const { rng: _r, ...plain } = rec.spot;
    expect(replaySpot(gg, { ...rec, spot: plain })?.rng).toBeUndefined();
  });
});
