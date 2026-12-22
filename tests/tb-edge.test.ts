// T-B QA edge cases (tester): RNG boundaries, timeout corner cases, countdown pauses, level 3–4 gates and parsing,
// stats, and RNG dealing.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { drillStats, DrillScore, scoreDecision } from '../src/lib/drill';
import {
  adaptStep, defaultLevelState, DrillLevel, levelBanner, levelGate, levelModes, LevelState, parseLevelState, WindowEntry,
} from '../src/lib/drillLevel';
import { dealRng, drawRoll, isMixed, mixedClasses, rngAction, rngInfo, rngLine, rngThreshold } from '../src/lib/drillRng';
import {
  decisionMs, elapsed, MS_CAP, remaining, scoreModes, setRunning, startCountdown, timeoutScore, worseAction,
} from '../src/lib/drillTimebank';
import { HAND_CLASSES } from '../src/lib/hands';
import { dealWeighted } from '../src/lib/trainer';
import { show } from '../src/components/DrillRun';
import { modesText } from '../src/components/DrillStatsLine';
import { levelStore, type Solved } from '../src/components/DrillTab';

const N = 169;
const idx = (l: string) => HAND_CLASSES.findIndex((h) => h.label === l);

/** Synthetic chipEV report: every class pure fold with a 2bb gap, then overrides [freq, diffBb]. */
function report(over: Record<string, [number, number]> = {}) {
  const freq = new Array<number>(N).fill(0), diffBb = new Array<number>(N).fill(-2);
  for (const [l, [f, d]] of Object.entries(over)) { freq[idx(l)] = f; diffBb[idx(l)] = d; }
  const evFold = new Array<number>(N).fill(10);
  return { freq, diffBb, evFold, evAction: diffBb.map((d) => 10 + d), chipValue: 1, mode: 'chipEV' as const };
}

afterEach(() => { vi.restoreAllMocks(); });

describe('RNG boundaries', () => {
  it('freq exactly 0.9 computed as 1 − 0.1 and exactly 0.1 are mixed; |diff| = 0.3 is not', () => {
    const r = report({ A5s: [1 - 0.1, 0], K9o: [0.1, 0], Q8s: [0.5, 0.3], J7s: [0.5, -0.3] });
    expect(isMixed(r, idx('A5s'))).toBe(true);
    expect(isMixed(r, idx('K9o'))).toBe(true);
    expect(isMixed(r, idx('Q8s'))).toBe(false);
    expect(isMixed(r, idx('J7s'))).toBe(false);
  });
  it('NaN frequency / NaN diff are never mixed', () => {
    const r = report({ A5s: [NaN, 0], K9o: [0.5, NaN] });
    expect(isMixed(r, idx('A5s'))).toBe(false);
    expect(isMixed(r, idx('K9o'))).toBe(false);
    expect(mixedClasses(r)).toEqual([]);
  });
  it('threshold edges: T=10 → roll 9 play, roll 10 fold; T=90 → roll 89 play, roll 90 fold', () => {
    expect(rngThreshold(0.1)).toBe(10);
    expect(rngThreshold(0.9)).toBe(90);
    expect([rngAction(9, 10), rngAction(10, 10), rngAction(89, 90), rngAction(90, 90)]).toEqual(['play', 'fold', 'play', 'fold']);
  });
  it('drawRoll never leaves 0..99 even for rand() = 1', () => {
    expect(drawRoll(() => 1)).toBe(99);
    expect(drawRoll(() => 0.99999999999)).toBe(99);
    expect(Number.isInteger(drawRoll())).toBe(true);
  });
  // QA T-B P-1: the roll is an informational tag; the grade stays the EV grade (mixed hands: Correct by frequency).
  it('mixed hand: following the roll when it says the EV-worse action keeps the EV grade and the true loss', () => {
    const r = report({ A5s: [0.6, -0.05] }); // fold is EV-best by 0.05bb
    const s = scoreDecision(r, idx('A5s'), 'play');
    const out = scoreModes(r, idx('A5s'), 'play', 10); // roll 10 < 60 → play
    expect(out.score).toEqual(s);
    expect(['best', 'correct']).toContain(out.score.grade);
    expect(out.score.lossBb).toBeCloseTo(0.05, 9);
    expect(out.rng).toEqual({ roll: 10, t: 60, mixed: true, followed: true });
  });
  it('mixed hand against the roll on the EV-best action keeps Best (no Inaccuracy floor), tagged "Sai tần suất"', () => {
    const r = report({ A5s: [0.6, -0.05] });
    const s = scoreDecision(r, idx('A5s'), 'fold'); // EV-best, grade best
    expect(s.grade).toBe('best');
    const out = scoreModes(r, idx('A5s'), 'fold', 10);
    expect(out.score.grade).toBe('best');
    expect(out.rng?.followed).toBe(false);
    expect(out.score.lossBb).toBe(0);
    expect(rngLine(out.rng!, 'shove')).toBe('Sai tần suất: RNG 10 → nên shove (solver shove 60%)');
  });
  it('timeout on a mixed hand: never followed, ≥ Inaccuracy; on a pure hand: followed false, PURE line', () => {
    const r = report({ A5s: [0.5, 0.01] });
    const m = scoreModes(r, idx('A5s'), 'timeout', 0);
    expect(m.score).toEqual(timeoutScore(r, idx('A5s')));
    expect(m.rng?.followed).toBe(false);
    expect(['inaccuracy', 'mistake', 'blunder']).toContain(m.score.grade);
    const p = scoreModes(r, idx('AA'), 'timeout', 0);
    expect(p.rng).toMatchObject({ mixed: false, followed: false });
    expect(rngInfo(r, idx('AA'), 0, p.score, true)).toEqual(p.rng);
    expect(['inaccuracy', 'mistake', 'blunder']).toContain(p.score.grade);
  });
});

