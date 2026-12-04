// T-B QA fixes: RNG grading by EV only (P-1), Cấp 3 → 4 frequency / speed criteria (P-4), Cấp 4 timeout demotion and
// timeout EV stats (P-5), Cấp 4's 10 s timebank (P-8), and the decision clock (T-2 late answers, R-1 remount callbacks,
// R-4 foreign key, R-5 single pause source).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { drillStats, scoreDecision } from '../src/lib/drill';
import {
  adaptStep, defaultLevelState, DEMOTE_TIMEOUT_MIN_N, DEMOTE_TIMEOUT_PCT, LEVEL4_TIMEBANK_S, level3Ready, levelGate, LevelState, parseLevelState,
  PROMOTE_FOLLOW, PROMOTE_MEDIAN_MS, PROMOTE_MIXED_MIN_N, PROMOTE_MS_MIN_N, WindowEntry, windowStats,
} from '../src/lib/drillLevel';
import { isMixed, rngInfo } from '../src/lib/drillRng';
import { DEFAULT_TIMEBANK_S, scoreModes } from '../src/lib/drillTimebank';
import { HAND_CLASSES } from '../src/lib/hands';
import { clockPause, clockShow, clockStop } from '../src/components/DrillModes';
import { modesText } from '../src/components/DrillStatsLine';

const N = 169;
const idx = (l: string) => HAND_CLASSES.findIndex((h) => h.label === l);

function report(over: Record<string, [number, number]> = {}) {
  const freq = new Array<number>(N).fill(0), diffBb = new Array<number>(N).fill(-2);
  for (const [l, [f, d]] of Object.entries(over)) { freq[idx(l)] = f; diffBb[idx(l)] = d; }
  const evFold = new Array<number>(N).fill(10);
  return { freq, diffBb, evFold, evAction: diffBb.map((d) => 10 + d), chipValue: 1, mode: 'chipEV' as const };
}

describe('P-1: RNG never changes the grade (unconverged solver frequencies)', () => {
  // A drifting fixture (QA pc-TB-conv: FT call T5o 0.75 → 0.29 → 0.07 over tighter solves, EV gap −0.038bb): whatever
  // the drill's solve says, every roll and both actions keep the plain EV grade; only the tag follows the roll.
  it('every roll, both actions, each frequency of the drift: grade = EV grade', () => {
    for (const f of [0.75, 0.29, 0.12]) {
      const r = report({ T5o: [f, -0.038] });
      const h = idx('T5o');
      expect(isMixed(r, h)).toBe(true);
      for (const a of ['play', 'fold'] as const) {
        const s = scoreDecision(r, h, a);
        for (let roll = 0; roll < 100; roll++) {
          const x = scoreModes(r, h, a, roll);
          expect(x.score).toEqual(s);
          expect(x.rng).toEqual(rngInfo(r, h, roll, s));
          expect(x.rng?.followed).toBe(a === (roll < Math.round(100 * f) ? 'play' : 'fold'));
        }
      }
    }
  });
});

