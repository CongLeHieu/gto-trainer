// FIX-2 fixer: regressions for QA FIX-2 R-1 (allSeated reads the payout table) and R-7 (coverage of kept trainer code).
import { describe, expect, it } from 'vitest';
import { rng } from '../src/lib/cards';
import { classOf, emptyRange, HAND_CLASSES, parseRange } from '../src/lib/hands';
import { studyGames } from '../src/lib/study';
import { allSeated, allSeatedMsg, defaultSettings, equalSeats, withCustomPayouts, withEventType } from '../src/lib/tournament';
import { dealWeighted, isNearBoundary } from '../src/lib/trainer';

describe('R-1: allSeated reads the payout table in use, not the seat count', () => {
  const sat = withEventType(defaultSettings(), 'satellite');

  it('satellite + custom steep table [0.5, 0.3, 0.2] + 9 left is not allSeated; Study keeps ICM', () => {
    const s = { ...withCustomPayouts(sat, [0.5, 0.3, 0.2]), playersLeft: 9 };
    expect(s.seats).toBeGreaterThan(9); // the seat count alone would say "everyone has a seat"
    expect(equalSeats(s)).toBe(1);
    expect(allSeated(s)).toBe(false);
    expect(allSeated({ ...s, playersLeft: 2 })).toBe(false);
    const g = studyGames(s, { mode: 'icm', stackSource: 'uniform', uniformBb: 10, pko: false, action: 'open', heroFromBb: null, openerFromBb: 0 }, 'icm');
    expect(g.choice.mode).toBe('icm');
    expect(g.compare).toBe('icm');
  });

  it('custom table: seats plus cash counts only the equal seats, and the message uses that count', () => {
    const s = withCustomPayouts(sat, [0.3, 0.3, 0.3, 0.1]);
    expect(equalSeats(s)).toBe(3);
    expect(allSeated({ ...s, playersLeft: 3 })).toBe(true);
    expect(allSeated({ ...s, playersLeft: 4 })).toBe(false);
    expect(allSeatedMsg({ ...s, playersLeft: 2 })).toContain('(2) đều có ghế (3)');
  });

  it('preset satellite table: the seats; other events and invalid players left: never', () => {
    expect(equalSeats(sat)).toBe(sat.seats);
    expect(allSeated({ ...sat, playersLeft: sat.seats! })).toBe(true);
    expect(allSeated({ ...sat, playersLeft: Number.NaN })).toBe(false);
    const gg = defaultSettings();
    expect(equalSeats(gg)).toBe(0);
    expect(allSeated({ ...gg, playersLeft: 0 })).toBe(false);
  });
});

describe('R-7: isNearBoundary and dealWeighted (kept trainer code)', () => {
  const full = new Array(169).fill(1);
  const checker = HAND_CLASSES.map((_, i) => ((Math.floor(i / 13) + (i % 13)) % 2 ? 1 : 0));

  it('empty and full ranges have no boundary; a checkerboard is all boundary', () => {
    for (let i = 0; i < 169; i++) {
      expect(isNearBoundary(emptyRange(), i)).toBe(false);
      expect(isNearBoundary(full, i)).toBe(false);
      expect(isNearBoundary(checker, i)).toBe(true);
    }
  });

  it('no classes: share > 0 still deals uniformly two distinct valid cards (the empty-class guard)', () => {
    const rand = rng(5);
    for (let i = 0; i < 500; i++) {
      const d = dealWeighted([], 1, rand);
      expect(d.hard).toBe(false);
      expect(d.cards[0]).not.toBe(d.cards[1]);
      expect(d.cards.every((c) => c >= 0 && c < 52)).toBe(true);
      expect(d.cls).toBe(classOf(d.cards[0], d.cards[1]));
    }
  });

  it('share 0.5 deals about 0.5 + 0.5·base hands from the weighted classes', () => {
    const r = parseRange('22+, A2s+, KTs+, QTs+, JTs, ATo+, KJo+');
    const classes = HAND_CLASSES.map((_, i) => i).filter((i) => isNearBoundary(r, i));
    const set = new Set(classes);
    const base = classes.reduce((s, i) => s + HAND_CLASSES[i].combos.length, 0) / 1326;
    const rand = rng(42);
    const T = 4000;
    let n = 0;
    for (let k = 0; k < T; k++) {
      const d = dealWeighted(classes, 0.5, rand);
      expect(d.cards[0]).not.toBe(d.cards[1]);
      if (set.has(classOf(d.cards[0], d.cards[1]))) n++;
    }
    expect(n / T).toBeGreaterThan(0.5 + 0.5 * base - 0.04);
    expect(n / T).toBeLessThan(0.5 + 0.5 * base + 0.04);
  });
});
