// QA round B-5 (tester): edge cases of the Study view maths (src/lib/study.ts) not covered by study.test.ts.
import { describe, it, expect } from 'vitest';
import { HAND_CLASSES } from '../src/lib/hands';
import { gameFromSettings, MultiGame, solveMultiPushFold } from '../src/lib/pushfoldMulti';
import {
  borderline, confrontationBfs, filterClasses, formatDiff, formatEv, matchesFilter, rangeSummary, settingsHero, strategyDiff,
  StudyChoice, studyGames, studyNode, studyNodeErrors, studyReport, vsRange,
} from '../src/lib/study';
import { sitePreset, withEventType, withTableSize } from '../src/lib/tournament';
import { chip, idx, shippedTieMatrix } from './helpers';

const m = shippedTieMatrix();
const NO_ANTE = { type: 'none' as const, amount: 0 };
const choice = (patch: Partial<StudyChoice> = {}): StudyChoice => ({
  mode: 'chipEV', stackSource: 'uniform', uniformBb: 10, pko: false, action: 'open', heroFromBb: 2, openerFromBb: 2, ...patch,
});
const solve = (g: MultiGame) => solveMultiPushFold(m, g, { evs: true });
const pct = (r: number[]) => rangeSummary({ freq: r, diffBb: [] }).pct;

describe('b5 edge: nodes', () => {
  it('heads-up: open = SB, call = BB vs SB whatever the requested positions', () => {
    expect(studyNode(2, { action: 'open', heroFromBb: null, openerFromBb: 0 })).toEqual({ action: 'open', hero: 0, opener: 0 }); // default n − 3 = −1
    expect(studyNode(2, { action: 'open', heroFromBb: 5, openerFromBb: 0 })).toEqual({ action: 'open', hero: 0, opener: 0 });
    expect(studyNode(2, { action: 'call', heroFromBb: 1, openerFromBb: 3 })).toEqual({ action: 'call', hero: 1, opener: 0 });
    expect(studyNode(2, { action: 'call', heroFromBb: null, openerFromBb: 0 }, -1)).toEqual({ action: 'call', hero: 1, opener: 0 });
  });

  it('non-integer / negative positions are rounded and clamped to valid nodes', () => {
    for (const n of [2, 6, 9]) {
      for (const heroFromBb of [-3, -0.4, 0.5, 1.6, 2.5, 20, null]) {
        for (const openerFromBb of [-2, 0, 0.5, 3.7, 30]) {
          for (const action of ['open', 'call'] as const) {
            const node = studyNode(n, { action, heroFromBb, openerFromBb });
            expect(studyNodeErrors(n, node)).toEqual([]);
          }
        }
      }
    }
  });

  it('validation rejects fractional, out-of-range and unknown actions', () => {
    expect(studyNodeErrors(6, { action: 'open', hero: 1.5, opener: 1.5 })).not.toEqual([]);
    expect(studyNodeErrors(6, { action: 'call', hero: 6, opener: 0 })).not.toEqual([]);
    expect(studyNodeErrors(6, { action: 'call', hero: 3, opener: -1 })).not.toEqual([]);
    expect(studyNodeErrors(6, { action: 'open', hero: 2, opener: 1 })).not.toEqual([]);
    expect(studyNodeErrors(6, { action: 'bogus' as 'open', hero: 2, opener: 1 })).not.toEqual([]);
  });

  it('settings hero seat missing from a short per-seat table → BTN; HU → SB', () => {
    const s = { ...sitePreset('stars'), stacks: [10, 12, 8], heroSeat: 7, buttonSeat: 1 };
    const sg = gameFromSettings(s, choice({ stackSource: 'settings' }));
    expect(sg.seats).toHaveLength(3);
    expect(settingsHero(s, sg)).toBe(0); // 3 seats: BTN is position 0
    const hu = { ...sitePreset('stars'), stacks: [10, 12], heroSeat: 9, buttonSeat: 1 };
    expect(settingsHero(hu, gameFromSettings(hu, choice({ stackSource: 'settings' })))).toBe(0);
  });

  it('studyGames: ICM with too few players left reports the error; chipEV of the same settings does not', () => {
    const s = { ...withTableSize(sitePreset('stars'), 9), playersLeft: 5 };
    expect(studyGames(s, choice({ mode: 'icm' }), 'none').errors.join()).toMatch(/Số người còn lại/);
    expect(studyGames(s, choice(), 'none').errors).toEqual([]);
    // The ICM comparison needs an ICM game too.
    expect(studyGames(s, choice(), 'icm').errors.join()).toMatch(/Số người còn lại/);
  });

  it('studyGames: per-seat stacks chosen but none in the settings → uniform game without bounty (pko ignored)', () => {
    const s = withEventType(sitePreset('stars'), 'pko');
    const sp = studyGames(s, choice({ stackSource: 'settings', pko: true }), 'none');
    expect(sp.games[0].game.stacks).toEqual(Array(s.tableSize).fill(10));
    expect(sp.games[0].game.bounty).toBeUndefined();
    expect(sp.labels).toEqual(['chipEV']);
    // …while the bounty comparison still solves a with-bounty game.
    expect(studyGames(s, choice({ stackSource: 'settings', pko: true }), 'bounty').labels).toEqual(['chipEV + bounty', 'chipEV']);
  });
});