describe('P-4: Cấp 3 → 4 needs "Đúng tần suất" and speed', () => {
  const e = (x: Partial<WindowEntry> = {}): WindowEntry => ({ g: 'best', l: 0, s: 1, h: true, ...x });
  /** 20 good hard decisions; `mixed` of them mixed (followed the first `followed`), all timed at `ms`. */
  const win = (mixed: number, followed: number, ms: number | undefined, n = 20) =>
    Array.from({ length: n }, (_, i) => e({ ...(i < mixed ? { f: i < followed } : {}), ...(ms === undefined ? {} : { ms }) }));
  it('constants are the documented heuristics', () => {
    expect([PROMOTE_MIXED_MIN_N, PROMOTE_FOLLOW, PROMOTE_MS_MIN_N, PROMOTE_MEDIAN_MS]).toEqual([5, 70, 10, 6000]);
  });
  it('promotes only with ≥ 5 mixed, ≥ 70% followed, ≥ 10 timed answers and median ≤ 6 s', () => {
    expect(levelGate(3, win(5, 4, 3000))).toBe('up'); // 80%
    expect(levelGate(3, win(4, 4, 3000))).toBeNull(); // too few mixed hands
    expect(levelGate(3, win(10, 6, 3000))).toBeNull(); // 60% < 70%
    expect(levelGate(3, win(10, 7, 3000))).toBe('up'); // exactly 70%
    expect(levelGate(3, win(5, 5, 6001))).toBeNull(); // median too slow
    expect(levelGate(3, win(5, 5, 6000))).toBe('up');
    expect(levelGate(3, win(5, 5, undefined))).toBeNull(); // no decision times (e.g. a window stored before T-B fix)
    // An EV-perfect player who ignores the roll (QA: ~61% followed) stays at Cấp 3.
    expect(levelGate(3, win(10, 6, 2000, 30))).toBeNull();
  });
  it('median over the timed entries only (odd and even counts)', () => {
    const w = [...win(0, 0, undefined, 3), ...[1000, 9000, 2000, 4000].map((ms) => e({ ms }))];
    expect(windowStats(w).medianMs).toBe(3000);
    expect(windowStats([e({ ms: 5 }), e({ ms: 1 }), e({ ms: 3 })]).medianMs).toBe(3);
    expect(windowStats([e()]).medianMs).toBeNaN();
  });
  it('the criteria are Cấp 3 only: Cấp 2 still promotes on the hard-hand gate alone', () => {
    expect(levelGate(2, win(0, 0, undefined))).toBe('up');
    expect(level3Ready(windowStats(win(0, 0, undefined)))).toBe(false);
  });
  it('adaptStep stores `f` (mixed: followed) and `ms` in the window; pure hands get no `f`', () => {
    const st: LevelState = { ...defaultLevelState(), level: 3 };
    const rec = (rng: unknown, ms: unknown) => ({ grade: 'best' as const, ev_loss_bb: 0, stake_bb: 1, spot: { level: 3, hard: true, rng, ms } });
    const a = adaptStep(st, rec({ roll: 3, t: 40, mixed: true, followed: false }, 1234)).state.window[0];
    expect(a).toEqual({ g: 'best', l: 0, s: 1, h: true, f: false, ms: 1234 });
    const b = adaptStep(st, rec({ roll: 3, t: 100, mixed: false, followed: true }, undefined)).state.window[0];
    expect(b).toEqual({ g: 'best', l: 0, s: 1, h: true });
    expect(adaptStep(st, rec(null, -5)).state.window[0]).toEqual({ g: 'best', l: 0, s: 1, h: true });
  });
  it('parseLevelState keeps `f` / `ms`; a non-boolean `f` or a negative `ms` → the default', () => {
    const ok = { v: 1, level: 3, auto: true, window: [{ g: 'best', l: 0, s: 1, h: true, f: true, ms: 2500 }] };
    expect(parseLevelState(JSON.stringify(ok))).toEqual(ok);
    expect(parseLevelState(JSON.stringify({ ...ok, window: [{ g: 'best', l: 0, s: 1, f: 1 }] }))).toEqual(defaultLevelState());
    expect(parseLevelState(JSON.stringify({ ...ok, window: [{ g: 'best', l: 0, s: 1, ms: -1 }] }))).toEqual(defaultLevelState());
  });
});

describe('P-5: timeouts', () => {
  const good = (x: Partial<WindowEntry> = {}): WindowEntry => ({ g: 'best', l: 0, s: 1, h: true, ...x });
  const tout: WindowEntry = { g: 'inaccuracy', l: 0.1, s: 0.1, h: false, t: true };
  it('Cấp 4 demotes at ≥ 20% timeouts over ≥ 20 decisions even when the hard-hand rate is fine', () => {
    expect([DEMOTE_TIMEOUT_MIN_N, DEMOTE_TIMEOUT_PCT]).toEqual([20, 20]);
    const w = (t: number, n: number) => [...Array.from({ length: t }, () => tout), ...Array.from({ length: n - t }, () => good())];
    expect(windowStats(w(4, 20)).hardGoodPct).toBe(80);
    expect(levelGate(4, w(4, 20))).toBe('down');
    expect(levelGate(4, w(3, 20))).not.toBe('down'); // 'up' (adaptStep keeps MAX_LEVEL)
    expect(levelGate(4, w(4, 19))).not.toBe('down'); // too few decisions
    expect(levelGate(3, w(4, 20))).not.toBe('down'); // Cấp 3 has no timebank
    let st: LevelState = { ...defaultLevelState(), level: 4, window: w(3, 19) };
    const x = adaptStep(st, { grade: 'inaccuracy', ev_loss_bb: 0.1, stake_bb: 0.1, spot: { level: 4, hard: false, timeout: true } });
    expect(x.change).toEqual({ dir: 'down', to: 3 });
    st = x.state;
    expect(st.level).toBe(3);
  });
  it('stats: EV lost to timeouts, and without them', () => {
    const row = (loss: number, spot: Record<string, unknown>) => ({ grade: 'mistake' as const, ev_loss_bb: loss, stake_bb: loss, ev_loss_icm: null, spot });
    const s = drillStats([row(1.5, { tb: 10, timeout: true, ms: 10000 }), row(0.25, { tb: 10, ms: 4000 }), row(0.25, { replay: true, ms: 1000 })]);
    expect(s.timeoutLossBb).toBe(1.5);
    expect(s.lossBb).toBe(2);
    expect([s.msN, s.msSum / s.msN, s.timedMsN, s.timedMsSum / s.timedMsN]).toEqual([3, 5000, 2, 7000]);
    expect(modesText(s)).toBe('Thời gian TB: 5.0 s (có timebank: 7.0 s) · Hết giờ: 1 (mất 1.50bb; EV mất không tính hết giờ: 0.50bb)');
  });
});

