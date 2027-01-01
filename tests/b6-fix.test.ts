// B-6 fixer: regressions for the QA B-6 findings (reviewer R-*, tester T-*, poker-critic P-*, performance F-*).
import { explainDecision } from '../src/lib/drillExplain';
import { describe, it, expect } from 'vitest';
import { rng } from '../src/lib/cards';
import { HAND_CLASSES } from '../src/lib/hands';
import {
  bountyMean, defaultDrillConfig, DrillConfig, drillBountyBb, drillConfigErrors, drillRecord, DrillSetupError, drillSettings, drillStageOf,
  drillStats, drawBounties, drawPlayersLeft, drillStageSettings, generateSpot, GRADE_LIMITS, handsPerSolve, hardClasses,
  heroDiffBb, heroUnit, ICM_STATIC_NOTE, mergeHistoryRows, OPEN_SHOVE_MAX_BB, openShoveOk, pickDrillNodes, readRecord, scoreDecision,
} from '../src/lib/drill';
import { bountyPayoff, solveMultiPushFold } from '../src/lib/pushfoldMulti';
import { bountyValue, paidOut, poolBuyIns } from '../src/lib/icm';
import { evBand, formatDiff, heroChipValue, shownFreq, studyReport, STUDY_SOLVE } from '../src/lib/study';
import { workerErrorMessage } from '../src/lib/workerError';
import { sitePreset, withEventType, withFieldSize, withStage } from '../src/lib/tournament';
import { m } from './helpers';

const N = 169;
const gg = sitePreset('gg');
const cfg = (patch: Partial<DrillConfig> = {}): DrillConfig => ({ ...defaultDrillConfig(gg), ...patch });
const idx = (l: string) => HAND_CLASSES.findIndex((h) => h.label === l);

describe('R-1 / T-1: fewer players left than seats', () => {
  it('Sit & Go bubble plays short-handed instead of failing (field 8 / 9 / 18)', () => {
    const sng = withEventType(gg, 'sng');
    for (const tableSize of [6, 7, 8, 9] as const) {
      const c = cfg({ stage: 'bubble', tableSize, model: 'icm' });
      expect(drillConfigErrors(c, sng)).toEqual([]);
      const sp = generateSpot(sng, c, rng(1));
      expect(sp.game.stacks.length).toBe(Math.min(tableSize, sp.settings.playersLeft));
      expect(sp.settings.playersLeft).toBeGreaterThanOrEqual(sp.game.stacks.length);
    }
    for (const field of [9, 18]) {
      const s = withFieldSize(withEventType(gg, 'freezeout'), field);
      const c = cfg({ stage: 'bubble', tableSize: 8, pko: false });
      expect(drillConfigErrors(c, s)).toEqual([]);
      expect(() => generateSpot(s, c, rng(2))).not.toThrow();
    }
  });
  it('settings errors are reported up front, and as a DrillSetupError (not a solver error) at generation', () => {
    const bad = { ...gg, ante: { ...gg.ante, amount: 5 } }; // ante above the solver's limit
    const c = cfg({ stage: 'bubble', model: 'icm' });
    expect(drillConfigErrors(c, bad)).toContain('Ante không hợp lệ');
    expect(() => generateSpot(bad, c, rng(1))).toThrow(DrillSetupError);
    expect(() => generateSpot(gg, cfg({ maxBb: 50 }))).toThrow(DrillSetupError);
  });
});

describe('T-2: error wording', () => {
  it('no double period, no "Bấm Thử lại để thử lại"', () => {
    const msg = workerErrorMessage('Không tìm được tình huống. Thử đổi stack.', 'Thử lại');
    expect(msg).not.toMatch(/\.\./);
    expect(msg).not.toMatch(/Thử lại để thử lại/);
    expect(msg).toMatch(/Bấm "Thử lại"\.$/);
    expect(workerErrorMessage('Failed to fetch dynamically imported module', 'Thử lại')).not.toMatch(/Thử lại để thử lại/);
    expect(workerErrorMessage('boom')).toBe('Lỗi khi giải: boom. Bấm "Giải".');
  });
});

