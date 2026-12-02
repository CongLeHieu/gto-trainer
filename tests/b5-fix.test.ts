// QA B-5 fixes: unreachable / rare call nodes (R-1, P-2), EV-tie bands and the Study target (P-1), borderline
// threshold (P-5), break-even equity and hero chip value (P-3, P-4), cached bubble factors (F-1), bounty comparison
// rule (R-6), every responder's range at open nodes (P-6).
import { describe, it, expect } from 'vitest';
import { bubbleFactor, matrixStateBudget } from '../src/lib/icm';
import { MultiGame, solveMultiPushFold } from '../src/lib/pushfoldMulti';
import {
  borderline, BORDERLINE_BB, bountyCompareAvailable, confrontationBfs, EV_TIE_BB, evBand, evBandCounts, formatDiff, heroChipValue,
  RARE_NODE, StudyChoice, studyGames, studyReport, STUDY_SOLVE,
} from '../src/lib/study';
import { sitePreset, withEventType, withStage } from '../src/lib/tournament';
import { chip, idx, shippedTieMatrix } from './helpers';

const m = shippedTieMatrix();
const NO_ANTE = { type: 'none' as const, amount: 0 };
const choice = (patch: Partial<StudyChoice> = {}): StudyChoice => ({
  mode: 'chipEV', stackSource: 'uniform', uniformBb: 10, pko: false, action: 'open', heroFromBb: 2, openerFromBb: 2, ...patch,
});
const solve = (g: MultiGame) => solveMultiPushFold(m, g, { evs: true });
const sngBubble: MultiGame = { stacks: [15, 12, 8, 20], ante: { type: 'bb', amount: 1 }, mode: 'icm', payouts: [0.5, 0.3, 0.2] };

describe('B-5 fix R-1 / P-2: call nodes the equilibrium does not reach', () => {
  it('reviewer repro: a forced caller in between (SB all-in on his blind) makes BB vs BTN unreachable', () => {
    const g: MultiGame = { stacks: [10, 10, 0.5, 10], ante: NO_ANTE, mode: 'chipEV' };
    const r = studyReport(m, g, solve(g), { action: 'call', hero: 3, opener: 1 });
    expect(r.nodeReach).toBe(0);
    expect(r.rare).toBe(true);
    expect(r.villainRange.every((x) => x === 0)).toBe(true);
    // The SB's own call node is reachable.
    expect(studyReport(m, g, solve(g), { action: 'call', hero: 2, opener: 1 }).rare).toBe(false);
  });

  it('poker-critic gg PKO example: the SB covers the BTN and (almost) always calls, BB vs BTN is rare', () => {
    const s = { ...withStage(sitePreset('gg'), 'mid'), stacks: [12, 30, 8, 15, 20, 10, 25, 18], bounties: [1, 2, 1, 1.5, 1, 1, 3, 1], heroSeat: 3, buttonSeat: 1 };
    const sp = studyGames(s, choice({ stackSource: 'settings', pko: true, action: 'call', heroFromBb: 0, openerFromBb: 2 }), 'none');
    const g = sp.games[0].game;
    const res = solve(g);
    const r = studyReport(m, g, res, sp.node);
    expect(r.node).toEqual({ action: 'call', hero: 7, opener: 5 });
    expect(r.nodeReach).toBeLessThan(RARE_NODE);
    expect(r.rare).toBe(true);
    // The SB's call vs the BTN is reached whenever the BTN shoves.
    const sb = studyReport(m, g, res, { action: 'call', hero: 6, opener: 5 });
    expect(sb.rare).toBe(false);
    expect(sb.nodeReach).toBeGreaterThan(0.05);
  });

  it('a normal node: the opener range shown is after the folds in between (≤ the raw shove range), reach consistent', () => {
    const g = chip([10, 10, 10, 10, 10, 10]);
    const res = solve(g);
    const r = studyReport(m, g, res, { action: 'call', hero: 5, opener: 0 }); // BB vs UTG, 4 players folded
    expect(r.rare).toBe(false);
    expect(r.villain).toBe(0);
    expect(r.villainRange.every((x, h) => x <= res.push[0][h] + 1e-3)).toBe(true);
    expect(r.villainRange[idx('AA')]).toBeLessThan(res.push[0][idx('AA')]); // AA blocks the callers' aces: conditioned
    expect(r.villainRange[idx('AA')]).toBeGreaterThan(0);
    expect(r.nodeReach).toBeGreaterThan(RARE_NODE);
    expect(r.reach).toBeCloseTo(res.reach[0] * r.nodeReach, 3);
    // The unrounded strategies are kept next to the published ones.
    expect(res.evs!.pushRaw[0].map((x) => Math.round(x * 1000) / 1000)).toEqual(res.push[0]);
    // Open nodes are never "rare" (each opener sub-game is solved given that the action folds to it).
    expect(studyReport(m, g, res, { action: 'open', hero: 4, opener: 4 }).rare).toBe(false);
  });
});

