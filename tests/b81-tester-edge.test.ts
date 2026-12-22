// B-81 tester (QA round B-81): edge cases of the range-import helpers not covered by tests/b81-range-import.test.ts.
import { describe, expect, it } from 'vitest';
import { shippedChart } from './helpers';
import { HAND_BY_LABEL, parseRange, rangeToString } from '../src/lib/hands';
import { CHART_GRID, CHART_PLUS, chartRangeAt } from '../src/lib/nashChart';
import { PreflopGame } from '../src/lib/preflop';
import { settingsHeroPosition } from '../src/lib/preflopStudy';
import { heroStackBb, importDefaults, importName, nashSeats, preflopImportActions, preflopImportWeights } from '../src/lib/rangeImport';
import { defaultSettings, TournamentSettings } from '../src/lib/tournament';

const idx = (l: string) => HAND_BY_LABEL.get(l)!.index;
const withHeroAt = (s: TournamentSettings, pos: number): TournamentSettings => {
  for (let seat = 1; seat <= s.tableSize; seat++) {
    const t = { ...s, heroSeat: seat };
    if (settingsHeroPosition(t, s.tableSize) === pos) return t;
  }
  throw new Error('no seat');
};

describe('B-81 edge: heroStackBb', () => {
  const s = { heroSeat: 2, avgStackBb: 33 };
  it('falls back to the average for a missing, zero, negative or non-finite hero stack', () => {
    expect(heroStackBb({ ...s, stacks: undefined })).toBe(33);
    expect(heroStackBb({ ...s, stacks: [10] })).toBe(33); // shorter than heroSeat
    expect(heroStackBb({ ...s, stacks: [10, 0] })).toBe(33);
    expect(heroStackBb({ ...s, stacks: [10, -4] })).toBe(33);
    expect(heroStackBb({ ...s, stacks: [10, NaN] })).toBe(33);
    expect(heroStackBb({ ...s, stacks: [10, Infinity] })).toBe(33);
    expect(heroStackBb({ ...s, stacks: [10, 7.5] })).toBe(7.5);
  });
});

describe('B-81 edge: importDefaults stack boundaries', () => {
  const base = withHeroAt(defaultSettings(), 5); // 8-max BTN
  const d = (avg: number) => importDefaults({ ...base, avgStackBb: avg });
  it('15bb is not "short", 20bb is not "deep", 20.5bb is', () => {
    expect(d(15).notes).toEqual({ short: false, deep: false });
    expect(d(14.9).notes.short).toBe(true);
    expect(d(20).notes.deep).toBe(false);
    expect(d(20.5).notes.deep).toBe(true);
  });
  it('the Nash stack rounds to the 0.5bb grid and clamps to 1..20; every default is a CHART_GRID stack', () => {
    expect(d(12.25).nash.stack).toBe(12.5);
    expect(d(12.2).nash.stack).toBe(12);
    expect(d(0.6).nash.stack).toBe(1);
    expect(d(300).nash.stack).toBe(20);
    for (let x = 0.5; x <= 30; x += 0.13) expect(CHART_GRID).toContain(d(x).nash.stack);
  });
  it('the preflop stack is the nearest quick stack (15..60)', () => {
    expect(d(5).preflop.stackBb).toBe(15);
    expect(d(35).preflop.stackBb === 30 || d(35).preflop.stackBb === 40).toBe(true);
    expect(d(1000).preflop.stackBb).toBe(60);
  });
});

describe('B-81 edge: nashSeats heads-up', () => {
  it('push: the BB hero shoves from the SB; call: the SB hero calls as the BB vs the SB', () => {
    expect(nashSeats(2, 'push', 1)).toEqual({ opener: 0, caller: 1 });
    expect(nashSeats(2, 'call', 0)).toEqual({ opener: 0, caller: 1 });
    expect(nashSeats(2, 'call', 1)).toEqual({ opener: 0, caller: 1 });
  });
  it('9-max call: a non-BB hero calls vs the seat just before him', () => {
    expect(nashSeats(9, 'call', 6)).toEqual({ opener: 5, caller: 6 });
  });
});

