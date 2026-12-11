// B-61: honest PKO defaults — uniform stacks turn PKO off, missing per-seat bounties default to the stage's mean
// bounty, and the bounty / stack ratio helper.
import { describe, expect, it } from 'vitest';
import { bountyMean as drillBountyMean } from '../src/lib/drill';
import { bountyRatio } from '../src/lib/pkoRatio';
import { effectiveChoice, gameFromSettings, solveMultiPushFold } from '../src/lib/pushfoldMulti';
import { bountyMean, defaultSettings, sitePreset, withEventType, withStage, withTableSize } from '../src/lib/tournament';
import { m, pct } from './helpers';

const gg = defaultSettings(); // GG PKO, 1,000 runners, mid: 500 left
const choice = (patch: object = {}) => ({ mode: 'chipEV' as const, stackSource: 'settings' as const, uniformBb: 10, pko: true, ...patch });

describe('B-61 AC 1: uniform stacks turn PKO off', () => {
  it('effectiveChoice: pko false for uniform (chosen or fallen back), kept with per-seat stacks', () => {
    expect(effectiveChoice(gg, choice({ stackSource: 'uniform' })).pko).toBe(false);
    expect(effectiveChoice(gg, choice()).stackSource).toBe('uniform');
    expect(effectiveChoice(gg, choice()).pko).toBe(false);
    const seated = { ...gg, stacks: [10, 20, 30, 40, 15, 25, 35, 45] };
    expect(effectiveChoice(seated, choice()).pko).toBe(true);
  });
  it('gameFromSettings with uniform stacks and pko: no bounty', () => {
    expect(gameFromSettings(gg, choice({ stackSource: 'uniform' })).game.bounty).toBeUndefined();
  });
});

describe('B-61 AC 2: default per-seat bounties = bountyMean', () => {
  it('bountyMean lives in tournament.ts and drill.ts re-exports it', () => {
    expect(drillBountyMean).toBe(bountyMean);
  });
  it('GG PKO mid (1,000 / 500, progressive 0.5): ≈ 1.414', () => {
    const s = { ...gg, stacks: new Array<number>(8).fill(20) };
    expect(s.playersLeft).toBe(500);
    for (const u of gameFromSettings(s, choice()).game.bounty!.units) expect(u).toBeCloseTo(Math.SQRT2, 9);
  });
  it('final table, 8 left: ≈ 11.18', () => {
    const s = { ...withStage(gg, 'finalTable'), stacks: new Array<number>(8).fill(20) };
    expect(s.playersLeft).toBe(8);
    for (const u of gameFromSettings(s, choice()).game.bounty!.units) expect(u).toBeCloseTo(Math.sqrt(125), 9);
  });
  it('standard KO (progressive 0): 1', () => {
    const ko = withEventType(gg, 'ko');
    const s = { ...ko, stacks: new Array<number>(8).fill(20) };
    expect(gameFromSettings(s, choice()).game.bounty!.units).toEqual(new Array(8).fill(1));
  });
  it('explicit settings bounties are used as given (action order)', () => {
    const s = { ...gg, stacks: [10, 20, 30, 40, 15, 25, 35, 45], bounties: [1, 2, 3, 4, 5, 6, 7, 8] };
    const sg = gameFromSettings(s, choice());
    expect(sg.game.bounty!.units).toEqual(sg.seats.map((seat) => seat));
  });
});

describe('B-61 AC 3: bountyRatio', () => {
  it('GG PKO mid, per-seat stacks all 20bb, no bounties: 1.414×, ≈ 21.2bb, ratio ≈ 1.06 (warning)', () => {
    const s = { ...gg, stacks: new Array<number>(8).fill(20) };
    const g = gameFromSettings(s, choice()).game;
    const r = bountyRatio(s, g.bounty!.units, 20)!;
    expect(r.meanUnits).toBeCloseTo(1.414, 3);
    expect(r.bb).toBeCloseTo(21.2, 1);
    expect(r.ratio).toBeCloseTo(1.06, 2);
    expect(r.ratio > 1).toBe(true);
  });
  it('null without a bounty event', () => {
    expect(bountyRatio(sitePreset('stars'), [1, 1], 20)).toBeNull();
  });
});

describe('B-61: PKO widens the covering caller (replaces the uniform smoke check)', () => {
  it('6-max chipEV [10, 25, 12, 30, 15, 20]: the 30bb seat calls the 10bb UTG wider with PKO', () => {
    // Button seat 4: seat 1 (10bb) is UTG, seat 4 (30bb) the BTN, who covers every shover.
    const s = { ...withTableSize(gg, 6), stacks: [10, 25, 12, 30, 15, 20], buttonSeat: 4 };
    const on = gameFromSettings(s, choice());
    const off = gameFromSettings(s, choice({ pko: false }));
    expect(on.game.stacks).toEqual([10, 25, 12, 30, 15, 20]);
    const btn = 3;
    const callOn = pct(solveMultiPushFold(m, on.game).call[0][btn]);
    const callOff = pct(solveMultiPushFold(m, off.game).call[0][btn]);
    expect(callOn).toBeGreaterThan(callOff);
  });
});