describe('timeout corner cases', () => {
  it('exact EV tie: fold recorded, zero loss, still Inaccuracy', () => {
    const r = report({ A5s: [0.5, 0] });
    expect(worseAction(r, idx('A5s'))).toBe('fold');
    const s = timeoutScore(r, idx('A5s'));
    expect(s.action).toBe('fold');
    expect(s.lossBb).toBe(0);
    expect(s.grade).toBe('inaccuracy');
  });
  it('a big-gap hand times out as a blunder (grade not capped)', () => {
    const r = report();
    const s = timeoutScore(r, idx('72o')); // play loses 2bb
    expect(s.action).toBe('play');
    expect(s.grade).toBe('blunder');
    expect(s.lossBb).toBeCloseTo(2, 9);
  });
  it('scoreModes("timeout") without a roll records the worse action and no rng info', () => {
    const r = report({ AA: [1, 3] });
    const out = scoreModes(r, idx('AA'), 'timeout', undefined);
    expect(out.score.action).toBe('fold');
    expect(out.rng).toBeUndefined();
  });
});

describe('countdown edge cases', () => {
  it('setRunning is idempotent', () => {
    const c = startCountdown(8000, 0);
    const p1 = setRunning(c, false, 1000);
    const p2 = setRunning(p1, false, 5000);
    expect(p2).toBe(p1);
    expect(setRunning(c, true, 2000)).toBe(c);
    expect(elapsed(p2, 9000)).toBe(1000);
  });
  it('pause, resume, pause again: only the running spans count', () => {
    let c = startCountdown(8000, 0);
    c = setRunning(c, false, 1000);
    expect(elapsed(c, 4000)).toBe(1000);
    c = setRunning(c, true, 5000);
    expect(elapsed(c, 6000)).toBe(2000);
    expect(remaining(c, 6000)).toBe(6000);
    c = setRunning(c, false, 6500);
    expect(elapsed(c, 9000)).toBe(2500);
  });
  it('remaining is clamped at 0 past the deadline; a clock that goes backwards adds no time', () => {
    const c = startCountdown(5000, 100);
    expect(remaining(c, 100000)).toBe(0);
    expect(elapsed(c, 50)).toBe(0);
  });
  it('decisionMs: negative → 0, NaN / ±Infinity → MS_CAP, rounding to whole ms', () => {
    expect(decisionMs(-5)).toBe(0);
    expect(decisionMs(NaN)).toBe(MS_CAP);
    expect(decisionMs(Infinity)).toBe(MS_CAP);
    expect(decisionMs(-Infinity)).toBe(MS_CAP);
    expect(decisionMs(1234.5)).toBe(1235);
    expect(decisionMs(MS_CAP + 1)).toBe(MS_CAP);
  });
});

