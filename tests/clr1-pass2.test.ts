// CLR-1 fixer pass 2: the verdict compares the EVs as the table prints them (T-3 / R-3b), a capped call says it is
// capped (R-8 / player U-1), an action the solver never mixes is not a frequency mistake, near-pure splits (U-3).
import { describe, expect, it } from 'vitest';
import { CALL_LOW_CAP_BB, CALL_LOW_NOTE, pfdEven, pfdTopNote, scorePreflop, shownEvBb } from '../src/lib/drillPreflop';
import { NEAR_PURE_LINE, pfdRngLine } from '../src/lib/drillPreflopLevel';
import { PURE_LINE } from '../src/lib/drillRng';
import { GRADE_LIMITS } from '../src/lib/drill';
import type { PfAction } from '../src/lib/preflop';

const labels = ['Fold', 'Call', 'All-in 50bb'];
const actions = ['fold', 'call', 'allin'] as const;
const rep = (ev: number[], best: number, freq = [1, 0.55, 0.45]) => ({ evVsFold: ev.map((e) => [e]), freq: freq.map((f) => [f]), best: [best] });

describe('CLR-1 pass 2: verdict vs the printed EVs', () => {
  it('shownEvBb rounds as the table (2 decimals), never -0', () => {
    expect(shownEvBb(3.0849)).toBe(3.08);
    expect(Object.is(shownEvBb(-0.001), 0)).toBe(true);
  });
  it('R-3b: a 0.008bb gap that prints +3.08 / +3.08 is even: no loss, best grade, "ngang" note', () => {
    const s = scorePreflop(rep([0, 3.0849, 3.0769], 1), 0, 2);
    expect(s.lossBb).toBe(0);
    expect(s.grade).toBe('best');
    expect(pfdEven(s)).toBe(true);
    expect(pfdTopNote(s, labels, [...actions])).toContain('ngang Call');
  });
  it('a gap that prints different numbers is still a loss', () => {
    const s = scorePreflop(rep([0, 3.09, 3.07], 1), 0, 2);
    expect(s.lossBb).toBeCloseTo(0.02, 9);
    expect(pfdEven(s)).toBe(false);
  });
  it('a raw gap ≥ 0.005 printed as equal numbers: the note never claims a 0.01bb gap the table does not show', () => {
    const s = scorePreflop(rep([0, 0.3351, 0.3411], 1), 0, 0);
    const note = pfdTopNote(s, labels, [...actions]);
    expect(note).toContain('chưa tới 0.01bb');
    expect(note).not.toMatch(/cao hơn 0\.0\dbb/);
  });
  it('the note gives the printed gap (+2.11 vs +2.10 → 0.01bb, even when the raw gap is 0.003)', () => {
    const s = scorePreflop(rep([0, 2.1029, 2.1061], 1), 0, 0);
    expect(pfdTopNote(s, labels, [...actions])).toContain('cao hơn 0.01bb');
  });
});

describe('CLR-1 pass 2: capped call loss (R-8)', () => {
  it('the cap is just under the Inaccuracy limit and the note says the number is the cap', () => {
    expect(CALL_LOW_CAP_BB).toBeCloseTo(GRADE_LIMITS.inaccuracy - 0.01, 9);
    expect(CALL_LOW_NOTE).toContain('mức giới hạn');
    const r = { ...rep([0, 3.98, 8.16], 2, [0, 0, 1]), actions: ['fold', 'call', 'raise'] as PfAction[], node: { kind: 'vsRaise' } as never };
    const s = scorePreflop(r, 0, 1);
    expect(s.callLow).toBe(true);
    expect(s.lossBb).toBeCloseTo(CALL_LOW_CAP_BB, 9);
    expect(s.ev[s.best] - s.ev[s.chosen]).toBeCloseTo(4.18, 9); // the real gap the verdict shows beside the cap
  });
});

describe('CLR-1 pass 2: RNG line', () => {
  const mini = (acts: PfAction[], freq: number[], ev: number[]) => ({ actions: acts, freq: freq.map((f) => [f]), evVsFold: ev.map((e) => [e]), best: [ev.indexOf(Math.max(...ev))] });
  const L = ['Fold', 'Call', '3-bet 8bb', 'All-in'];
  it('an action the solver plays 0% is a wrong action, not "Sai tần suất"', () => {
    const r = mini(['fold', 'call', 'raise', 'allin'], [0, 0, 0.53, 0.47], [0, 3.98, 8.16, 8.1]);
    const line = pfdRngLine(r, 0, { roll: 53, mixed: true, followed: false }, L, false, 1);
    expect(line).not.toContain('Sai tần suất');
    expect(line).toContain('Solver không trộn Call');
    expect(pfdRngLine(r, 0, { roll: 53, mixed: true, followed: false }, L, false, 3)).toBe('Sai tần suất: RNG 53 → nên 3-bet 8bb');
  });
  it('97 / 3 reads "Gần như thuần", 100 / 0 reads "Tay thuần"', () => {
    expect(pfdRngLine(mini(['fold', 'call'], [0.03, 0.97], [0, 1]), 0, { roll: 5, mixed: false, followed: true }, L)).toBe(NEAR_PURE_LINE);
    expect(pfdRngLine(mini(['fold', 'call'], [0, 1], [0, 1]), 0, { roll: 5, mixed: false, followed: true }, L)).toBe(PURE_LINE);
  });
});
