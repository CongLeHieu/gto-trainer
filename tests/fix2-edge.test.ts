// FIX-2 tester: edge cases beyond tests/fix2.test.ts (B-17 pctShare, B-20/23 allSeated, B-21 titleStack,
// B-69 hero label, B-64 fieldRows, B-65 RNG rule / worst list).
import { describe, expect, it } from 'vitest';
import { rng } from '../src/lib/cards';
import {
  defaultDrillConfig, DrillConfig, DrillGrade, drillConfigErrors, drillRecord, DrillScore, drillStageSettings, DRILL_STAGES, generateSpot,
} from '../src/lib/drill';
import { RNG_RULE } from '../src/lib/drillRng';
import { sessionReport } from '../src/lib/drillReport';
import { generateDrillSpot } from '../src/lib/drillSatellite';
import { pctShare } from '../src/lib/format';
import { HAND_CLASSES } from '../src/lib/hands';
import { fieldRows, icmReport, realisticField } from '../src/lib/icm';
import { settingsHeroLabel, studyGames, StudyChoice, titleStack } from '../src/lib/study';
import { allSeated, allSeatedMsg, paidCount, sitePreset, TABLE_SIZES, withEventType, withFieldSize, withStage } from '../src/lib/tournament';

const idx = (l: string) => HAND_CLASSES.findIndex((h) => h.label === l);

describe('B-17 edge: pctShare', () => {
  it('values just under / at the rounding threshold', () => {
    expect(pctShare(0.0000499999)).toBe('<0.01%'); // toFixed alone would print 0.00%
    expect(pctShare(1e-300)).toBe('<0.01%');
    expect(pctShare(Number.MIN_VALUE)).toBe('<0.01%');
    expect(pctShare(0.0001)).toBe('0.01%');
    expect(pctShare(1)).toBe('100.00%');
  });
  it('other precisions', () => {
    expect(pctShare(0.004, 0)).toBe('<1%');
    expect(pctShare(0.005, 0)).toBe('1%');
    expect(pctShare(0.000004, 3)).toBe('<0.001%');
    expect(pctShare(0.000005, 3)).toBe('0.001%');
  });
  it('non-positive values never read "<"', () => {
    expect(pctShare(-0.00001)).not.toMatch(/^</);
    expect(pctShare(-0)).toBe('0.00%');
  });
});

describe('B-20 edge: allSeated', () => {
  const sat = withFieldSize(withEventType(sitePreset('gg'), 'satellite'), 100);
  it('every non-satellite event type is never allSeated, even with 2 left', () => {
    for (const ev of ['freezeout', 'reentry', 'rebuy', 'pko', 'ko', 'sng'] as const) {
      const s = withEventType(sitePreset('gg'), ev);
      expect(allSeated({ ...s, playersLeft: 2 }), ev).toBe(false);
    }
  });
  it('boundary seats / seats + 1, and paidCount = seats for a satellite', () => {
    expect(paidCount(sat)).toBe(sat.seats);
    expect(allSeated({ ...sat, playersLeft: sat.seats! })).toBe(true);
    expect(allSeated({ ...sat, playersLeft: sat.seats! + 1 })).toBe(false);
    expect(allSeated({ ...sat, playersLeft: Number.NaN })).toBe(false);
  });
  it('message uses players left and seat count', () => {
    expect(allSeatedMsg({ ...sat, playersLeft: 4 })).toContain('(4) đều có ghế (10)');
  });
});

describe('B-23 edge: satellite drill stages for every table size', () => {
  const sat = withFieldSize(withEventType(sitePreset('gg'), 'satellite'), 100);
  it('a stage has a config error iff its stage settings are allSeated (no PKO)', () => {
    for (const tableSize of TABLE_SIZES) {
      for (const stage of DRILL_STAGES) {
        const c: DrillConfig = { ...defaultDrillConfig(sat), tableSize, stage, pko: false };
        const seated = allSeated(drillStageSettings(sat, c));
        const errs = drillConfigErrors(c, sat);
        expect(errs.includes(allSeatedMsg(drillStageSettings(sat, c))), `${tableSize}-max ${stage}`).toBe(seated);
      }
    }
  });
  it('every satellite stage that passes config never generates an allSeated spot (40 seeds each)', () => {
    for (const tableSize of TABLE_SIZES) {
      for (const stage of DRILL_STAGES) {
        const c: DrillConfig = { ...defaultDrillConfig(sat), tableSize, stage, pko: false, stacks: 'random' };
        if (drillConfigErrors(c, sat).length) continue;
        for (let seed = 1; seed <= 40; seed++) {
          const sp = generateDrillSpot(sat, c, rng(seed));
          expect(allSeated(sp.settings), `${tableSize}-max ${stage} seed ${seed}`).toBe(false);
        }
      }
    }
  });
});