describe('b5 edge: vsRange', () => {
  it('empty range: share 0, equity NaN; full range: share 1', () => {
    const none = new Array(169).fill(0);
    const all = new Array(169).fill(1);
    for (const l of ['AA', '72o', 'T9s']) {
      const [a0, e0] = vsRange(m, idx(l), none);
      expect(a0).toBe(0);
      expect(e0).toBeNaN();
      expect(vsRange(m, idx(l), all)[0]).toBeCloseTo(1, 12);
    }
    expect(vsRange(m, idx('AA'), all)[1]).toBeGreaterThan(0.84);
    expect(vsRange(m, idx('72o'), all)[1]).toBeLessThan(0.36);
  });

  it('card removal: AA vs {AA} is a 1-combo range (1/1225 of the opponent hands), equity ≈ 50%', () => {
    const r = new Array(169).fill(0);
    r[idx('AA')] = 1;
    const [a, e] = vsRange(m, idx('AA'), r);
    expect(a).toBeCloseTo(1 / 1225, 6);
    expect(e).toBeGreaterThan(0.45);
    expect(e).toBeLessThan(0.55);
  });

  it('negative / NaN range weights are ignored', () => {
    const r = new Array(169).fill(0);
    r[idx('KK')] = 1;
    const ref = vsRange(m, idx('AKs'), r);
    r[idx('QQ')] = -1;
    r[idx('JJ')] = NaN;
    expect(vsRange(m, idx('AKs'), r)).toEqual(ref);
  });
});

