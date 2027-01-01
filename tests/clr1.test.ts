// CLR-1 (cycle-2026-12-31 dogfood: player U-2 / U-3 / U-4, ux-critic D-3 / D-4): one verdict, one stage label, one
// number convention. Unit tests and grep guards; the browser checks are in qa/scripts/clr1-check.cjs.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { rng } from '../src/lib/cards';
import { defaultDrillConfig, DrillConfig, drillRecord, DrillScore, drillSeats, drillStageSettings, FT_BUBBLE_LABEL, DRILL_STAGE_LABELS, spotStageLabel, spotTableLabel } from '../src/lib/drill';
import { fieldSpot } from '../src/lib/drillField';
import { stageConfig } from '../src/lib/drillLevel';
import { pfdEven, pfdTopNote, scorePreflop } from '../src/lib/drillPreflop';
import { recordStageLabel, sessionReport, stageKeyOf } from '../src/lib/drillReport';
import { fmtBuyIns, fmtInt, fmtNum } from '../src/lib/format';
import { sitePreset, TableSize, withTableSize } from '../src/lib/tournament';

describe('B-94 (U-2): the verdict says when the named best is not the top EV of the table', () => {
  // U-2: SB limp, BB raise 3bb, Q2s 40bb ICM bubble: Fold 0, Call +0.18, All-in +0.20; the tie rule names Call best.
  const r = { evVsFold: [[0], [0.18], [0.2]], freq: [[0], [0.6], [0.4]], best: [1] };
  const labels = ['Fold', 'Call', 'All-in'];
  const actions = ['fold', 'call', 'allin'] as const;
  it('scorePreflop returns the top-EV action when it differs from best; the loss stays measured against best', () => {
    const s = scorePreflop(r, 0, 0);
    expect(s.best).toBe(1);
    expect(s.top).toBe(2);
    expect(s.lossBb).toBeCloseTo(0.18, 9);
  });
  it('no top when best is the highest EV', () => {
    expect(scorePreflop({ ...r, best: [2] }, 0, 0).top).toBeUndefined();
    expect(pfdTopNote(scorePreflop({ ...r, best: [2] }, 0, 0), labels, [...actions])).toBe('');
  });
  it('the Q2s case (Fold chosen) names the jam, its EV edge, the tie and what the loss is measured against', () => {
    const t = pfdTopNote(scorePreflop(r, 0, 0), labels, [...actions]);
    expect(t).toBe(' (EV của All-in cao hơn 0.02bb; solver chơi Call thường hơn, mô hình coi hai lựa chọn là ngang nhau, EV mất tính so với Call)');
  });
  it('chosen = best: the tie is still stated, without a loss clause', () => {
    expect(pfdTopNote(scorePreflop(r, 0, 1), labels, [...actions])).toBe(' (EV của All-in cao hơn 0.02bb; solver chơi Call thường hơn, mô hình coi hai lựa chọn là ngang nhau)');
  });
  it('chosen = the top-EV jam: never told it was wrong', () => {
    const s = scorePreflop(r, 0, 2);
    expect(s.lossBb).toBe(0);
    expect(pfdEven(s)).toBe(true);
    const t = pfdTopNote(s, labels, [...actions]);
    expect(t).toContain('EV cao nhất');
    expect(t).not.toContain('EV mất');
    expect(t).not.toMatch(/sai|tệ/);
  });
});