describe('R-4: history merge', () => {
  it('rows saved while the history loaded are kept, duplicates (same id) dropped, newest first', () => {
    const row = (id: number | undefined, t: string) => ({ id, created_at: t });
    const loaded = [row(3, '2026-12-02T10:00:00Z'), row(1, '2026-12-01T10:00:00Z')];
    const added = [row(4, '2026-12-02T11:00:00Z'), row(3, '2026-12-02T10:00:00Z')];
    expect(mergeHistoryRows(loaded, added).map((r) => r.id)).toEqual([4, 3, 1]);
    expect(mergeHistoryRows([], added)).toHaveLength(2);
  });
});

describe('P-1: ICM losses in the hero\'s own chips; same limits at every stage', () => {
  const rep = (diffShare: number, chipValue: number, heroChipValue: number) => ({
    evAction: new Array<number>(N).fill(0.1 + diffShare), evFold: new Array<number>(N).fill(0.1), freq: new Array<number>(N).fill(0),
    chipValue, heroChipValue, mode: 'icm' as const,
  });
  it('loss / heroChipValue; falls back to the table chip value when the hero value is invalid', () => {
    const s = scoreDecision(rep(0.001, 0.002, 0.001), 0, 'fold');
    expect(s.lossBb).toBeCloseTo(1, 9); // 0.5bb at the table average, 1bb of the hero's chips
    expect(s.grade).toBe('blunder');
    expect(scoreDecision(rep(0.001, 0.002, NaN), 0, 'fold').lossBb).toBeCloseTo(0.5, 9);
    expect(heroUnit({ chipValue: 1, heroChipValue: 0.5, mode: 'chipEV' })).toBe(1);
  });
  it('GRADE_LIMITS has no stage factor', () => {
    expect(GRADE_LIMITS).toEqual({ correct: 0.05, inaccuracy: 0.3, mistake: 1 });
  });
});

describe('P-2 / P-6: bounty value as the solver counts it', () => {
  it('bountyPayoff = the cash paid now × buyIn; drillBountyBb divides by the hero unit', () => {
    const g = { bounty: { units: [1, 1], share: 0.5, progressive: 0.5, buyIn: 0.002 } };
    const v = bountyValue(1, g.bounty);
    expect(bountyPayoff(g, 1)).toBeCloseTo(v.cash * 0.002, 12);
    expect(drillBountyBb(g, { chipValue: 0.001, heroChipValue: 0.0005, mode: 'icm' })).toBeCloseTo(bountyPayoff(g, 1) / 0.0005, 9);
    expect(drillBountyBb({}, { chipValue: 1 })).toBeNull();
  });
  it('final table chipEV PKO: chips in play are the table stacks (not players left × stage average)', () => {
    const c = cfg({ stage: 'finalTable', tableSize: 8, pko: true, model: 'chipEV' });
    const sp = generateSpot(gg, c, rng(4));
    const sum = sp.game.stacks.reduce((a, b) => a + b, 0);
    expect(sp.settings.avgStackBb * sp.settings.playersLeft).toBeCloseTo(sum, 9);
    const { fieldSize, playersLeft, payouts } = sp.settings, prizes = poolBuyIns(fieldSize, 0.5) * (1 - paidOut(payouts, playersLeft, fieldSize).share), heads = 0.5 * playersLeft * bountyMean(fieldSize, playersLeft, 0.5);
    expect(sp.game.bounty!.buyIn).toBeCloseTo((sum / (prizes + heads)) * (1 - 2 / playersLeft), 9);
  });
});

describe('P-3: bounty sizes from field and players left, skewed, correlated with stack', () => {
  it('mean = (field / left)^progressive: ≈ 2.6 bubble, ≈ 3 ITM, ≈ 11 final table (1000 runners, 50%)', () => {
    expect(bountyMean(1000, 151, 0.5)).toBeCloseTo(2.57, 1);
    expect(bountyMean(1000, 113, 0.5)).toBeCloseTo(2.97, 1);
    expect(bountyMean(1000, 8, 0.5)).toBeCloseTo(11.2, 1);
    expect(bountyMean(1000, 8, 0)).toBe(1); // standard KO
    expect(bountyMean(1000, 1000, 0.5)).toBe(1);
  });
  it('draws: ≥ 1, mean near the target, bigger stacks carry bigger bounties', () => {
    const r = rng(7);
    let sumSmall = 0, sumBig = 0, all = 0, cnt = 0;
    for (let i = 0; i < 4000; i++) {
      const b = drawBounties([5, 15, 10, 10], 3, r);
      expect(b.every((x) => x >= 1 && Number.isInteger(x * 4))).toBe(true);
      sumSmall += b[0]; sumBig += b[1]; all += b.reduce((a, x) => a + x, 0); cnt += 4;
    }
    expect(all / cnt).toBeGreaterThan(2.4);
    expect(all / cnt).toBeLessThan(3.6);
    expect(sumBig).toBeGreaterThan(1.4 * sumSmall);
    expect(drawBounties([5, 6], 1, r)).toEqual([1, 1]);
  });
  it('a final-table PKO spot draws much bigger bounties than a bubble one', () => {
    const big = withFieldSize(gg, 1000);
    const avg = (stage: 'bubble' | 'finalTable') => {
      let s = 0, n = 0;
      for (let seed = 1; seed <= 30; seed++) for (const u of generateSpot(big, cfg({ stage, pko: true }), rng(seed)).game.bounty!.units) { s += u; n++; }
      return s / n;
    };
    expect(avg('finalTable')).toBeGreaterThan(2.5 * avg('bubble'));
  });
});