describe('B-81 edge: importName for every action option', () => {
  const g: PreflopGame = { n: 8, stackBb: 40, ante: { type: 'bb', amount: 1 }, openBb: 2.2 };
  const name = (kind: 'rfi' | 'vsRaise' | 'vsJam', hero: number, opener: number, action: number) => {
    const node = { kind, hero, opener };
    const opts = preflopImportActions(g, node);
    return importName({ source: 'preflop', n: 8, node, stackBb: 40, picks: opts[action].picks });
  };
  it('RFI Raise / All-in, vsRaise Call / 3-bet / All-in (names after the fix round: table size, "open shove", "vs … open")', () => {
    expect(name('rfi', 5, 5, 1)).toBe('8-max BTN raise 40bb');
    expect(name('rfi', 5, 5, 2)).toBe('8-max BTN open shove 40bb');
    expect(name('vsRaise', 7, 5, 1)).toBe('8-max BB call vs BTN open 40bb');
    expect(name('vsRaise', 7, 5, 2)).toBe('8-max BB 3-bet vs BTN open 40bb');
    expect(name('vsRaise', 7, 5, 3)).toBe('8-max BB shove vs BTN open 40bb');
    expect(name('vsJam', 7, 6, 0)).toBe('8-max BB call vs SB shove 40bb');
  });
  it('Nash names with a half-bb stack', () => {
    expect(importName({ source: 'nash', n: 8, choice: { kind: 'push', opener: 5, caller: 7, stack: 12.5 } })).toBe('8-max BTN open shove 12.5bb (Nash)');
    expect(importName({ source: 'nash', n: 2, choice: { kind: 'call', opener: 0, caller: 1, stack: 1.5 } })).toBe('HU BB call vs SB shove 1.5bb (Nash)');
  });
});

describe('B-81 edge: preflopImportWeights', () => {
  it('all actions add up to 1 per class; float edges round half up (0.145 → 0.15)', () => {
    const freq = [Array(169).fill(0.855), Array(169).fill(0.145), Array(169).fill(0)];
    const r = { actions: ['fold', 'raise', 'allin'] as ('fold' | 'raise' | 'allin')[], freq };
    expect(preflopImportWeights(r, ['fold', 'raise', 'allin']).every((x) => x === 1)).toBe(true);
    expect(preflopImportWeights(r, ['raise'])[0]).toBe(0.15);
    expect(preflopImportWeights(r, [])).toEqual(Array(169).fill(0));
  });
  it('every 0.001 step of a frequency round-trips through text', () => {
    const vals = Array.from({ length: 169 }, (_, h) => Math.round(h * 5.917) / 1000);
    const r = { actions: ['fold', 'raise'] as ('fold' | 'raise')[], freq: [vals.map((v) => 1 - v), vals] };
    const w = preflopImportWeights(r, ['raise']);
    expect(parseRange(rangeToString(w))).toEqual(w);
  });
});

describe('B-81 edge: chartRangeAt on every shipped setup', () => {
  const keys = ['9|bb|1', '8|bb|1', '6|none|0', '2|bb|1', '2|classic|0.1'];
  it('AA is in every push / call range at every grid stack; 1bb push from the SB is (almost) any two', () => {
    for (const k of keys) {
      const c = shippedChart(k);
      for (const s of CHART_GRID) {
        for (const row of c.push) if (row) expect(chartRangeAt(row, s)[idx('AA')]).toBe(1);
      }
      const n = c.push.length + 1;
      const sb = c.push[n - 2];
      expect(chartRangeAt(sb, 1).reduce((a, b) => a + b, 0)).toBeGreaterThan(150);
    }
  });
  it('island endpoints are inclusive; an island ending at CHART_PLUS covers 20', () => {
    const row = shippedChart('9|bb|1').push[0];
    for (const [hs, isl] of Object.entries(row.islands)) {
      for (const [a, b] of isl) {
        expect(chartRangeAt(row, a)[+hs]).toBe(1);
        if (b !== CHART_PLUS) expect(chartRangeAt(row, b)[+hs]).toBe(1);
        else expect(chartRangeAt(row, 20)[+hs]).toBe(1);
      }
    }
  });
});
