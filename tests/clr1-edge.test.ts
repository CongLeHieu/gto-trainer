// CLR-1 tester edge cases (qa/reports/CLR-1/tester.md): tie note rounding, top-EV ties, number helpers at their limits,
// stage / table labels for the table sizes tests/clr1.test.ts does not draw (7-max, heads-up).
import { describe, expect, it } from 'vitest';
import { rng } from '../src/lib/cards';
import { defaultDrillConfig, DrillConfig, DRILL_STAGE_LABELS, drillSeats, drillStageSettings, FT_BUBBLE_LABEL, spotStageLabel, spotTableLabel, stageLabelOf } from '../src/lib/drill';
import { fieldSpot } from '../src/lib/drillField';
import { stageConfig } from '../src/lib/drillLevel';
import { pfdTopNote, scorePreflop } from '../src/lib/drillPreflop';
import { fmtBuyIns, fmtInt, fmtNum } from '../src/lib/format';
import { sitePreset, TableSize, withTableSize } from '../src/lib/tournament';

const labels = ['Fold', 'Call', 'All-in 50bb'];
const actions = ['fold', 'call', 'allin'] as const;
const report = (ev: number[], best: number) => ({ evVsFold: ev.map((e) => [e]), freq: [[0], [0.55], [0.45]], best: [best] });

describe('B-94 edge: the top-EV note', () => {
  it('an exact EV tie with the named best is not a "top" (strict >)', () => {
    expect(scorePreflop(report([0, 0.33, 0.33], 1), 0, 0).top).toBeUndefined();
  });
  it('the top is the highest of several actions above best', () => {
    const s = scorePreflop({ evVsFold: [[0], [0.1], [0.15], [0.2]], freq: [[0], [0.5], [0.3], [0.2]], best: [1] }, 0, 0);
    expect(s.top).toBe(3);
  });
  // Reproduced in the browser (qa/scripts/clr1-tester-tie.cjs, 50bb chipEV): "All-in 50bb EV cao hơn 0.00bb nhưng đặt cả
  // stack" next to a table showing Call +0.33bb and All-in +0.33bb. A difference that rounds to 0.00 should not be
  // announced as "higher" (no note, or "≈ 0.00bb" / "< 0.01bb").
  it('an edge that rounds to 0.00bb is not shown as "EV cao hơn 0.00bb"', () => {
    const t = pfdTopNote(scorePreflop(report([0, 0.331, 0.3312], 1), 0, 0), labels, [...actions]);
    expect(t).not.toContain('cao hơn 0.00bb');
  });
  it('chosen = top, best within the tie: no loss, the jam is never called wrong', () => {
    const s = scorePreflop(report([0, 0.18, 0.2], 1), 0, 2);
    expect(s.lossBb).toBe(0);
    expect(pfdTopNote(s, labels, [...actions])).toBe(' (EV cao nhất bảng, hơn Call 0.02bb; mô hình coi hai lựa chọn là ngang nhau, solver chơi Call thường hơn)');
  });
  it('a non-jam top (4-bet to size) does not say "đặt cả stack"', () => {
    const s = scorePreflop({ evVsFold: [[0], [0.03], [0.04]], freq: [[0.1], [0.85], [0.05]], best: [1] }, 0, 0);
    const t = pfdTopNote(s, ['Fold', 'Call', '4-bet 17.5bb'], ['fold', 'call', 'raise']);
    expect(t).toBe(' (EV của 4-bet 17.5bb cao hơn 0.01bb; solver chơi Call thường hơn, mô hình coi hai lựa chọn là ngang nhau, EV mất tính so với Call)');
  });
  it('without the action list the jam clause is left out', () => {
    expect(pfdTopNote(scorePreflop(report([0, 0.18, 0.2], 1), 0, 0), labels)).not.toContain('đặt cả stack');
  });
});

describe('B-96 edge: number helpers', () => {
  it('fmtInt: negatives, millions, rounding half up', () => {
    expect(fmtInt(-1234)).toBe('-1,234');
    expect(fmtInt(1_000_000)).toBe('1,000,000');
    expect(fmtInt(999.5)).toBe('1,000');
    expect(fmtInt(0)).toBe('0');
  });
  it('fmtNum keeps at most d decimals and drops trailing zeros', () => {
    expect(fmtNum(2.5, 2)).toBe('2.5');
    expect(fmtNum(12345.678, 1)).toBe('12,345.7');
  });
  it('fmtBuyIns: never more than 2 decimals at or above 0.01, 3 significant digits below', () => {
    expect(fmtBuyIns(0.0099999)).toBe('0.01');
    expect(fmtBuyIns(0.01)).toBe('0.01');
    expect(fmtBuyIns(-0.001234)).toBe('-0.00123');
    expect(fmtBuyIns(1234.5678)).toBe('1,234.57');
    for (const x of [0.0123, 0.456, 3.14159, 27.888, 999.999]) expect(fmtBuyIns(x)).toMatch(/^[\d,]+(\.\d{1,2})?$/);
  });
});

describe('B-95 edge: labels for 7-max and heads-up, and stages other than the final table', () => {
  const gg = sitePreset('gg');
  const cfg = (patch: Partial<DrillConfig> = {}): DrillConfig => ({ ...defaultDrillConfig(gg), ...patch });
  for (const t of [7, 2] as TableSize[]) {
    for (const ftBubble of [true, false]) {
      it(`${t}-max ${ftBubble ? 'FT bubble' : 'final table'}: players left vs seats vs label`, () => {
        const base = withTableSize(gg, t);
        const c = stageConfig(cfg({ tableSize: t }), ftBubble ? 3 : 4, base, ftBubble ? { stage: 'finalTable', ftBubble: true } : { stage: 'finalTable' });
        const st = drillStageSettings(base, c);
        const rand = rng(700 + t);
        for (let i = 0; i < 20; i++) {
          const sp = fieldSpot(base, c, st, rand);
          const seats = sp.game.stacks.length, left = sp.settings.playersLeft;
          expect(seats).toBeLessThanOrEqual(t);
          expect(left).toBeLessThanOrEqual(t + 1);
          if (spotStageLabel(sp) === FT_BUBBLE_LABEL) {
            expect(left).toBe(t + 1);
            expect(seats).toBe(drillSeats(left, c));
          } else expect(left).toBeLessThanOrEqual(seats);
        }
      });
    }
  }
  it('stageLabelOf: more players than seats is a bubble only at the final table', () => {
    expect(stageLabelOf('bubble', 200, 8)).toBe(DRILL_STAGE_LABELS.bubble);
    expect(stageLabelOf('itm', 120, 8)).toBe(DRILL_STAGE_LABELS.itm);
    expect(stageLabelOf('finalTable', 9, 8)).toBe(FT_BUBBLE_LABEL);
    expect(stageLabelOf('finalTable', 8, 8)).toBe(DRILL_STAGE_LABELS.finalTable);
  });
  it('spotTableLabel: split tables name the event size, and so does a short-handed final table (B-124)', () => {
    expect(spotTableLabel(5, { tableSize: 9, playersLeft: 10 })).toBe('bàn 5 người (giải 9-max)');
    expect(spotTableLabel(2, { tableSize: 2, playersLeft: 3 })).toBe('Heads-up');
    expect(spotTableLabel(3, { tableSize: 9, playersLeft: 3 })).toBe('bàn 3 người (giải 9-max)');
  });
});