describe('levels 3–4: gates, adaptStep, parsing', () => {
  const st = (level: DrillLevel, window: WindowEntry[] = []): LevelState => ({ ...defaultLevelState(), level, window });
  const recAt = (level: DrillLevel, grade: DrillScore['grade'], extra: Record<string, unknown> = {}) =>
    ({ grade, ev_loss_bb: grade === 'best' ? 0 : 0.5, stake_bb: 1, spot: { level, hard: true, ...extra } });
  it('Cấp 4: 20 timeouts in a row demote to Cấp 3 with the "tắt timebank" banner', () => {
    let s = st(4);
    let change = null;
    for (let i = 0; i < 20 && !change; i++) ({ state: s, change } = adaptStep(s, recAt(4, 'inaccuracy', { hard: false, timeout: true })));
    expect(change).toEqual({ dir: 'down', to: 3 });
    expect(s.level).toBe(3);
    expect(s.window).toEqual([]);
    expect(levelBanner(change!, ['open'])).toBe('Xuống Cấp 3 — Nâng cao: về ITM / bubble bàn cuối, tắt timebank.');
  });
  it('Cấp 3: demotion to Cấp 2 ("tắt RNG"), promotion to Cấp 4 (with the frequency and speed criteria, QA T-B P-4)', () => {
    const bad = Array.from({ length: 19 }, (): WindowEntry => ({ g: 'mistake', l: 0.5, s: 1, h: true }));
    const d = adaptStep(st(3, bad), recAt(3, 'mistake'));
    expect(d.change).toEqual({ dir: 'down', to: 2 });
    expect(levelBanner(d.change!, ['open'])).toBe('Xuống Cấp 2 — Trung bình: về bubble, tắt RNG.');
    const good = Array.from({ length: 19 }, (): WindowEntry => ({ g: 'best', l: 0, s: 1, h: true, f: true, ms: 2000 }));
    const u = adaptStep(st(3, good), recAt(3, 'best'));
    expect(u.change).toEqual({ dir: 'up', to: 4 });
  });
  it('Cấp 4 never promotes past MAX_LEVEL', () => {
    const good = Array.from({ length: 29 }, (): WindowEntry => ({ g: 'best', l: 0, s: 1, h: true }));
    expect(levelGate(4, good)).toBe('up');
    const x = adaptStep(st(4, good), recAt(4, 'best'));
    expect(x.change).toBeNull();
    expect(x.state.level).toBe(4);
  });
  it('a record dealt at another level (e.g. Cấp 3 hand answered after switching to Cấp 4) is not counted', () => {
    const x = adaptStep(st(4), recAt(3, 'best'));
    expect(x.state.window).toEqual([]);
  });
  it('parseLevelState: rejects level 0 / "3" / 3.5, clamps 5 to MAX_LEVEL (QA T-B R-2); keeps t:false entries', () => {
    const mk = (level: unknown, window: unknown[] = []) => JSON.stringify({ v: 1, level, auto: true, window });
    for (const l of [0, '3', 3.5]) expect(parseLevelState(mk(l))).toEqual(defaultLevelState());
    expect(parseLevelState(mk(5, [{ g: 'best', l: 0, s: 1 }]))).toEqual({ v: 1, level: 4, auto: true, window: [] });
    const p = parseLevelState(mk(4, [{ g: 'best', l: 0, s: 1, h: true, t: false }]));
    expect(p.level).toBe(4);
    expect(p.window[0]).toEqual({ g: 'best', l: 0, s: 1, h: true, t: false });
  });
  it('levelModes: Tự chọn with speed off ignores secs; Cấp 4 ignores the custom secs', () => {
    expect(levelModes(null, { rng: false, speed: false, secs: 15 })).toEqual({ rng: false, timebank: null });
    expect(levelModes(null, { rng: true, speed: true, secs: 5 })).toEqual({ rng: true, timebank: 5 });
    expect(levelModes(4, { rng: false, speed: true, secs: 15 })).toEqual({ rng: true, timebank: 10 });
    expect(levelModes(2, { rng: true, speed: true, secs: 15 })).toEqual({ rng: false, timebank: null });
  });
});

