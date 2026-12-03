// T-B / T-3: speed mode / timebank — timeout scoring, decision time, the pausable countdown, stats and report.
import { describe, expect, it } from 'vitest';
import { rng as seeded } from '../src/lib/cards';
import { defaultDrillConfig, drillRecord, drillStats, generateSpot, GRADES } from '../src/lib/drill';
import { adaptStep, defaultLevelState, windowStats } from '../src/lib/drillLevel';
import { isTimeout, sessionReport } from '../src/lib/drillReport';
import {
  decisionMs, DEFAULT_TIMEBANK_S, elapsed, MS_CAP, remaining, setPause, startCountdown, TIMEBANK_CHOICES, TIMEOUT_LINE, timeoutScore, worseAction,
} from '../src/lib/drillTimebank';
import { HAND_CLASSES } from '../src/lib/hands';
import { sitePreset } from '../src/lib/tournament';

const N = 169;
const idx = (l: string) => HAND_CLASSES.findIndex((h) => h.label === l);
const evr = (evAction: number, evFold: number, freq = 0.5) => ({
  evAction: new Array<number>(N).fill(evAction), evFold: new Array<number>(N).fill(evFold), freq: new Array<number>(N).fill(freq),
  chipValue: 1, mode: 'chipEV' as const,
});

describe('timeout scoring', () => {
  it('the recorded action is the worse-EV action; exact tie → fold', () => {
    expect(worseAction(evr(12, 10), 0)).toBe('fold');
    expect(worseAction(evr(9, 10), 0)).toBe('play');
    expect(worseAction(evr(10, 10), 0)).toBe('fold');
  });
  it('loss = the worse action\'s EV loss; grade = gradeOf(loss) but at least Inaccuracy', () => {
    const big = timeoutScore(evr(12, 10), 0);
    expect(big.action).toBe('fold');
    expect(big.lossBb).toBeCloseTo(2, 9);
    expect(big.grade).toBe('blunder');
    const tie = timeoutScore(evr(10, 10), 0);
    expect(tie.lossBb).toBe(0);
    expect(tie.grade).toBe('inaccuracy');
    const tiny = timeoutScore(evr(10.01, 10, 0.5), 0); // a mixed hand would be Correct when answered
    expect(tiny.grade).toBe('inaccuracy');
    expect(tiny.lossBb).toBeCloseTo(0.01, 9);
  });
  it('a timeout is never Best or Correct', () => {
    const rand = seeded(1);
    for (let i = 0; i < 300; i++) {
      const g = timeoutScore(evr(10 + (rand() - 0.5) * 4, 10, rand()), 0).grade;
      expect(GRADES.indexOf(g)).toBeGreaterThanOrEqual(GRADES.indexOf('inaccuracy'));
    }
  });
  it('feedback line', () => {
    expect(TIMEOUT_LINE('fold')).toBe('Hết giờ: tính như hành động tệ hơn (theo EV): fold.'); // QA T-B P-7
  });
});

describe('decision time', () => {
  it('whole ms, capped at 600,000', () => {
    expect(decisionMs(1234.6)).toBe(1235);
    expect(decisionMs(-5)).toBe(0);
    expect(decisionMs(1e9)).toBe(MS_CAP);
    expect(decisionMs(NaN)).toBe(MS_CAP);
    expect(MS_CAP).toBe(600_000);
  });
  it('choices 5 / 8 / 10 / 15 s, default 8', () => {
    expect([...TIMEBANK_CHOICES]).toEqual([5, 8, 10, 15]);
    expect(DEFAULT_TIMEBANK_S).toBe(8);
  });
});