describe('B-5 fix P-1 / P-5: EV-tie band, Study target, borderline threshold', () => {
  it('bands by the sign of the EV difference; ties within EV_TIE_BB; frequencies only without EV', () => {
    expect(evBand(0.75, 0.026)).toBe('tie'); // T4s "shove 75%, +0.03bb" is noise, not a mix to learn
    expect(evBand(0.94, 0.154)).toBe('play'); // Q7s "call 94%, +0.154bb" is a pure call
    expect(evBand(0.3, -EV_TIE_BB)).toBe('fold');
    expect(evBand(1, NaN)).toBe('play'); // forced call
    expect(evBand(0.5, NaN)).toBe('tie');
    expect(evBand(0, NaN)).toBe('fold');
    const c = evBandCounts({ freq: new Array(169).fill(0.5), diffBb: new Array(169).fill(0).map((_, h) => (h - 84) / 100) });
    expect(c.play + c.tie + c.fold).toBe(169);
    expect(c.tie).toBe(9); // |h − 84| ≤ 4
  });

  it('Study solves at the tight target: few classes with a mixed frequency, none mixed outside the EV-tie band', () => {
    const g: MultiGame = { stacks: [10, 10], ante: NO_ANTE, mode: 'chipEV' };
    const tight = solveMultiPushFold(m, g, STUDY_SOLVE);
    expect(tight.target).toBe(STUDY_SOLVE.target);
    for (const node of [{ action: 'open', hero: 0, opener: 0 }, { action: 'call', hero: 1, opener: 0 }] as const) {
      const r = studyReport(m, g, tight, node);
      const mixedOutside = r.freq.filter((f, h) => f > 0.1 && f < 0.9 && Math.abs(r.diffBb[h]) >= EV_TIE_BB).length;
      expect(mixedOutside).toBe(0);
      expect(evBandCounts(r).tie).toBeLessThan(20);
    }
  });

  it('borderline list: only hands within maxAbs (none when nothing is close)', () => {
    const d = new Array(169).fill(2.6);
    expect(borderline({ diffBb: d }, 12, 'all', BORDERLINE_BB)).toEqual([]);
    d[5] = -0.2; d[7] = 0.01;
    expect(borderline({ diffBb: d }, 12, 'all', BORDERLINE_BB)).toEqual([7, 5]);
  });
});

