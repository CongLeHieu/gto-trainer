// T-8 edge cases (QA round T-8, tester): damaged local history and HU settings.
import { describe, expect, it } from 'vitest';
import { drillConfigErrors, parseLocalHistory } from '../src/lib/drill';
import { focusConfig, readPlan } from '../src/lib/dailyPlan';
import { dayOf, pushfoldRow, reviewCards, TrainRow, weekly, wholeWeeksFrom } from '../src/lib/leaks';
import { defaultSettings, withTableSize } from '../src/lib/tournament';

const DAY = 86400000;
const raw = (i: number, created_at: string) => ({
  session_id: `s${i}`, stage: 'mid', node: 'call', hand: 'K9o', action: 'fold', grade: 'blunder', ev_loss_bb: 2, stake_bb: 3, ev_loss_icm: null,
  spot: { n: 4, stacks: [8, 8, 8, 8], hero: 3, opener: 1, mode: 'icm', ante: { type: 'bb', amount: 1 }, playersLeft: 40, fieldSize: 200 }, created_at,
});
const rowsOf = (xs: unknown[]): TrainRow[] => parseLocalHistory(JSON.stringify(xs)).map(pushfoldRow).filter((r): r is TrainRow => r !== null);
const noon = (daysAgo: number) => new Date(new Date(2026, 11, 20, 12).getTime() - daysAgo * DAY).toISOString();

describe('damaged local history', () => {
  it('one unreadable date does not hide the weekly table of a full history (T-2)', () => {
    const good = Array.from({ length: 499 }, (_, i) => raw(i, noon(i / 20)));
    const rows = rowsOf([raw(999, 'garbage'), ...good]);
    expect(rows).toHaveLength(500);
    expect(weekly(rows, 6, { pushfold: wholeWeeksFrom(rows, 500) }).length).toBeGreaterThan(0);
  });
  it('rows with an unreadable date make no review card; malformed spots make no row', () => {
    expect(reviewCards(rowsOf([raw(0, 'garbage')])).cards).toHaveLength(0);
    expect(rowsOf([{ ...raw(0, noon(1)), spot: {} }, null, 1, 'x'])).toHaveLength(0);
  });
  it('a stored plan with an unknown group (also an Object.prototype name) is rejected', () => {
    const day = dayOf(noon(0));
    for (const group of ['constructor', 'pushfold|open|x', '']) expect(readPlan(JSON.stringify({ day, steps: [{ type: 'focus', group, hands: 12 }] }), day)).toBeNull();
  });
});

it('a push/fold leak found at 8-max has a valid drill heads-up', () => {
  const hu = withTableSize(defaultSettings(), 2);
  for (const g of ['pushfold|open|7–10bb', 'pushfold|call|15–20bb']) {
    const c = focusConfig(hu, g, 'mid');
    expect(c).not.toBeNull();
    expect(drillConfigErrors(c!, hu)).toEqual([]);
  }
});
