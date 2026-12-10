import { describe, it, expect } from 'vitest';
import { HAND_CLASSES, rangePercent } from '../src/lib/hands';
import { gameFromSettings, solveMultiPushFold } from '../src/lib/pushfoldMulti';
import {
  borderline, confrontationBfs, filterClasses, formatDiff, formatEv, matchesFilter, poolInBuyIns, rangeSummary, settingsHero, strategyDiff,
  studyGames, studyNode, studyNodeErrors, studyReport, vsRange,
} from '../src/lib/study';
import { sitePreset, withStage, withTableSize } from '../src/lib/tournament';
import { BB_ANTE, chip, choice, idx, m, NO_ANTE, solve } from './helpers';


describe('study: node construction', () => {
  it('positions counted from the BB, clamped to valid nodes', () => {
    expect(studyNode(8, { action: 'open', heroFromBb: 2, openerFromBb: 0 })).toEqual({ action: 'open', hero: 5, opener: 5 });
    // The BB never opens: clamped to the SB.
    expect(studyNode(8, { action: 'open', heroFromBb: 0, openerFromBb: 0 })).toEqual({ action: 'open', hero: 6, opener: 6 });
    // UTG+1 of 9-max on a 6-max table: clamped to UTG.
    expect(studyNode(6, { action: 'open', heroFromBb: 7, openerFromBb: 0 }).hero).toBe(0);
    expect(studyNode(8, { action: 'call', heroFromBb: 0, openerFromBb: 1 })).toEqual({ action: 'call', hero: 7, opener: 6 });
    // The opener must act before the hero.
    expect(studyNode(8, { action: 'call', heroFromBb: 1, openerFromBb: 0 })).toEqual({ action: 'call', hero: 6, opener: 5 });
    // UTG can never call.
    expect(studyNode(8, { action: 'call', heroFromBb: 7, openerFromBb: 7 })).toEqual({ action: 'call', hero: 1, opener: 0 });
    // null: the default (settings hero) position.
    expect(studyNode(8, { action: 'open', heroFromBb: null, openerFromBb: 0 }, 2).hero).toBe(2);
  });

  it('node validation', () => {
    expect(studyNodeErrors(8, { action: 'open', hero: 7, opener: 7 })).not.toEqual([]);
    expect(studyNodeErrors(8, { action: 'call', hero: 3, opener: 3 })).not.toEqual([]);
    expect(studyNodeErrors(8, { action: 'call', hero: 7, opener: 0 })).toEqual([]);
    expect(studyNodeErrors(8, { action: 'open', hero: 0, opener: 0 })).toEqual([]);
  });

  it('settings hero seat → position in action order', () => {
    const s = { ...sitePreset('stars'), heroSeat: 1, buttonSeat: 1 };
    const sg = gameFromSettings(s, choice());
    expect(sg.seats[settingsHero(s, sg)]).toBe(1);
    expect(sg.game.stacks.length - 3).toBe(settingsHero(s, sg)); // button seat = BTN
  });

  it('games of a spot: single, chipEV ↔ ICM, with ↔ without bounty (falls back without a bounty event)', () => {
    const gg = withStage(sitePreset('gg'), 'bubble'); // PKO
    // B-61: uniform stacks turn PKO off; with per-seat stacks the bounty is on.
    expect(studyGames(gg, choice({ pko: true }), 'none').games[0].game.bounty).toBeUndefined();
    const seated = { ...gg, stacks: [10, 12, 8, 20, 15, 9, 11, 14] };
    const one = studyGames(seated, choice({ pko: true, stackSource: 'settings' }), 'none');
    expect(one.games).toHaveLength(1);
    expect(one.games[0].game.bounty).toBeDefined();
    const icm = studyGames(seated, choice({ pko: true, stackSource: 'settings' }), 'icm');
    expect(icm.games.map((g) => g.game.mode)).toEqual(['chipEV', 'icm']);
    expect(icm.labels).toEqual(['chipEV + bounty', 'ICM + bounty']);
    const b = studyGames({ ...gg, stacks: [10, 12, 8, 20, 15, 9, 11, 14] }, choice({ mode: 'icm', stackSource: 'settings' }), 'bounty');
    expect(b.games.map((g) => !!g.game.bounty)).toEqual([true, false]);
    expect(b.bountyEvent).toBe(true);
    expect(b.compare).toBe('bounty');
    // Uniform stacks: the bounty comparison is not available (R-6), studyGames falls back to one game.
    const uniform = studyGames(gg, choice({ mode: 'icm' }), 'bounty');
    expect([uniform.compare, uniform.bountyCompare, uniform.games.length]).toEqual(['none', false, 1]);
    const stars = studyGames(sitePreset('stars'), choice({ pko: true }), 'bounty');
    expect(stars.bountyEvent).toBe(false);
    expect(stars.games).toHaveLength(1);
    expect(stars.games[0].game.bounty).toBeUndefined();
    expect(stars.errors).toEqual([]);
  });
});