describe('B-21 edge: titleStack', () => {
  it('call node: effective = min(hero, opener)', () => {
    expect(titleStack([6, 20, 20], { action: 'call', hero: 2, opener: 0 }, true)).toBe('hiệu dụng 6bb (hero 20bb)');
    expect(titleStack([30, 20, 20], { action: 'call', hero: 2, opener: 0 }, true)).toBe('20bb');
  });
  it('open node: the shortest-stacked hero is the effective stack → plain', () => {
    expect(titleStack([5, 30, 30], { action: 'open', hero: 0, opener: 0 }, true)).toBe('5bb');
  });
  it('perSeat false never shows "hiệu dụng" even when stacks differ', () => {
    expect(titleStack([30, 30, 8], { action: 'open', hero: 0, opener: 0 }, false)).toBe('30bb');
  });
  it('fractional stacks are formatted with fmtBb (no long decimals)', () => {
    expect(titleStack([10.333333, 7.25], { action: 'open', hero: 0, opener: 0 }, true)).toBe('hiệu dụng 7.25bb (hero 10.33bb)');
  });
});

describe('B-69 edge: heads-up hero labels', () => {
  const choice = (patch: Partial<StudyChoice> = {}): StudyChoice => ({
    action: 'open', heroFromBb: null, openerFromBb: 1, stackSource: 'settings', uniformBb: 10, mode: 'chipEV', pko: false, ...patch,
  });
  it('HU: BB seat on open → SB with reason; SB seat on call → BB with reason', () => {
    const s = { ...sitePreset('gg'), buttonSeat: 1, stacks: [10, 10] };
    const label = (heroSeat: number, patch: Partial<StudyChoice> = {}) => {
      const x = { ...s, heroSeat };
      return settingsHeroLabel(x, studyGames(x, choice(patch), 'none'));
    };
    const labels = [label(1), label(2), label(1, { action: 'call' }), label(2, { action: 'call' })];
    expect(labels.filter((l) => l.includes('BB không open shove'))).toHaveLength(1);
    expect(labels.filter((l) => l.includes('SB không gặp shove'))).toHaveLength(1);
    // A label without an arrow never carries a reason.
    for (const l of labels) if (!l.includes('→')) expect(l).not.toMatch(/không/);
  });
});