describe('P-4: hard hands are close decisions', () => {
  const fake = (diff: (h: number) => number, chipValue = 1, heroChipValue = 1, mode: 'chipEV' | 'icm' = 'chipEV') => {
    const diffBb = Array.from({ length: N }, (_, h) => diff(h));
    const freq = diffBb.map((d) => (d > 0 ? 1 : 0));
    return { diffBb, freq, band: freq.map((f, h) => evBand(f, diffBb[h])), shown: freq.map((f, h) => shownFreq(f, diffBb[h])), chipValue, heroChipValue, mode };
  };
  it('boundary hands more than HARD_EDGE_BB from the line are excluded', () => {
    const r = fake((h) => (HAND_CLASSES[h].type === 'offsuit' ? -3 : 3));
    expect(hardClasses(r)).toEqual([]);
    const near = fake((h) => (HAND_CLASSES[h].type === 'offsuit' ? -0.9 : 3));
    expect(hardClasses(near)).toContain(idx('AKo'));
    expect(hardClasses(near)).not.toContain(idx('AA'));
  });
  it('ICM: measured in the hero\'s chips (0.4bb at the table average = 0.8bb of a hero at half the chip value)', () => {
    const r = fake((h) => (h === idx('72o') ? -0.4 : 3), 0.002, 0.001, 'icm');
    expect(heroDiffBb(r, idx('72o'))).toBeCloseTo(-0.8, 9);
    expect(hardClasses(r)).toContain(idx('72o')); // 0.8bb, on the boundary: still hard
    const far = fake((h) => (h === idx('72o') ? -0.6 : 3), 0.002, 0.001, 'icm'); // 1.2bb of the hero's chips
    expect(hardClasses(far)).not.toContain(idx('72o'));
  });
  it('solved spot: no hard class is a Blunder-sized decision', () => {
    for (let seed = 1; seed <= 3; seed++) {
      const sp = generateSpot(gg, cfg({ stage: 'early', tableSize: 6, pko: false }), rng(seed));
      const res = solveMultiPushFold(m, sp.game, STUDY_SOLVE);
      const [r] = pickDrillNodes(sp.candidates, (n) => studyReport(m, sp.game, res, n), 1);
      for (const h of hardClasses(r)) expect(Math.abs(heroDiffBb(r, h))).toBeLessThanOrEqual(1);
    }
  });
});

describe('P-5: players left near the bubble', () => {
  it('bubble: paid + 1 up to ≈ 1.1 × paid, varied; ITM: 0.6 × paid … paid (B-88)', () => {
    const big = withFieldSize(gg, 1000);
    const s = drillStageSettings(big, cfg({ stage: 'bubble' }));
    const paid = s.payouts.length;
    const r = rng(3);
    const seen = new Set<number>();
    for (let i = 0; i < 200; i++) {
      const left = drawPlayersLeft(s, 'bubble', r);
      expect(left).toBeGreaterThanOrEqual(paid + 1);
      expect(left).toBeLessThanOrEqual(Math.round(1.1 * paid));
      seen.add(left);
    }
    expect(seen.size).toBeGreaterThan(5);
    const itm = drillStageSettings(big, cfg({ stage: 'itm' }));
    for (let i = 0; i < 200; i++) {
      const left = drawPlayersLeft(itm, 'itm', r);
      expect(left).toBeGreaterThanOrEqual(Math.round(0.6 * paid));
      expect(left).toBeLessThanOrEqual(paid);
    }
  });
  it('ICM feedback note about the static model (no blind pressure / FGS)', () => {
    expect(ICM_STATIC_NOTE).toMatch(/không FGS/);
  });
});