describe('study: per-hand report', () => {
  it('solver EVs agree with the margins and with the frequencies (pure shove ⇒ EV diff ≥ 0, pure fold ⇒ ≤ 0)', () => {
    const g = chip([10, 10, 10, 10, 10, 10]);
    const r = solveMultiPushFold(m, g, { evs: true, margins: true });
    for (let k = 0; k < 5; k++) {
      for (let h = 0; h < 169; h++) expect((r.evs!.push[k][h] - r.evs!.pushFold[k]) / r.evs!.chipValue).toBeCloseTo(r.margins!.push[k][h], 9);
      for (let j = k + 1; j < 6; j++) {
        for (let x = 0; x < 169; x++) expect(r.evs!.call[k][j][x] - r.evs!.callFold[k][j][x]).toBeCloseTo(r.margins!.call[k][j][x], 9);
      }
    }
    const rep = studyReport(m, g, r, { action: 'open', hero: 3, opener: 3 });
    for (let h = 0; h < 169; h++) {
      if (rep.freq[h] >= 0.99) expect(rep.diffBb[h]).toBeGreaterThan(-0.01);
      if (rep.freq[h] <= 0.01) expect(rep.diffBb[h]).toBeLessThan(0.01);
    }
    expect(rep.freq).toEqual(r.push[3]);
    expect(rep.freq[idx('AA')]).toBe(1);
    expect(rep.diffBb[idx('AA')]).toBeGreaterThan(1);
    // Fold as BTN: the stack does not change (no blind, BB ante).
    expect(rep.evFold[0]).toBeCloseTo(10, 9);
    expect(rep.reach).toBeCloseTo(r.reach[3], 12);
  });

  it('HU call node: EV(call) − EV(fold) = 2S × equity vs the shove range − (S − 1) (chipEV, no ante)', () => {
    const S = 8;
    const g = chip([S, S], NO_ANTE);
    const r = solve(g);
    const rep = studyReport(m, g, r, { action: 'call', hero: 1, opener: 0 });
    for (const l of ['AA', 'KTs', 'Q5o', '72o', '33']) {
      const x = idx(l);
      expect(rep.equity[x]).toBeCloseTo(vsRange(m, x, r.push[0])[1], 12);
      // The solver weights by its unrounded average strategy, the report by the published (3-decimal) one.
      expect(rep.diffBb[x]).toBeCloseTo(2 * S * rep.equity[x] - (S - 1), 2);
    }
    expect(rep.villain).toBe(0);
    expect(rep.villainRange).toEqual(r.push[0]);
    expect(rep.equity[idx('AA')]).toBeGreaterThan(0.8);
    expect(rep.pCalled).toBeNull();
    // HU: the call node is reached whenever the SB shoves.
    expect(rep.reach).toBeCloseTo(rangePercent(r.push[0]) / 100, 6);
  });

  it('open node: P(called) and equity when called follow the callers\' ranges', () => {
    const g = chip([10, 10, 10]);
    const r = solve(g);
    const rep = studyReport(m, g, r, { action: 'open', hero: 1, opener: 1 }); // SB vs BB
    for (const l of ['AA', 'K9o', '72o']) {
      const [a, e] = vsRange(m, idx(l), r.call[1][2]);
      expect(rep.pCalled![idx(l)]).toBeCloseTo(a, 12);
      expect(rep.equity[idx(l)]).toBeCloseTo(e, 12);
    }
    // Open node: the opponents are the responders (the BB here); no single villain range.
    expect([rep.villain, rep.villainRange]).toEqual([null, null]);
    expect(rep.responders.map((x) => x.pos)).toEqual([2]);
    expect(rep.pCalled![idx('AA')]).toBeLessThan(rep.pCalled![idx('72o')]); // blockers: AA is called less often
    expect(rep.equity[idx('72o')]).toBeLessThan(0.35);
  });

  it('forced caller: no decision, frequency 1, no EV difference', () => {
    const g = chip([10, 10, 1], NO_ANTE); // the BB is all-in on his blind
    const r = solve(g);
    const rep = studyReport(m, g, r, { action: 'call', hero: 2, opener: 0 });
    expect(rep.forced).toBe(true);
    expect(rep.freq.every((f) => f === 1)).toBe(true);
    expect(rep.diffBb.every((d) => Number.isNaN(d))).toBe(true);
    expect(borderline(rep)).toEqual([]);
  });

  it('rejects invalid nodes and solves without EVs', () => {
    const g = chip([10, 10, 10]);
    expect(() => studyReport(m, g, solve(g), { action: 'open', hero: 2, opener: 2 })).toThrow();
    expect(() => studyReport(m, g, solveMultiPushFold(m, g), { action: 'open', hero: 0, opener: 0 })).toThrow();
  });
});