describe('B-64 edge: fieldRows', () => {
  it('three groups merged into one: chip-weighted mean, summed count, members ascending', () => {
    const groups = [{ count: 2, stack: 10 }, { count: 3, stack: 20 }, { count: 5, stack: 40 }];
    const rows = fieldRows(groups, { groupEach: [0.1, 0.1, 0.1], groupMerge: [0, 0, 0], groupChipShare: [0.01, 0.02, 0.04] });
    expect(rows).toHaveLength(1);
    expect(rows[0].members).toEqual([0, 1, 2]);
    expect(rows[0].count).toBe(10);
    expect(rows[0].avgStack).toBeCloseTo((20 + 60 + 200) / 10, 12);
    expect(rows[0].chipShare).toBeCloseTo((0.02 + 0.06 + 0.2) / 10, 12);
    expect(rows[0].merged).toBe(true);
  });
  it('empty groups and groupMerge = -1 are handled (empty skipped, -1 = own row)', () => {
    const groups = [{ count: 0, stack: 10 }, { count: 4, stack: 15 }, { count: 6, stack: 25 }];
    const rows = fieldRows(groups, { groupEach: [0, 0.2, 0.3], groupMerge: [-1, 1, 2] });
    expect(rows.map((r) => [r.members, r.merged])).toEqual([[[1], false], [[2], false]]);
  });
  it('non-adjacent merge keeps the first member\'s position and each', () => {
    const groups = [{ count: 1, stack: 5 }, { count: 1, stack: 50 }, { count: 1, stack: 6 }];
    const rows = fieldRows(groups, { groupEach: [0.05, 0.4, 0.05], groupMerge: [0, 1, 0] });
    expect(rows.map((r) => r.members)).toEqual([[0, 2], [1]]);
    expect(rows[0].avgStack).toBeCloseTo(5.5, 12);
  });
  it('monotonic display + pool conservation on several merged fixtures (field sizes / stages)', () => {
    for (const fieldSize of [500, 1000, 3000]) {
      for (const stage of ['mid', 'nearBubble', 'bubble'] as const) {
        const s = withStage(withFieldSize(sitePreset('gg'), fieldSize), stage);
        const stacks = Array.from({ length: 8 }, (_, i) => s.avgStackBb * (0.4 + 0.2 * i));
        const others = realisticField(s.playersLeft - 8, s.avgStackBb);
        const rep = icmReport({ stacks, payouts: s.payouts, others });
        const rows = fieldRows(others, rep);
        const tag = `${fieldSize} ${stage} ${rep.method}`;
        const disp = [...stacks.map((x, i) => ({ x, ev: rep.equity[i] })), ...rows.map((r) => ({ x: r.avgStack, ev: r.each }))].sort((a, b) => a.x - b.x);
        for (let i = 1; i < disp.length; i++) expect(disp[i].ev, `${tag} ${JSON.stringify(disp)}`).toBeGreaterThanOrEqual(disp[i - 1].ev - 1e-12);
        const paid = s.payouts.slice(0, s.playersLeft).reduce((a, b) => a + b, 0);
        const total = rep.equity.reduce((a, b) => a + b, 0) + rows.reduce((a, r) => a + r.count * r.each, 0);
        expect(Math.abs(total - paid), tag).toBeLessThan(1e-9);
        expect(rows.reduce((a, r) => a + r.count, 0), tag).toBe(others.reduce((a, g) => a + g.count, 0));
      }
    }
  });
});

describe('B-65 edge', () => {
  it('RNG_RULE("call") uses the word everywhere and claims nothing about the hand', () => {
    const r = RNG_RULE('call');
    expect(r).toBe('nếu tay hỗn hợp: call khi RNG < tần suất call của solver (%), ngược lại fold; tay thuần: bỏ qua RNG');
    expect(r.startsWith('nếu')).toBe(true);
  });
  const gg = sitePreset('gg');
  const score = (grade: DrillGrade, lossBb: number): DrillScore => ({
    action: 'fold', best: 'play', evPlay: 0, evFold: 0, freqChosen: 0, lossBb, stakeBb: 1, lossShare: null, grade,
  });
  let clock = Date.parse('2026-12-11T10:00:00Z');
  const rec = (seed: number, grade: DrillGrade, loss: number) => {
    const sp = generateSpot(gg, { ...defaultDrillConfig(gg), tableSize: 8, stage: 'early', nodes: ['open'] }, rng(seed));
    return drillRecord(sp, sp.candidates[0], idx('72o'), score(grade, loss), 's1', new Date((clock += 60_000)), { tb: 5, ms: 2000 });
  };
  it('worst list: NaN loss and Best grades with a big loss are excluded; a blunder just over the band is kept', () => {
    const recs = [rec(11, 'blunder', Number.NaN), rec(12, 'best', 3), rec(13, 'mistake', 0.050001), rec(14, 'blunder', 2)];
    expect(sessionReport(recs).worst.map((r) => r.ev_loss_bb)).toEqual([2, 0.050001]);
  });
  it('worst list: a loss of exactly EV_TIE_BB is listed (gradeOf grades it Inaccuracy, QA FIX-2 R-3); just below is not', () => {
    const recs = [rec(15, 'inaccuracy', 0.05), rec(16, 'inaccuracy', 0.049999)];
    expect(sessionReport(recs).worst.map((r) => r.ev_loss_bb)).toEqual([0.05]);
  });
});
