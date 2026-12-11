// B-58 simplify: the game-free rotation count, the plan cache keyed on the fields a plan reads, the shared spot tail
// (spotFromStacks / toSeatOrder) and the per-report premium cache keep the shipped results.
import { describe, expect, it } from 'vitest';
import { rng } from '../src/lib/cards';
import { defaultDrillConfig, DrillConfig, DrillSetupError, spotFromStacks, toSeatOrder } from '../src/lib/drill';
import { dealPremium, PREMIUM, premiumNode } from '../src/lib/drillPremium';
import { tablePlan } from '../src/lib/drillTable';
import { planOf } from '../src/lib/drillTableInfo';
import { generateTableSpot, nextTableSpot } from '../src/lib/drillTableSpot';
import { seatOrder } from '../src/lib/pushfoldMulti';
import { sitePreset, TournamentSettings, withStage } from '../src/lib/tournament';

const base: TournamentSettings = { ...withStage(sitePreset('gg'), 'finalTable'), stacks: [45, 12, 28, 8, 60, 19, 33, 15], heroSeat: 4, buttonSeat: 2 };
const cfg = (patch: Partial<DrillConfig> = {}): DrillConfig => ({ ...defaultDrillConfig(base), ...patch });

describe('rotation count without game builds', () => {
  // Random tables (2..9 seats, 2..42bb), every hero seat, valid and odd button seats (0, past the table, non-integer).
  const r = rng(58);
  const tables = Array.from({ length: 25 }, () => Array.from({ length: 2 + Math.floor(r() * 8) }, () => Math.round((2 + r() * 40) * 2) / 2));
  it('plan.rotation is the sum of the turn plans\' nodes over one rotation', () => {
    for (const stacks of tables) {
      for (const buttonSeat of [1, 2, stacks.length, 0, stacks.length + 1, 1.5]) {
        for (const heroSeat of [1, stacks.length]) {
          const s = { ...base, stacks, heroSeat, buttonSeat, playersLeft: stacks.length };
          for (const nodes of [['open'], ['call'], ['open', 'call']] as DrillConfig['nodes'][]) {
            const c = cfg({ nodes, rotate: true });
            const sum = stacks.reduce((k, _, t) => k + tablePlan(s, c, t).nodes.length, 0);
            expect(tablePlan(s, cfg({ nodes })).rotation).toBe(sum);
          }
        }
      }
    }
  });
  it('nextTableSpot deals the first turn whose plan has a node (else the last turn), as the plan-per-turn loop did', () => {
    for (const stacks of tables) {
      const s = { ...base, stacks, heroSeat: 1, buttonSeat: 1, playersLeft: stacks.length };
      const c = cfg({ rotate: true });
      for (const turn of [0, 3]) {
        let t = turn;
        while (t < turn + stacks.length - 1 && !tablePlan(s, c, t).nodes.length) t++;
        let got: unknown, want: unknown;
        try { got = nextTableSpot(s, c, turn, rng(t)); } catch (e) { got = (e as Error).message; }
        try { want = { spot: generateTableSpot(s, c, t, rng(t)), turn: t }; } catch (e) { want = (e as Error).message; }
        expect(got).toEqual(want);
      }
    }
  });
});

describe('plan cache', () => {
  it('drafts differing only in fields the plan does not read share one plan; a read field gives another', () => {
    const p = planOf(base, cfg());
    expect(planOf(base, cfg({ hardShare: 0.9, stage: 'early', minBb: 7 }))).toBe(p);
    expect(planOf(base, cfg({ rotate: true }))).not.toBe(p);
    expect(planOf(base, cfg({ nodes: ['call'] }))).not.toBe(p);
    expect(planOf({ ...base }, cfg())).not.toBe(p);
  });
});

describe('spot tail helpers', () => {
  it('toSeatOrder puts action-order values back by seat (default: button = seat 1)', () => {
    for (let n = 2; n <= 9; n++) {
      const xs = Array.from({ length: n }, (_, p) => 10 + p);
      const bySeat = toSeatOrder(xs);
      seatOrder(n, 0).forEach((seat, p) => expect(bySeat[seat]).toBe(xs[p]));
      expect(toSeatOrder(xs, xs.map((_, p) => n - 1 - p))).toEqual(xs.slice().reverse());
    }
  });
  it('spotFromStacks: an invalid game is a DrillSetupError without retry', () => {
    const c = { ...defaultDrillConfig(sitePreset('gg')), source: 'random' as const };
    expect(() => spotFromStacks(sitePreset('gg'), c, [10, 0, 10], 3, undefined, () => ({ nodeType: 'open', candidates: [] })))
      .toThrow(DrillSetupError);
  });
});

describe('premium dealing cache', () => {
  it('premiumNode is decided once per report object', () => {
    const freq = new Array(169).fill(0);
    const r = { mode: 'icm' as const, freq };
    expect(premiumNode(r)).toBe(true);
    freq.fill(1); // a report never changes; the cached answer stands
    expect(premiumNode(r)).toBe(true);
    expect(premiumNode({ mode: 'icm', freq })).toBe(false);
  });
  it('dealPremium deals the same hands for the same seed on repeated calls', () => {
    const freq = new Array(169).fill(0);
    const r = { mode: 'icm' as const, freq, diffBb: new Array(169).fill(-3), shown: freq };
    const deal = (seed: number) => dealPremium(r, () => ({ cls: -1, cards: [0, 1] as [number, number], hard: false }), rng(seed));
    const a = Array.from({ length: 30 }, (_, i) => deal(i));
    expect(Array.from({ length: 30 }, (_, i) => deal(i))).toEqual(a);
    expect(a.some((d) => d.prem && PREMIUM.includes(d.cls))).toBe(true);
  });
});
