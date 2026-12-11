// B-5 simplify: helpers moved from the Study UI into lib/study.ts (shown frequencies, comparison of reports, control
// edits, effective stack, settings hero text) and the shared range / matrix helpers.
import { describe, it, expect } from 'vitest';
import { rangePercent, rangeWeight } from '../src/lib/hands';
import { CHART_MAX_ITERATIONS, CHART_TARGET } from '../src/lib/nashChart';
import { solveMultiPushFold } from '../src/lib/pushfoldMulti';
import {
  callProb, editChoice, effectiveStack, evBand, reportDiff, settingsHeroLabel, shownFreq, strategyDiff, STUDY_SOLVE, studyGames,
  studyReport, vsRange,
} from '../src/lib/study';
import { sitePreset, withStage } from '../src/lib/tournament';
import { chip, choice, idx, m, NO_ANTE, solve } from './helpers';

describe('B-5 simplify: shown frequencies and comparisons', () => {
  it('shownFreq: the mix inside the EV-tie band, else the pure action; without EV difference by frequency', () => {
    expect(shownFreq(0.4, 0.01)).toBe(0.4);
    expect(shownFreq(0.4, 0.2)).toBe(1);
    expect(shownFreq(0.6, -0.2)).toBe(0);
    expect(shownFreq(1, NaN)).toBe(1);
    expect(shownFreq(0.5, NaN)).toBe(0.5);
    expect(shownFreq(0.001, NaN)).toBe(0);
  });

  it('reports carry band[] / shown[] by that rule', () => {
    const g = chip([10, 10, 10, 10, 10, 10]);
    const res = solve(g);
    for (const node of [{ action: 'open', hero: 2, opener: 2 }, { action: 'call', hero: 5, opener: 2 }] as const) {
      const r = studyReport(m, g, res, node);
      r.freq.forEach((f, h) => {
        expect(r.band[h]).toBe(evBand(f, r.diffBb[h]));
        expect(r.shown[h]).toBe(shownFreq(f, r.diffBb[h]));
      });
    }
  });

  it('reportDiff = strategyDiff of the shown frequencies; null when a node is rare', () => {
    const g = chip([10, 10, 10, 10]);
    const a = studyReport(m, g, solve(g), { action: 'call', hero: 3, opener: 1 });
    const g2 = chip([12, 12, 12, 12]);
    const b = studyReport(m, g2, solve(g2), { action: 'call', hero: 3, opener: 1 });
    expect(reportDiff(a, b)).toEqual(strategyDiff(a.shown, b.shown));
    expect(reportDiff({ ...a, rare: true }, b)).toBeNull();
  });
});

describe('B-5 simplify: controls derived in the lib', () => {
  const gg = withStage(sitePreset('gg'), 'bubble'); // PKO, no per-seat stacks
  const withStacks = { ...gg, stacks: [10, 12, 8, 20, 15, 9, 11, 14] };

  it('studyGames reports the effective choice and comparison', () => {
    const sp = studyGames(gg, choice({ stackSource: 'settings', pko: true }), 'bounty');
    expect(sp.choice.stackSource).toBe('uniform'); // no per-seat stacks: falls back
    expect(sp.choice.pko).toBe(false);
    expect([sp.compare, sp.bountyEvent, sp.bountyCompare]).toEqual(['none', true, false]);
    const ok = studyGames(withStacks, choice({ stackSource: 'settings', pko: true }), 'bounty');
    expect([ok.compare, ok.bountyCompare, ok.games.length]).toEqual(['bounty', true, 2]);
    expect(studyGames(withStacks, choice(), 'icm').compare).toBe('icm');
  });

  it('editChoice: edits the effective choice; the bounty follows the stack source', () => {
    expect(editChoice(withStacks, choice(), { stackSource: 'settings' })).toMatchObject({ stackSource: 'settings', pko: true });
    expect(editChoice(withStacks, choice({ stackSource: 'settings', pko: true }), { stackSource: 'uniform' })).toMatchObject({ stackSource: 'uniform', pko: false });
    expect(editChoice(withStacks, choice({ stackSource: 'settings' }), { pko: true }).pko).toBe(true);
    // Per-seat stacks chosen but not in the settings: the edit applies to what is solved (uniform, no bounty; T-1).
    expect(editChoice(gg, choice({ stackSource: 'settings', pko: true }), { uniformBb: 12 })).toMatchObject({ stackSource: 'uniform', pko: false, uniformBb: 12 });
  });

  it('effective stack: call = min(hero, opener), open = min(hero, biggest stack behind)', () => {
    const stacks = [10, 25, 8, 15];
    expect(effectiveStack(stacks, { action: 'call', hero: 3, opener: 1 })).toBe(15);
    expect(effectiveStack(stacks, { action: 'call', hero: 2, opener: 0 })).toBe(8);
    expect(effectiveStack(stacks, { action: 'open', hero: 0, opener: 0 })).toBe(10);
    expect(effectiveStack(stacks, { action: 'open', hero: 2, opener: 2 })).toBe(8);
    expect(effectiveStack(stacks, { action: 'open', hero: 1, opener: 1 })).toBe(15);
  });

  it('settings hero text: the seat\'s position, and the solved one when it differs', () => {
    const s = { ...sitePreset('stars'), heroSeat: 1, buttonSeat: 1 }; // hero on the button
    const at = (patch: Parameters<typeof choice>[0]) => settingsHeroLabel(s, studyGames(s, choice(patch), 'none'));
    expect(at({ heroFromBb: null })).toBe('ghế 1: BTN');
    expect(at({ heroFromBb: null, action: 'call' })).toBe('ghế 1: BTN');
    const bb = { ...s, heroSeat: 3 }; // seat 3 = BB: cannot open, clamped to the SB
    expect(settingsHeroLabel(bb, studyGames(bb, choice({ heroFromBb: null }), 'none'))).toBe('ghế 3: BB → SB (BB không open shove)');
    const away = { ...s, heroSeat: 12 };
    expect(settingsHeroLabel(away, studyGames(away, choice({ heroFromBb: null }), 'none'))).toBe('ghế 12 không ở bàn → BTN');
  });
});

describe('B-5 simplify: shared helpers', () => {
  it('rangeWeight = rangePercent / 100; callProb = the first part of vsRange', () => {
    const g = chip([10, 10, 10], NO_ANTE);
    const res = solve(g);
    expect(rangeWeight(res.push[0])).toBeCloseTo(rangePercent(res.push[0]) / 100, 15);
    for (const l of ['AA', 'K9o', '72o']) expect(callProb(m, idx(l), res.call[0][2])).toBe(vsRange(m, idx(l), res.call[0][2])[0]);
  });

  it('Study solves use the Nash chart target / cap; EVs are typed arrays, forced callers NaN', () => {
    expect(STUDY_SOLVE).toMatchObject({ evs: true, target: CHART_TARGET, maxIterations: CHART_MAX_ITERATIONS });
    const res = solveMultiPushFold(m, chip([10, 10, 1], NO_ANTE), { evs: true }); // the BB is all-in on his blind
    expect(res.evs!.push[0]).toBeInstanceOf(Float64Array);
    expect(res.forced[0][2]).toBe(true);
    expect(Array.from(res.evs!.call[0][2]).every(Number.isNaN)).toBe(true);
    expect(Array.from(res.evs!.callFold[1][2]).every(Number.isNaN)).toBe(true);
  });
});