describe('study: chipEV vs ICM, bounty', () => {
  const bubble = withTableSize(withStage(sitePreset('stars'), 'bubble'), 6);

  it('bubble: ICM calls tighter than chipEV (diff grid lists the dropped hands), bubble factors > 1', () => {
    const sp = studyGames(bubble, choice({ action: 'call', heroFromBb: 0, openerFromBb: 1 }), 'icm');
    const [a, b] = sp.games.map((sg) => studyReport(m, sg.game, solve(sg.game), sp.node));
    const d = strategyDiff(a.freq, b.freq);
    expect(d.pctB).toBeLessThan(d.pctA - 3);
    expect(d.onlyA.length).toBeGreaterThan(5);
    expect(d.onlyB).toEqual([]);
    expect(d.delta[idx('AA')]).toBe(0);
    expect(a.bf).toEqual([]);
    expect(b.bf).toHaveLength(1);
    expect(b.bf[0].vs).toBe(sp.node.opener);
    expect(b.bf[0].bf).toBeGreaterThan(1);
    expect(b.bf[0].rp).toBeGreaterThan(0);
    expect(b.chipValue).toBeGreaterThan(0);
    // The ICM EV difference converts back to bb at the chip value.
    const x = idx('A9o');
    expect((b.evAction[x] - b.evFold[x]) / b.chipValue).toBeCloseTo(b.diffBb[x], 12);
  });

  it('open node bubble factors: one per responder', () => {
    const sp = studyGames(bubble, choice({ mode: 'icm', heroFromBb: 3 }), 'none'); // CO of 6-max
    const g = sp.games[0].game;
    const bfs = confrontationBfs(g, sp.node);
    expect(bfs.map((b) => b.vs)).toEqual([3, 4, 5]);
    expect(bfs.every((b) => b.bf > 1)).toBe(true);
  });

  it('PKO with per-seat stacks: the big stack calls the covered short stack wider with the bounty', () => {
    const s = { ...withTableSize(withStage(sitePreset('gg'), 'mid'), 6), stacks: [30, 30, 30, 30, 6, 30], buttonSeat: 4 };
    // Seat 5 (6bb) is the SB: hero BB (30bb) facing the SB shove.
    const sp = studyGames(s, choice({ stackSource: 'settings', pko: true, action: 'call', heroFromBb: 0, openerFromBb: 1 }), 'bounty');
    expect(sp.games.map((sg) => !!sg.game.bounty)).toEqual([true, false]);
    const [a, b] = sp.games.map((sg) => studyReport(m, sg.game, solve(sg.game), sp.node));
    const d = strategyDiff(a.freq, b.freq);
    expect(d.pctA).toBeGreaterThan(d.pctB);
    expect(d.onlyA.length).toBeGreaterThan(0);
  });
});