describe('P-7: FT bubble setting drills the final table', () => {
  it('drillStageOf(ftBubble) = finalTable', () => {
    expect(drillStageOf('ftBubble')).toBe('finalTable');
    expect(defaultDrillConfig(withStage(gg, 'ftBubble')).stage).toBe('finalTable');
  });
});

describe('P-8: % Best/Correct and hard-hand results', () => {
  it('drillStats counts good grades and hard-dealt hands (spot.hard)', () => {
    const row = (grade: 'best' | 'correct' | 'mistake', hard?: boolean) => ({ grade, ev_loss_bb: 0, stake_bb: 1, ev_loss_icm: null, spot: hard === undefined ? undefined : { hard } });
    const s = drillStats([row('best', true), row('mistake', true), row('correct', false), row('mistake')]);
    expect(s.goodPct).toBe(50);
    expect([s.hardN, s.hardGood]).toEqual([2, 1]);
    expect(drillStats([]).goodPct).toBe(0);
  });
  it('drillRecord stores the hard flag', () => {
    const sp = generateSpot(gg, cfg({ stage: 'early', tableSize: 6, pko: false }), rng(1));
    const res = solveMultiPushFold(m, sp.game, STUDY_SOLVE);
    const [r] = pickDrillNodes(sp.candidates, (n) => studyReport(m, sp.game, res, n), 1);
    const s = scoreDecision(r, 0, 'fold');
    expect(drillRecord(sp, r.node, 0, s, 'x', new Date(), { hard: true }).spot.hard).toBe(true);
    expect(drillRecord(sp, r.node, 0, s, 'x').spot.hard).toBeUndefined();
  });
});

describe('P-9: no deep open shoves from early positions', () => {
  it('openShoveOk: BTN / SB always; UTG..CO only up to OPEN_SHOVE_MAX_BB effective', () => {
    const stacks = [15, 15, 15, 15, 15, 15]; // UTG HJ CO BTN SB BB
    expect([0, 1, 2, 3, 4].map((h) => openShoveOk(stacks, h))).toEqual([false, false, false, true, true]);
    expect(openShoveOk([20, 10, 10, 10, 10, 10], 0)).toBe(true); // effective 10bb
    expect(openShoveOk([20, 20], 0)).toBe(true); // heads-up SB
  });
  it('generated open candidates respect the cap', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const sp = generateSpot(gg, cfg({ nodes: ['open'], tableSize: 9, minBb: 10, maxBb: 20 }), rng(seed));
      expect(sp.candidates.length).toBeGreaterThan(0);
      for (const x of sp.candidates) expect(openShoveOk(sp.game.stacks, x.hero)).toBe(true);
    }
    expect(OPEN_SHOVE_MAX_BB).toBe(12);
  });
});

describe('F-1: several hands per ICM solve', () => {
  it('pickDrillNodes returns up to count drillable reports in candidate order', () => {
    const nodes = [0, 1, 2, 3].map((h) => ({ action: 'open' as const, hero: h, opener: h }));
    const marks = [{ rare: false, forced: false, id: 0 }, { rare: true, forced: false, id: 1 }, { rare: false, forced: false, id: 2 }, { rare: false, forced: false, id: 3 }];
    let calls = 0;
    const out = pickDrillNodes(nodes, (n) => { calls++; return marks[n.hero]; }, 2);
    expect(out.map((x) => x.id)).toEqual([0, 2]);
    expect(calls).toBe(3); // lazy: stops once enough are found
    expect(handsPerSolve('icm')).toBeGreaterThan(1);
    expect(handsPerSolve('chipEV')).toBe(1);
  });
});

describe('tester notes: storage clamps', () => {
  it('readRecord rejects absurd values from edited storage', () => {
    const base = { session_id: 's', stage: 'early', node: 'open', hand: 'AA', action: 'fold', grade: 'blunder', ev_loss_bb: 1, stake_bb: 1, ev_loss_icm: null, spot: {}, created_at: 'x' };
    expect(readRecord(base)).not.toBeNull();
    expect(readRecord({ ...base, ev_loss_bb: 1e308 })).toBeNull();
    expect(readRecord({ ...base, stake_bb: 1001 })).toBeNull();
    expect(readRecord({ ...base, ev_loss_icm: 2 })).toBeNull();
  });
});