describe('P-8: timebanks', () => {
  it('Cấp 4 runs 10 s; the Tự chọn default stays 8 s', () => {
    expect(LEVEL4_TIMEBANK_S).toBe(10);
    expect(DEFAULT_TIMEBANK_S).toBe(8);
  });
});

describe('decision clock (DrillModes)', () => {
  /** A shown hand (the clock's key) with this timebank (s; null: stopwatch). */
  const hand = (timebank: number | null) => ({ modes: { rng: false, timebank } });
  let now = 0;
  beforeEach(() => {
    now = 0;
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    vi.spyOn(performance, 'now').mockImplementation(() => now);
  });
  afterEach(() => {
    for (const why of ['hidden', 'dialog']) clockPause(why, false);
    clockPause('view', true);
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('R-1: back in view, the same hand\'s timeout calls the NEW callback (current user)', () => {
    const key = hand(5);
    const first = vi.fn(), second = vi.fn();
    clockShow(key, () => true, first);
    now = 1000;
    clockPause('view', true); // view unmounted (tab switch)
    now = 30000;
    clockShow(key, () => true, second); // remounted: same Prepared
    now = 34100;
    vi.advanceTimersByTime(100);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('R-1: the new `live` is used too (an answered hand never times out)', () => {
    const key = hand(5);
    const onTimeout = vi.fn();
    clockShow(key, () => true, onTimeout);
    clockPause('view', true);
    clockShow(key, () => false, onTimeout);
    now = 6000;
    vi.advanceTimersByTime(500);
    expect(onTimeout).not.toHaveBeenCalled();
  });

  it('T-2: an answer after the deadline, before the next tick, is expired; ms capped at the timebank', () => {
    const key = hand(5);
    const onTimeout = vi.fn();
    clockShow(key, () => true, onTimeout);
    now = 5300; // main thread blocked: no tick ran
    expect(clockStop(key)).toEqual({ ms: 5000, expired: true });
    expect(onTimeout).not.toHaveBeenCalled();
  });

  it('T-2: an answer in time is not expired; a stopwatch hand never expires', () => {
    const a = hand(5);
    clockShow(a, () => true, () => {});
    now = 4999;
    expect(clockStop(a)).toEqual({ ms: 4999, expired: false });
    const b = hand(null);
    clockShow(b, () => true, () => {});
    now += 700000;
    expect(clockStop(b)).toEqual({ ms: 600000, expired: false });
  });

  it('an answered hand never times out afterwards (clockStop drops the view callbacks)', () => {
    const key = hand(5);
    const onTimeout = vi.fn();
    clockShow(key, () => true, onTimeout);
    now = 1000;
    clockStop(key);
    clockPause('dialog', true);
    clockPause('dialog', false);
    now = 10000;
    vi.advanceTimersByTime(500);
    expect(onTimeout).not.toHaveBeenCalled();
  });

  it('R-4: another hand\'s key → undefined (no bogus 0 ms)', () => {
    clockShow(hand(5), () => true, () => {});
    now = 100;
    expect(clockStop(hand(5))).toBeUndefined();
  });

  it('R-5: the pause set is the single source; effect order does not matter', () => {
    const key = hand(null);
    clockPause('dialog', true); // before the hand is shown: applies to its clock
    clockShow(key, () => true, () => {});
    now = 1000;
    clockPause('dialog', false);
    now = 2000; // ran 1000 ms
    clockPause('view', true); // unmount, then the page is hidden while unmounted
    clockPause('hidden', true);
    now = 9000;
    clockShow(key, () => true, () => {}); // remount while still hidden: stays paused
    now = 12000;
    clockPause('hidden', false); // visible again
    now = 12500;
    expect(clockStop(key)).toEqual({ ms: 1500, expired: false });
  });
});

describe('code-review T-B: a mixed hand that followed the roll counts as good in the level gate', () => {
  it('Inaccuracy + followed roll is good for hardGood, accuracy keeps the real loss', async () => {
    const { windowStats } = await import('../src/lib/drillLevel');
    const s = windowStats([{ g: 'inaccuracy', l: 0.1, s: 5, h: true, f: true }]);
    expect(s.hardN).toBe(1);
    expect(s.hardGoodPct).toBe(100);
    expect(s.accuracy).toBeCloseTo(100 * (1 - 0.1 / 5)); // the real loss
    const t = windowStats([{ g: 'inaccuracy', l: 0.1, s: 5, h: true, f: false }]);
    expect(t.hardGoodPct).toBe(0);
  });
});