describe('study: summaries, units, filters, borderline', () => {
  it('range summary: % and combos as rangePercent, pure / mixed / never classes', () => {
    const freq = new Array(169).fill(0);
    freq[idx('AA')] = 1;
    freq[idx('AKs')] = 0.5;
    const diffBb = new Array(169).fill(-1);
    diffBb[idx('AA')] = 3;
    diffBb[idx('AKs')] = 0;
    const s = rangeSummary({ freq, diffBb });
    expect(s.pct).toBeCloseTo(rangePercent(freq), 12);
    expect(s.combos).toBe(8);
    expect([s.pure, s.mixed, s.never]).toEqual([1, 1, 167]);
    expect(s.evVsFold).toBeCloseTo((6 * 3) / 1326, 12);
  });

  it('hand filters', () => {
    expect(filterClasses('all')).toHaveLength(169);
    expect(filterClasses('pairs')).toHaveLength(13);
    expect(filterClasses('suited')).toHaveLength(78);
    expect(filterClasses('offsuit')).toHaveLength(78);
    expect(filterClasses('broadway')).toHaveLength(20);
    expect(filterClasses('ax')).toHaveLength(24);
    const by = (l: string) => HAND_CLASSES[idx(l)];
    expect(matchesFilter(by('KTo'), 'broadway')).toBe(true);
    expect(matchesFilter(by('K9s'), 'broadway')).toBe(false);
    expect(matchesFilter(by('AA'), 'ax')).toBe(false);
    expect(matchesFilter(by('A2o'), 'ax')).toBe(true);
  });

  it('borderline hands: smallest |EV difference| first, within the filter', () => {
    const diffBb = HAND_CLASSES.map((h) => (h.index % 7) - 3 + h.index / 1000);
    const b = borderline({ diffBb }, 5);
    expect(b).toHaveLength(5);
    const abs = b.map((h) => Math.abs(diffBb[h]));
    expect(abs).toEqual([...abs].sort((x, y) => x - y));
    expect(Math.min(...diffBb.map(Math.abs))).toBe(abs[0]);
    const pairs = borderline({ diffBb }, 50, 'pairs');
    expect(pairs).toHaveLength(13);
    expect(pairs.every((h) => HAND_CLASSES[h].type === 'pair')).toBe(true);
  });

  it('strategy diff', () => {
    const a = new Array(169).fill(0);
    const b = new Array(169).fill(0);
    a[0] = 1; b[0] = 1; a[1] = 1; b[2] = 0.6; a[3] = 0.4; b[3] = 0.45;
    const d = strategyDiff(a, b);
    expect(d.onlyA).toEqual([1]);
    expect(d.onlyB).toEqual([2]);
    expect(d.delta[3]).toBeCloseTo(0.05, 12);
  });

  it('EV formatting: chipEV net bb, ICM % pool + buy-ins', () => {
    const chipR = { mode: 'chipEV' as const, stacks: [10, 10], node: { action: 'open' as const, hero: 0, opener: 0 }, chipValue: 1 };
    expect(formatEv(chipR, 11.25, 100)).toBe('+1.25bb');
    expect(formatEv(chipR, 9.5, 100)).toBe('−0.50bb');
    expect(formatDiff(chipR, 0.123, 100)).toBe('+0.12bb');
    expect(formatDiff(chipR, NaN, 100)).toBe('—');
    const icmR = { ...chipR, mode: 'icm' as const, chipValue: 0.001 };
    expect(formatEv(icmR, 0.0125, 200)).toBe('1.250% pool = 2.500 buy-in');
    expect(formatDiff(icmR, 2, 200)).toBe('+0.2000% pool = +0.4000 buy-in (≈ +2.00bb)');
    // PKO payouts are shares of the non-bounty pool.
    expect(poolInBuyIns(sitePreset('gg'))).toBeCloseTo(sitePreset('gg').fieldSize * 0.5, 9);
    expect(poolInBuyIns(sitePreset('stars'))).toBe(sitePreset('stars').fieldSize);
  });

  it('a chipEV game with BB ante solves (smoke of the default spot)', () => {
    const sp = studyGames(sitePreset('gg'), choice(), 'none');
    expect(sp.errors).toEqual([]);
    const rep = studyReport(m, sp.games[0].game, solve(sp.games[0].game), sp.node);
    expect(rep.labels[rep.node.hero]).toBe('BTN');
    expect(rep.converged).toBe(true);
    expect(chip([1, 1], BB_ANTE).stacks).toHaveLength(2);
  });
});