describe('pausable countdown (fake times)', () => {
  it('runs from the start time', () => {
    const c = startCountdown(8000, 1000);
    expect(elapsed(c, 4000)).toBe(3000);
    expect(remaining(c, 4000)).toBe(5000);
    expect(remaining(c, 99999)).toBe(0);
  });
  it('pauses while hidden / settings open; runs only when no reason is set', () => {
    let c = startCountdown(8000, 0);
    c = setPause(c, 'hidden', true, 2000);
    expect(remaining(c, 10000)).toBe(6000);
    c = setPause(c, 'dialog', true, 3000);
    c = setPause(c, 'hidden', false, 4000);
    expect(remaining(c, 9000)).toBe(6000); // still paused by the dialog
    c = setPause(c, 'dialog', false, 9000);
    expect(remaining(c, 10000)).toBe(5000);
    expect(setPause(c, 'dialog', false, 11000)).toBe(c); // no change
  });
  it('starts paused when a pause reason is already active (page hidden when the cards render)', () => {
    let c = startCountdown(5000, 0, ['hidden']);
    expect(remaining(c, 60000)).toBe(5000);
    c = setPause(c, 'hidden', false, 60000);
    expect(remaining(c, 61000)).toBe(4000);
  });
  it('a stopwatch (no timebank) never runs out', () => {
    const c = startCountdown(Infinity, 0);
    expect(remaining(c, 1e9)).toBe(Infinity);
    expect(elapsed(c, 1234)).toBe(1234);
  });
});

describe('records, adaptive window, stats and report', () => {
  const gg = sitePreset('gg');
  const sp = generateSpot(gg, defaultDrillConfig(gg), seeded(9));
  const node = sp.candidates[0];
  const t0 = Date.parse('2026-12-03T10:00:00Z');
  const s = timeoutScore(evr(12, 10), 0);
  const timedOut = drillRecord(sp, node, idx('AA'), s, 's', new Date(t0), { hard: false, level: 4, timeout: true, tb: 8, ms: 8000 });
  const answered = drillRecord(sp, node, idx('KK'), { ...s, action: 'play', lossBb: 0, grade: 'best' }, 's', new Date(t0 + 5000), { hard: true, level: 4, tb: 8, ms: 2000 });
  const plain = drillRecord(sp, node, idx('QQ'), { ...s, action: 'play', lossBb: 0, grade: 'best' }, 's', new Date(t0 + 9000), { hard: true, level: 2, ms: 3000 });
  it('a timeout record: action column holds the worse action, spot.timeout, tb and ms', () => {
    expect(timedOut.action).toBe('fold');
    expect(timedOut.spot).toMatchObject({ timeout: true, tb: 8, ms: 8000 });
    expect('timeout' in answered.spot).toBe(false);
    expect(isTimeout(timedOut)).toBe(true);
    expect(isTimeout(answered)).toBe(false);
  });
  it('timeouts count in the adaptive window (as hard decisions)', () => {
    const st = { ...defaultLevelState(), level: 4 as const };
    const x = adaptStep(st, timedOut);
    expect(x.state.window).toHaveLength(1);
    expect(x.state.window[0].t).toBe(true);
    const w = windowStats(x.state.window);
    expect([w.hardN, w.hardGood, w.timeouts]).toEqual([1, 0, 1]);
  });
  it('stats: "Thời gian TB" over every answer with ms, "Hết giờ: n" over timed hands', () => {
    const st = drillStats([timedOut, answered, plain]);
    expect(st.avgMs).toBeCloseTo((8000 + 2000 + 3000) / 3, 9);
    expect([st.msN, st.timedN, st.timeouts]).toEqual([3, 2, 1]);
    expect(Number.isNaN(drillStats([]).avgMs)).toBe(true);
  });
  it('the session report carries them; replays are excluded from its headline', () => {
    const replay = drillRecord(sp, node, idx('JJ'), s, 's', new Date(t0 + 20000), { hard: true, replay: true, ms: 60000 });
    const rep = sessionReport([timedOut, answered, plain, replay]);
    expect(rep.stats.timeouts).toBe(1);
    expect(rep.stats.msN).toBe(3);
    expect(rep.worst[0]).toBe(timedOut);
    expect(rep.byLevel.find((g) => g.key === '4')?.stats.n).toBe(2);
  });
});
