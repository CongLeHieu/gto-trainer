// CLR-1 QA round fixes (qa/reports/CLR-1/fixer.md): B-94 verdict note (reviewer R-1 / R-4, poker-critic P-1 / P-2,
// realism R-3, tester T-1), replay table size (reviewer R-2), report stage of "Bàn của tôi" records (R-3), number
// helpers (perf F-1, reviewer R-5 / R-7, ux D-2).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { defaultDrillConfig, drillRecord, DrillRecord, DrillScore, drillSeats, drillStageSettings, spotTableLabel } from '../src/lib/drill';
import { fieldSpot } from '../src/lib/drillField';
import { dealable, nodesOfKind, pfdEven, pfdTopNote, PFD_KINDS, scorePreflop, TOP_NOTE_BB, usableReport, actionLabels } from '../src/lib/drillPreflop';
import { recordStageLabel, replaySpot, sessionReport, stageKeyOf } from '../src/lib/drillReport';
import { fmtBuyIns, fmtFloor, fmtInt, fmtNum } from '../src/lib/format';
import { decodeOpener, evaluateDecoded } from '../src/lib/preflopGrid';
import { PREFLOP_GRID_ID } from '../src/lib/preflopGridId';
import { preflopEquities } from '../src/lib/preflopStudy';
import { rng } from '../src/lib/cards';
import { sitePreset, TableSize, withTableSize } from '../src/lib/tournament';
import { m } from './helpers';

const labels = ['Fold', 'Call', 'All-in 50bb'];
const actions = ['fold', 'call', 'allin'] as const;
const rep = (ev: number[], best: number, extra = {}) => ({ evVsFold: ev.map((e) => [e]), freq: [[0], [0.55], [0.45]], best: [best], ...extra });