describe('explanation uses the hero units', () => {
  it('the "≈ hoà EV" line follows heroDiffBb', () => {
    const sp = generateSpot(gg, cfg({ stage: 'finalTable', tableSize: 6, pko: false, nodes: ['call'] }), rng(7));
    const res = solveMultiPushFold(m, sp.game, STUDY_SOLVE);
    const [r] = pickDrillNodes(sp.candidates, (n) => studyReport(m, sp.game, res, n), 1);
    for (let h = 0; h < N; h++) {
      const tie = explainDecision(r, h, null, null).some((t) => /hoà EV|ngang EV/.test(t)); // B-65(a): call nodes say "ngang EV"
      expect(tie).toBe(Math.abs(heroDiffBb(r, h)) < 0.05);
    }
  });
  it('drillSettings keeps players left when given', () => {
    const s = drillSettings(gg, cfg({ stage: 'bubble', tableSize: 6 }), [5, 6, 7, 8, 9, 10], undefined, 160);
    expect(s.playersLeft).toBe(160);
  });
});

describe('code review: near-zero hero chip value (satellite)', () => {
  it('heroUnit falls back to the table chip value when the hero value is absent (NaN) and keeps a small real one', () => {
    // The rounding-noise threshold now lives in study.ts heroChipValue, which gives NaN for it (see the next test).
    expect(heroUnit({ chipValue: 0.01, heroChipValue: NaN, mode: 'icm' })).toBe(0.01);
    expect(heroUnit({ chipValue: 0.01, heroChipValue: Infinity, mode: 'icm' })).toBe(0.01);
    expect(heroUnit({ chipValue: 0.01, heroChipValue: 2e-6, mode: 'icm' })).toBe(2e-6);
  });
  it('heroChipValue is NaN (absent) when every player left is paid the same (rounding noise), finite otherwise', () => {
    const ante = { type: 'bb' as const, amount: 1 };
    // Satellite with a seat for everyone (equal prizes), and the same with a 1e-12 smaller last prize: the hero's
    // marginal chip value is 0 / rounding noise, far below 1e-6 × the table's average.
    expect(heroChipValue({ stacks: [10, 12, 8, 15], ante, mode: 'icm', payouts: [0.25, 0.25, 0.25, 0.25] }, 1)).toBeNaN();
    expect(heroChipValue({ stacks: [10, 12, 8], ante, mode: 'icm', payouts: [1 / 3, 1 / 3, 1 / 3 - 1e-12] }, 0)).toBeNaN();
    const real = heroChipValue({ stacks: [10, 12, 8], ante, mode: 'icm', payouts: [0.5, 0.3, 0.2] }, 0);
    expect(Number.isFinite(real) && real > 0).toBe(true);
  });
  it('formatDiff treats a non-finite hero chip value as absent (no "chip hero" part)', () => {
    for (const hc of [NaN, Infinity, undefined]) {
      const t = formatDiff({ mode: 'icm', chipValue: 0.01, heroChipValue: hc }, 0.5, 100);
      expect(t).not.toMatch(/chip hero|NaN|Infinity/);
      expect(t).toMatch(/\(≈ \+0\.50bb\)$/);
    }
    expect(formatDiff({ mode: 'icm', chipValue: 0.01, heroChipValue: 0.005 }, 0.5, 100)).toMatch(/≈ \+1\.00bb chip hero\)$/);
  });
  it('drillRecord caps EV loss / stake at the DB limit, so the row is saved and readRecord keeps it', () => {
    const sp = generateSpot(gg, cfg({ stage: 'early', tableSize: 6, pko: false }), rng(1));
    const res = solveMultiPushFold(m, sp.game, STUDY_SOLVE);
    const [r] = pickDrillNodes(sp.candidates, (n) => studyReport(m, sp.game, res, n), 1);
    const s = { ...scoreDecision(r, 0, 'fold'), lossBb: 5e15, stakeBb: 5e15 };
    const rec = drillRecord(sp, r.node, 0, s, 'x');
    expect([rec.ev_loss_bb, rec.stake_bb]).toEqual([1000, 1000]);
    expect(readRecord(JSON.parse(JSON.stringify(rec)))).not.toBeNull();
  });
});