describe('B-5 fix P-3 / P-4: break-even equity, hero chip value', () => {
  it('chipEV break-even = pot odds: HU 10bb, no ante, BB calls 9 to win 11 → 45%', () => {
    const g: MultiGame = { stacks: [10, 10], ante: NO_ANTE, mode: 'chipEV' };
    const r = studyReport(m, g, solve(g), { action: 'call', hero: 1, opener: 0 });
    expect(r.breakEven).toBeCloseTo(0.45, 9);
    expect(r.heroChipValue).toBe(1);
    expect(studyReport(m, g, solve(g), { action: 'open', hero: 0, opener: 0 }).breakEven).toBeNaN();
  });

  it('ICM needs more equity than chipEV on a bubble; the chip leader\'s chips are worth less than the table average', () => {
    const icmR = studyReport(m, sngBubble, solve(sngBubble), { action: 'call', hero: 3, opener: 1 });
    const chipG = { ...sngBubble, mode: 'chipEV' as const, payouts: undefined };
    const chipR = studyReport(m, chipG, solve(chipG), { action: 'call', hero: 3, opener: 1 });
    expect(chipR.breakEven).toBeGreaterThan(0.3);
    expect(chipR.breakEven).toBeLessThan(0.5);
    expect(icmR.breakEven).toBeGreaterThan(chipR.breakEven + 0.05);
    // BB 20bb (chip leader) vs SB 8bb.
    expect(icmR.heroChipValue).toBeLessThan(icmR.chipValue);
    expect(heroChipValue(sngBubble, 2)).toBeGreaterThan(icmR.heroChipValue);
    // The ICM EV difference converted with the hero's chips is bigger in bb than at the table average.
    const s = formatDiff(icmR, -0.1, 100);
    expect(s).toMatch(/≈ −0\.10bb chip TB bàn; ≈ −\d+\.\d\dbb chip hero\)$/);
    expect(formatDiff({ mode: 'icm', chipValue: 0.001 }, 2, 200)).toBe('+0.2000% pool = +0.4000 buy-in (≈ +2.00bb)');
  });
});

describe('B-5 fix F-1: bubble factors from one cached matrix per solve', () => {
  it('same values as one bubbleFactor call per opponent, and repeated reports reuse them', () => {
    const res = solve(sngBubble);
    const node = { action: 'open', hero: 0, opener: 0 } as const;
    const a = studyReport(m, sngBubble, res, node).bf;
    const direct = confrontationBfs(sngBubble, node);
    expect(a.map((x) => x.vs)).toEqual([1, 2, 3]);
    a.forEach((x, i) => expect(x.bf).toBeCloseTo(direct[i].bf, 12));
    expect(a[0].bf).toBeCloseTo(bubbleFactor(sngBubble.stacks, sngBubble.payouts!, 0, 1, undefined, { stateBudget: matrixStateBudget(4) }), 12);
    expect(studyReport(m, sngBubble, res, node).bf).toEqual(a);
  });
});

describe('B-5 fix R-6 / P-6', () => {
  it('bounty comparison only with per-seat stacks in a bounty event', () => {
    const gg = sitePreset('gg');
    expect(bountyCompareAvailable(gg, choice())).toBe(false); // uniform stacks
    expect(bountyCompareAvailable(gg, choice({ stackSource: 'settings' }))).toBe(false); // no per-seat stacks: falls back
    const withStacks = { ...gg, stacks: [10, 12, 8, 20, 15, 9, 11, 14] };
    expect(bountyCompareAvailable(withStacks, choice({ stackSource: 'settings' }))).toBe(true);
    expect(bountyCompareAvailable(withEventType(withStacks, 'freezeout'), choice({ stackSource: 'settings' }))).toBe(false);
  });

  it('open node: every responder\'s call range, in order, the BB last (= villainRange)', () => {
    const g = chip([10, 10, 10, 10, 10, 10]);
    const res = solve(g);
    const r = studyReport(m, g, res, { action: 'open', hero: 2, opener: 2 });
    expect(r.responders.map((x) => x.pos)).toEqual([3, 4, 5]);
    expect(r.responders[2].range).toEqual(r.villainRange);
    expect(r.responders[0].range).toEqual(res.call[2][3]);
    expect(studyReport(m, g, res, { action: 'call', hero: 5, opener: 2 }).responders).toEqual([]);
  });
});