describe('B-95 (U-3): stage label, table label and players left agree', () => {
  const gg = sitePreset('gg');
  const cfg = (patch: Partial<DrillConfig> = {}): DrillConfig => ({ ...defaultDrillConfig(gg), ...patch });
  const sizes: TableSize[] = [6, 8, 9];
  for (const t of sizes) {
    const base = withTableSize(gg, t);
    for (const ftBubble of [true, false]) {
      it(`${t}-max ${ftBubble ? 'FT bubble' : 'final table'} (seeded draws)`, () => {
        const c = stageConfig(cfg({ tableSize: t }), ftBubble ? 3 : 4, base, ftBubble ? { stage: 'finalTable', ftBubble: true } : { stage: 'finalTable' });
        const st = drillStageSettings(base, c);
        const rand = rng(95 + t);
        for (let i = 0; i < 30; i++) {
          const sp = fieldSpot(base, c, st, rand);
          const seats = sp.game.stacks.length, left = sp.settings.playersLeft;
          const label = spotStageLabel(sp);
          if (label === FT_BUBBLE_LABEL) {
            // The final-table bubble: one table + 1 of the event (9 left at 8-max), split into the tables of drillSeats.
            expect(left).toBe(sp.settings.tableSize + 1);
            expect(seats).toBe(drillSeats(left, c));
            // The header names the event's table size, so "còn 9" never sits next to "5-max".
            expect(spotTableLabel(seats, sp.settings)).toBe(`bàn ${seats} người (giải ${t}-max)`);
          } else {
            expect(label).toBe(DRILL_STAGE_LABELS.finalTable);
            expect(left).toBeLessThanOrEqual(seats);
            expect(spotTableLabel(seats, sp.settings)).toMatch(/^(\d-max|Heads-up|bàn \d người \(giải \d-max\))$/);
          }
          expect(label === FT_BUBBLE_LABEL).toBe(ftBubble);
          expect(left).toBeLessThanOrEqual(sp.settings.tableSize + 1);
          // The session report files the hand under the label of the spot header (one function for both).
          const rec = drillRecord(sp, sp.candidates[0], 0, { action: 'fold', best: 'fold', evPlay: 0, evFold: 0, freqChosen: 1, lossBb: 0, stakeBb: 1, lossShare: 0, grade: 'best' } as DrillScore, 's');
          expect(recordStageLabel(rec)).toBe(label);
          const rep = sessionReport([rec]);
          expect(rep.byStage.find((g) => g.key === stageKeyOf(rec))?.label).toBe(label);
        }
      });
    }
  }
  it('the U-3 header: 9 left at 8-max is "bàn 5 người (giải 8-max)", not "5-max"', () => {
    expect(spotTableLabel(5, { tableSize: 8, playersLeft: 9 })).toBe('bàn 5 người (giải 8-max)');
    expect(spotTableLabel(8, { tableSize: 8, playersLeft: 500 })).toBe('8-max');
    expect(spotTableLabel(6, { tableSize: 8, playersLeft: 6 })).toBe('bàn 6 người (giải 8-max)');
  });
});

describe('B-96 (U-4): one number convention', () => {
  it('fmtInt / fmtNum / fmtBuyIns', () => {
    expect(fmtInt(1000)).toBe('1,000');
    expect(fmtInt(27888)).toBe('27,888');
    expect(fmtInt(151)).toBe('151');
    expect(fmtInt(1234.6)).toBe('1,235');
    expect(fmtNum(1234.567, 2)).toBe('1,234.57');
    expect(fmtBuyIns(27.888)).toBe('27.89');
    expect(fmtBuyIns(0.5)).toBe('0.50');
    expect(fmtBuyIns(0.001234)).toBe('0.00123');
    expect(fmtBuyIns(0)).toBe('0.00');
  });
  const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) ? [p] : [];
  });
  const src = files(join(__dirname, '../src'));
  // IcmTab.tsx belongs to the UX-3a package in flight (it is converted there / when it merges).
  const PENDING = new Set(['IcmTab.tsx']);
  it("no toLocaleString('vi-VN') outside the date helper (components/display.ts)", () => {
    const hits = src.filter((p) => !PENDING.has(p.split('/').pop()!) && !p.endsWith(join('components', 'display.ts')))
      .flatMap((p) => readFileSync(p, 'utf8').split('\n').map((l, i) => [p, i + 1, l] as const)).filter(([, , l]) => /toLocaleString\(\s*('vi-VN'|\))/.test(l));
    expect(hits.map(([p, i]) => `${p}:${i}`)).toEqual([]);
  });
});

describe('B-108 (D-4): one stat format', () => {
  it('no "bb/100" for a loss in the components', () => {
    const dir = join(__dirname, '../src/components');
    const hits = readdirSync(dir).filter((f) => /\.tsx?$/.test(f) && /bb\/100/.test(readFileSync(join(dir, f), 'utf8')));
    expect(hits).toEqual([]);
  });
  it('accuracy is shown as an integer: no accuracy.toFixed(1) in the components', () => {
    const dir = join(__dirname, '../src/components');
    const hits = readdirSync(dir).filter((f) => /\.tsx?$/.test(f) && /accuracy\.toFixed\(1\)/.test(readFileSync(join(dir, f), 'utf8')));
    expect(hits).toEqual([]);
  });
});