describe('b5 edge: reports', () => {
  it('UTG open reach = 1; later positions reach = P(all before fold) < 1', () => {
    const g = chip([10, 10, 10, 10, 10, 10]);
    const r = solve(g);
    expect(studyReport(m, g, r, { action: 'open', hero: 0, opener: 0 }).reach).toBeCloseTo(1, 12);
    const btn = studyReport(m, g, r, { action: 'open', hero: 3, opener: 3 }).reach;
    expect(btn).toBeLessThan(1);
    expect(btn).toBeGreaterThan(0);
  });

  it('call node with players in between: reach ≤ the opener\'s reach × shove %', () => {
    const g = chip([10, 10, 10, 10]);
    const r = solve(g);
    const rep = studyReport(m, g, r, { action: 'call', hero: 3, opener: 0 });
    expect(rep.reach).toBeLessThan(r.reach[0] * (pct(r.push[0]) / 100) + 1e-12);
    expect(rep.villain).toBe(0);
    // Equity is defined for every hand (the opener's range is never empty here).
    expect(rep.equity.every((e) => Number.isFinite(e) && e > 0 && e < 1)).toBe(true);
  });

  it('BB call range vs the SB widens as stacks shrink (chipEV HU, no ante)', () => {
    const p = [20, 12, 6, 3].map((S) => {
      const g = chip([S, S], NO_ANTE);
      return pct(studyReport(m, g, solve(g), { action: 'call', hero: 1, opener: 0 }).freq);
    });
    for (let i = 1; i < p.length; i++) expect(p[i]).toBeGreaterThanOrEqual(p[i - 1] - 0.5);
    expect(p[3]).toBeGreaterThan(p[0]);
  });

  it('SB open range widens as stacks shrink (3-handed, BB ante)', () => {
    const p = [20, 10, 5].map((S) => {
      const g = chip([S, S, S]);
      return pct(studyReport(m, g, solve(g), { action: 'open', hero: 1, opener: 1 }).freq);
    });
    expect(p[1]).toBeGreaterThanOrEqual(p[0] - 0.5);
    expect(p[2]).toBeGreaterThanOrEqual(p[1] - 0.5);
  });

  it('chipEV open node: P(called) in [0, 1], equity NaN exactly when never called', () => {
    const g = chip([10, 10]);
    const rep = studyReport(m, g, solve(g), { action: 'open', hero: 0, opener: 0 });
    for (let h = 0; h < 169; h++) {
      if (rep.pCalled![h] === 0) expect(rep.equity[h]).toBeNaN();
      else expect(rep.pCalled![h]).toBeGreaterThan(0);
      expect(rep.pCalled![h]).toBeLessThanOrEqual(1 + 1e-12);
    }
  });

  it('deterministic: same game, same report', () => {
    const g = chip([8, 12, 9, 15]);
    const a = studyReport(m, g, solve(g), { action: 'call', hero: 3, opener: 1 });
    const b = studyReport(m, g, solve(g), { action: 'call', hero: 3, opener: 1 });
    expect(b.freq).toEqual(a.freq);
    expect(b.diffBb).toEqual(a.diffBb);
  });

  it('bubble factors: chipEV → none; ICM call → one; invalid ICM payouts → NaN, no throw', () => {
    const g = chip([10, 10, 10]);
    expect(confrontationBfs(g, { action: 'open', hero: 0, opener: 0 })).toEqual([]);
    const icm: MultiGame = { stacks: [10, 10, 10], ante: NO_ANTE, mode: 'icm', payouts: [0.5, 0.3, 0.2] };
    const bf = confrontationBfs(icm, { action: 'call', hero: 2, opener: 0 });
    expect(bf).toHaveLength(1);
    expect(bf[0].vs).toBe(0);
    expect(bf[0].bf).toBeGreaterThan(1);
    expect(bf[0].rp).toBeGreaterThan(0);
    const bad: MultiGame = { ...icm, payouts: [NaN, -1] };
    expect(() => confrontationBfs(bad, { action: 'open', hero: 0, opener: 0 })).not.toThrow();
  });

  it('winner-take-all ICM ≈ chipEV: bubble factors ≈ 1', () => {
    const icm: MultiGame = { stacks: [10, 10, 10], ante: NO_ANTE, mode: 'icm', payouts: [1] };
    for (const b of confrontationBfs(icm, { action: 'open', hero: 0, opener: 0 })) expect(b.bf).toBeCloseTo(1, 6);
  });
});