describe('stats edge cases', () => {
  const row = (spot: Record<string, unknown>) => ({ grade: 'best' as const, ev_loss_bb: 0, stake_bb: 1, ev_loss_icm: null, spot });
  it('negative / non-numeric ms are ignored; rng without mixed:true is not counted', () => {
    const s = drillStats([row({ ms: -1 }), row({ ms: '500' }), row({ ms: 1000 }), row({ rng: { mixed: 'yes', followed: true } }), row({ rng: null })]);
    expect([s.msN, s.msSum, s.mixedN]).toEqual([1, 1000, 0]);
  });
  it('modesText: only the parts with data; avg rounded to 0.1 s', () => {
    expect(modesText(drillStats([]))).toBe('');
    expect(modesText(drillStats([row({ ms: 1250 })]))).toBe('Thời gian TB: 1.3 s');
    expect(modesText(drillStats([row({ ms: 8000, tb: 8, timeout: true }), row({ ms: 2000, tb: 8, rng: { roll: 1, t: 40, mixed: true, followed: true } })])))
      .toBe('Đúng tần suất 1/1 tay hỗn hợp · Thời gian TB: 5.0 s · Hết giờ: 1');
    expect(modesText(drillStats([row({ tb: 5 })]))).toBe('Hết giờ: 0');
  });
});

describe('RNG dealing (DrillRun show)', () => {
  it('without a mixed class dealRng always uses the fallback', () => {
    const r = report();
    const fb = () => ({ ...dealWeighted([idx('AA')], 1), hard: false });
    for (let i = 0; i < 50; i++) expect(dealRng(r, fb).cls).toBe(idx('AA'));
  });
  // QA T-B: a "Drill lại" replay of an RNG record runs in RNG mode (DrillRun.show with modes.rng). It used to wrap the
  // replay's dealing in dealRng: at a node with any mixed class, 25% of the replays then dealt a random mixed class
  // instead of the replayed hand. The replayed class must always be the hand shown.
  const solved = (r: ReturnType<typeof report>, replay?: object) => ({ spot: {}, r, ...(replay ? { replay } : {}) }) as unknown as Solved;
  it('a replay in RNG mode always deals the replayed class (QA T-B T-1: dealRng replaced it 25% of the time)', () => {
    const r = report({ A5s: [0.5, 0.01] }); // one mixed class
    const replayCls = idx('KK');
    vi.spyOn(Math, 'random').mockReturnValue(0.1); // < RNG_MIXED_SHARE
    const out = show(solved(r, { cls: replayCls, rng: true, hard: true }));
    expect(out.roll).toBe(10);
    expect(out.deal).toMatchObject({ cls: replayCls, hard: true });
    expect(out.modes).toEqual({ rng: true, timebank: null });
    expect(out.level).toBeNull();
  });
  it('a level-dealt hand in RNG mode still draws from the mixed classes (the same roll of the dice)', () => {
    const r = report({ A5s: [0.5, 0.01] });
    const prev = levelStore.get().state;
    levelStore.set({ state: { ...prev, level: 3 } });
    try {
      vi.spyOn(Math, 'random').mockReturnValue(0.1);
      const out = show(solved(r));
      expect(out.deal).toMatchObject({ cls: idx('A5s'), hard: true });
      expect(out.roll).toBe(10);
      expect(out.level).toBe(3);
    } finally {
      levelStore.set({ state: prev });
    }
  });
});