describe('B-94 fix: the top-EV note', () => {
  it('a gap of 1e-6 is no top and no note (never "cao hơn 0.00bb")', () => {
    const s = scorePreflop(rep([0, 0.33, 0.33 + 1e-6], 1), 0, 0);
    expect(s.top).toBeUndefined();
    expect(pfdTopNote(s, labels, [...actions])).toBe('');
  });
  it('a gap at the threshold is a top; its note shows at least 0.01bb', () => {
    const s = scorePreflop(rep([0, 0.33, 0.33 + TOP_NOTE_BB], 1), 0, 0);
    expect(s.top).toBe(2);
    expect(pfdTopNote(s, labels, [...actions])).toContain('cao hơn 0.01bb');
  });
  it('chosen = top: pfdEven, the "best" wording without a loss', () => {
    const s = scorePreflop(rep([0, 0.18, 0.2], 1), 0, 2);
    expect(s.lossBb).toBe(0);
    expect(pfdEven(s)).toBe(true);
    expect(pfdTopNote(s, labels, [...actions])).not.toMatch(/EV mất|tốt nhất là/);
  });
  it('a choice within TOP_NOTE_BB of best (not the top) is even too: "ngang", no 0.00bb loss line', () => {
    const s = scorePreflop({ evVsFold: [[0], [0.2], [0.2 - 1e-4]], freq: [[0], [0.6], [0.4]], best: [1] }, 0, 2);
    expect(pfdEven(s)).toBe(true);
    expect(pfdTopNote(s, labels, [...actions])).toBe(' (ngang Call: EV chênh dưới 0.01bb)');
  });
  it('a real loss is not even', () => {
    expect(pfdEven(scorePreflop(rep([0, 0.18, 0.2], 1), 0, 0))).toBe(false);
  });
  it('"đặt cả stack" only when the deep-stack rule named best', () => {
    const general = pfdTopNote(scorePreflop(rep([0, 0.18, 0.2], 1), 0, 0), labels, [...actions]);
    expect(general).not.toContain('đặt cả stack');
    expect(general).toContain('solver chơi Call thường hơn');
    const deep = scorePreflop(rep([0, 0.18, 0.2], 1, { bestDeep: [true] }), 0, 0);
    expect(deep.deep).toBe(true);
    expect(pfdTopNote(deep, labels, [...actions])).toBe(' (EV của All-in 50bb cao hơn 0.02bb nhưng phải đặt cả stack; ở độ sâu này mô hình dạy cách chơi nhỏ hơn, mô hình coi hai lựa chọn là ngang nhau, EV mất tính so với Call)');
  });

  // The shipped grid (reviewer R-1 sweep: 487 of 1,111 notes printed "0.00bb"; poker-critic P-2: the stack clause at 15–25bb).
  it('shipped grid 15bb and 40bb: no note shows 0.00bb; the stack clause only from the deep rule (never at 15bb)', () => {
    const dir = new URL(`../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
    let notes = 0, deepNotes = 0;
    for (const stack of [15, 40]) {
      const file = JSON.parse(readFileSync(new URL(`pf-bb1-ring-o2-s${stack}.json`, dir), 'utf8'));
      for (const o of file.openers.slice(0, 3)) {
        const res = evaluateDecoded(m, decodeOpener(file, o.k, undefined, o.limp));
        const eqs = preflopEquities(m, res);
        for (const [kind] of PFD_KINDS) for (const node of nodesOfKind(res.n, kind).filter((x) => x.opener === res.k)) {
          const u = usableReport(res, node, eqs);
          if (!u) continue;
          const r = u.r, lb = actionLabels(r);
          for (let h = 0; h < 169; h++) {
            if (!dealable(r, h)) continue;
            const s = scorePreflop(r, h, r.best[h]);
            const t = pfdTopNote(s, lb, r.actions);
            if (!t) continue;
            notes++;
            expect(t).not.toContain('0.00bb');
            if (t.includes('đặt cả stack')) {
              deepNotes++;
              expect(stack).toBe(40);
              expect(r.bestDeep?.[h]).toBe(true);
            }
          }
        }
      }
    }
    expect(notes).toBeGreaterThan(0);
    expect(deepNotes).toBeGreaterThan(0);
    expect(deepNotes).toBeLessThan(notes);
  }, 120_000);
});

const score: DrillScore = {
  action: 'fold', best: 'play', grade: 'mistake', lossBb: 1.2, stakeBb: 1.2, lossShare: null, freqChosen: 0, evPlay: 0, evFold: 0,
} as unknown as DrillScore;

describe('R-2 fix: "Drill lại" keeps the event table size', () => {
  const gg = sitePreset('gg');
  const ftSpot = (t: TableSize) => {
    const base = withTableSize(gg, t);
    const c = { ...defaultDrillConfig(base), tableSize: t, stage: 'finalTable' as const, ftBubble: true as const, model: 'chipEV' as const };
    return fieldSpot(base, c, drillStageSettings(base, c), rng(3));
  };
  for (const t of [7, 8, 9] as const) {
    it(`${t}-max FT bubble: the replay header names the ${t}-max event`, () => {
      const base = withTableSize(gg, t);
      const spot = ftSpot(t);
      const seats = spot.game.stacks.length;
      expect(seats).toBe(drillSeats(t + 1, { tableSize: t }));
      const rec = drillRecord(spot, spot.candidates[0], 0, score, 's1');
      expect(rec.spot.ts).toBe(t);
      // Replayed on 6-max settings: the record's own size wins.
      const item = replaySpot(withTableSize(gg, 6), rec);
      expect(item).not.toBeNull();
      expect(spotTableLabel(seats, item!.spot.settings)).toBe(`bàn ${seats} người (giải ${t}-max)`);
    });
  }
  it('an older record without ts replays on the current table size when it seats the hand', () => {
    const base = withTableSize(gg, 8);
    const spot = ftSpot(8);
    const rec = drillRecord(spot, spot.candidates[0], 0, score, 's1');
    const { ts: _ts, ...old } = rec.spot;
    const item = replaySpot(base, { ...rec, spot: old } as DrillRecord);
    expect(item!.spot.settings.tableSize).toBe(8);
  });
});

describe('R-3 fix: "Bàn của tôi" records are filed under their header stage', () => {
  const rec = (tableStage: string, stage: DrillRecord['stage']): DrillRecord => ({
    session_id: 's', stage, node: 'open', hand: 'AA', action: 'shove', grade: 'best', ev_loss_bb: 0, stake_bb: 1, ev_loss_icm: null,
    spot: { n: 6, stacks: [10, 10, 10, 10, 10, 10], hero: 0, opener: 0, mode: 'chipEV', ante: { type: 'bb', amount: 1 }, playersLeft: 7, fieldSize: 100, table: { stage: tableStage, avg: 10, seats: [1, 2, 3, 4, 5, 6] } },
    created_at: '2026-12-31T00:00:00.000Z',
  } as unknown as DrillRecord);
  it('nearBubble → "Gần bubble", ftBubble → "Bubble bàn cuối", both in the report groups', () => {
    const a = rec('nearBubble', 'bubble'), b = rec('ftBubble', 'finalTable'), c = rec('finalTable', 'finalTable');
    expect([stageKeyOf(a), stageKeyOf(b), stageKeyOf(c)]).toEqual(['nearBubble', 'ftBubble', 'finalTable']);
    expect(recordStageLabel(a)).toBe('Gần bubble');
    expect(recordStageLabel(b)).toBe('Bubble bàn cuối');
    expect(sessionReport([a, b, c]).byStage.map((g) => g.label)).toEqual(['Gần bubble', 'Bubble bàn cuối', 'Bàn cuối (final table)']);
  });
});

describe('number helpers (F-1, R-5, R-7, D-2)', () => {
  it('fmtNum / fmtInt: cached formatters give the toLocaleString text', () => {
    for (const x of [0, -0, 1234.5678, -1234.5, 2.675, 0.005, 1e21, NaN, Infinity]) {
      for (const d of [0, 1, 2]) expect(fmtNum(x, d)).toBe(x.toLocaleString('en-US', { maximumFractionDigits: d }));
    }
    expect(fmtInt(27888)).toBe('27,888');
  });
  it('fmtBuyIns: 2 fixed decimals, 3 significant digits below 0.01, "<0.001" below 0.001 (no exponent)', () => {
    expect([fmtBuyIns(4.5), fmtBuyIns(4.32), fmtBuyIns(0)]).toEqual(['4.50', '4.32', '0.00']);
    expect(fmtBuyIns(0.00123)).toBe('0.00123');
    expect(fmtBuyIns(1e-7)).toBe('<0.001');
    expect(fmtBuyIns(2.5e-8)).toBe('<0.001');
    expect(fmtBuyIns(-1e-7)).toBe('>-0.001');
    for (const x of [1e-4, 5e-5, 0.0009]) expect(fmtBuyIns(x)).not.toMatch(/e/);
  });
  it('fmtFloor: a score under a threshold never shows the threshold', () => {
    expect(fmtFloor(89.6)).toBe('89');
    expect(fmtFloor(90)).toBe('90');
    expect(fmtFloor(89.99999999999)).toBe('90');
  });
});