describe('b5 edge: summaries, filters, diff, formatting', () => {
  it('range summary of all-fold / all-play / NaN EV diffs', () => {
    const zero = rangeSummary({ freq: new Array(169).fill(0), diffBb: new Array(169).fill(NaN) });
    expect(zero).toEqual({ pct: 0, combos: 0, pure: 0, mixed: 0, never: 169, evVsFold: 0 });
    const one = rangeSummary({ freq: new Array(169).fill(1), diffBb: new Array(169).fill(1) });
    expect(one.pct).toBeCloseTo(100, 12);
    expect(one.combos).toBe(1326);
    expect(one.pure).toBe(169);
    expect(one.evVsFold).toBeCloseTo(1, 12);
  });

  it('pure / mixed / never thresholds at 0.995 and 0.005', () => {
    const f = new Array(169).fill(0);
    f[0] = 0.995; f[1] = 0.9949; f[2] = 0.005; f[3] = 0.0051;
    const s = rangeSummary({ freq: f, diffBb: [] });
    expect(s.pure).toBe(1);
    expect(s.mixed).toBe(2);
    expect(s.never).toBe(166);
  });

  it('filters partition the grid: pairs + suited + offsuit = 169; broadway 20 (T9 excluded), Ax 24 (AA excluded)', () => {
    expect(filterClasses('pairs').length + filterClasses('suited').length + filterClasses('offsuit').length).toBe(169);
    expect(filterClasses('broadway')).toHaveLength(20);
    expect(filterClasses('ax')).toHaveLength(24);
    expect(filterClasses('all')).toHaveLength(169);
    const h = (l: string) => HAND_CLASSES[idx(l)];
    expect(matchesFilter(h('T9s'), 'broadway')).toBe(false);
    expect(matchesFilter(h('JTo'), 'broadway')).toBe(true);
    expect(matchesFilter(h('AA'), 'ax')).toBe(false);
    expect(matchesFilter(h('AA'), 'broadway')).toBe(false);
    expect(matchesFilter(h('A2o'), 'ax')).toBe(true);
  });

  it('borderline: ties broken by grid index, limit 0 → empty, NaN skipped, filter with no finite hand → empty', () => {
    const d = new Array(169).fill(5);
    d[100] = 0.1; d[50] = -0.1; d[10] = NaN;
    expect(borderline({ diffBb: d }, 2)).toEqual([50, 100]);
    expect(borderline({ diffBb: d }, 0)).toEqual([]);
    expect(borderline({ diffBb: d }, 169)).not.toContain(10);
    const pairsNaN = d.map((x, h) => (HAND_CLASSES[h].type === 'pair' ? NaN : x));
    expect(borderline({ diffBb: pairsNaN }, 12, 'pairs')).toEqual([]);
  });

  it('strategy diff: 0.5 counts as played; identical strategies → no change', () => {
    const a = new Array(169).fill(0);
    const b = new Array(169).fill(0);
    a[0] = 0.5; b[0] = 0.49;
    b[1] = 0.5;
    const d = strategyDiff(a, b);
    expect(d.onlyA).toEqual([0]);
    expect(d.onlyB).toEqual([1]);
    const same = strategyDiff(a, a);
    expect(same.onlyA).toEqual([]);
    expect(same.onlyB).toEqual([]);
    expect(same.delta.every((x) => x === 0)).toBe(true);
    expect(same.pctA).toBe(same.pctB);
  });

  it('formatting: no sign on zero, Unicode minus on losses, "—" for non-finite', () => {
    const chipR = { mode: 'chipEV' as const, stacks: [10, 10], node: { action: 'open' as const, hero: 0, opener: 0 }, chipValue: 1 };
    expect(formatEv(chipR, 10, 1000)).toBe('0.00bb');
    expect(formatEv(chipR, 9.5, 1000)).toBe('−0.50bb');
    expect(formatEv(chipR, Infinity, 1000)).toBe('—');
    expect(formatDiff(chipR, 0, 1000)).toBe('0.00bb');
    expect(formatDiff(chipR, -1.234, 1000)).toBe('−1.23bb');
    expect(formatDiff(chipR, NaN, 1000)).toBe('—');
    const icmR = { ...chipR, mode: 'icm' as const, chipValue: 0.001 };
    expect(formatDiff(icmR, -2, 100)).toBe('−0.2000% pool = −0.2000 buy-in (≈ −2.00bb)');
    expect(formatEv(icmR, 0.1234, 100)).toBe('12.340% pool = 12.340 buy-in');
  });
});
