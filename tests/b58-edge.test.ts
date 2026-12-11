// B-58 package QA (tester): edge cases of the node rule, degenerate rule, table plan / rotation, satellite draw,
// premium dealing, bounded unit, tie wording and table records / replays not covered by b58-table / b60 / b61 / b65.
import { describe, expect, it } from 'vitest';
import { rng } from '../src/lib/cards';
import {
  bountyMean as bountyMeanDrill, defaultDrillConfig, defaultPko, DrillConfig, drillRecord, MIN_BB, ownAvg, PUSH_FOLD_MAX_BB, pushFoldNodeOk,
  pushFoldSkip, readRecord, scoreDecision, drillBountyBb,
} from '../src/lib/drill';
import { explainDecision } from '../src/lib/drillExplain';
import { dealPremium, premiumNode } from '../src/lib/drillPremium';
import { levelGroupOf, replaySpot } from '../src/lib/drillReport';
import { drawFieldStacks, satelliteDraw, satPlayersLeft } from '../src/lib/drillSatellite';
import { tablePlan, turnSettings } from '../src/lib/drillTable';
import { generateTableSpot } from '../src/lib/drillTableSpot';
import { bountyRatio } from '../src/lib/pkoRatio';
import { bountyPayoff, effectiveChoice, solveMultiPushFold } from '../src/lib/pushfoldMulti';
import { EV_TIE_BB, isDegenerate, STUDY_SOLVE, StudyNode, studyReport } from '../src/lib/study';
import { bountyMean, sitePreset, TournamentSettings, withEventType, withFieldSize, withStage } from '../src/lib/tournament';
import { m } from './helpers';

const N = 169;
const open = (hero: number): StudyNode => ({ action: 'open', hero, opener: hero });
const call = (hero: number, opener: number): StudyNode => ({ action: 'call', hero, opener });

/** U-1 fixture (BACKLOG B-58 AC 3): FT, 8-max, GG PKO; hero seat 4, button seat 2. */
const u1: TournamentSettings = {
  ...withStage(sitePreset('gg'), 'finalTable'), stacks: [45, 12, 28, 8, 60, 19, 33, 15], bounties: [3, 1, 2, 1, 5, 1.5, 2, 1], heroSeat: 4, buttonSeat: 2,
};
const tcfg = (patch: Partial<DrillConfig> = {}): DrillConfig => ({ ...defaultDrillConfig(u1), ...patch });

describe('pushFoldSkip boundaries', () => {
  it('call: a 20bb shover is drillable, 20.5bb is deep', () => {
    expect(pushFoldSkip([20, 10, 10, 10, 10, 10], call(5, 0))).toBeNull();
    expect(pushFoldSkip([20.5, 10, 10, 10, 10, 10], call(5, 0))).toBe('deep');
    expect(PUSH_FOLD_MAX_BB).toBe(20);
  });
  it('open at UTG: effective 12bb allowed, 12.5bb openDepth', () => {
    expect(pushFoldSkip([12, 30, 30, 30, 30, 30], open(0))).toBeNull();
    expect(pushFoldSkip([12.5, 30, 30, 30, 30, 30], open(0))).toBe('openDepth');
    // UTG at exactly 20bb, everyone behind ≤ 12: eff 12 → allowed (hero not > 20).
    expect(pushFoldSkip([20, 12, 8, 6, 5, 4], open(0))).toBeNull();
  });
  it('BTN deep hero: effective exactly 20 allowed, 20.5 heroDeep', () => {
    expect(pushFoldSkip([10, 10, 10, 45, 20, 8], open(3))).toBeNull();
    expect(pushFoldSkip([10, 10, 10, 45, 20.5, 8], open(3))).toBe('heroDeep');
  });
  it('heads-up: the SB is never "early" (deep SB allowed into a ≤ 20bb BB)', () => {
    expect(pushFoldSkip([45, 15], open(0))).toBeNull();
    expect(pushFoldSkip([45, 25], open(0))).toBe('heroDeep');
  });
  it('3-handed: the BTN (position 0) has the BTN exception', () => {
    expect(pushFoldSkip([45, 10, 8], open(0))).toBeNull();
    expect(pushFoldSkip([45, 10, 8], open(1))).toBeNull();
  });
});

describe('isDegenerate boundaries (PURE 0.995 / NEVER 0.005)', () => {
  const fill = (f: number, mode: 'chipEV' | 'icm', one?: number) => {
    const freq = new Array<number>(N).fill(f);
    if (one !== undefined) freq[0] = one;
    return { freq, mode };
  };
  it('exactly 0.995 everywhere is degenerate; one class at 0.9949 is not', () => {
    expect(isDegenerate(fill(0.995, 'icm'))).toBe(true);
    expect(isDegenerate(fill(1, 'icm', 0.9949))).toBe(false);
  });
  it('exactly 0.005 everywhere is degenerate in chipEV only; one class at 0.0051 is not', () => {
    expect(isDegenerate(fill(0.005, 'chipEV'))).toBe(true);
    expect(isDegenerate(fill(0.005, 'icm'))).toBe(false);
    expect(isDegenerate(fill(0, 'chipEV', 0.0051))).toBe(false);
  });
  it('a typed array works (worker reports)', () => {
    expect(isDegenerate({ freq: new Float64Array(N).fill(1), mode: 'chipEV' })).toBe(true);
  });
});

describe('table rotation', () => {
  it('turnSettings wraps for negative turns and multiples of n; rotate off ignores the turn', () => {
    expect(turnSettings(u1, true, -1).buttonSeat).toBe(1);
    expect(turnSettings(u1, true, 8).buttonSeat).toBe(2);
    expect(turnSettings(u1, true, 17).buttonSeat).toBe(3);
    expect(turnSettings(u1, false, 3)).toBe(u1);
    expect(turnSettings(u1, true, 0)).toBe(u1);
  });
  it('a full cycle visits every button seat once and turn k + n equals turn k', () => {
    const c = tcfg({ rotate: true });
    const buttons = Array.from({ length: 8 }, (_, t) => tablePlan(u1, c, t).settings.buttonSeat);
    expect(new Set(buttons).size).toBe(8);
    for (let t = 0; t < 8; t++) expect(tablePlan(u1, c, t + 8).nodes).toEqual(tablePlan(u1, c, t).nodes);
  });
  it('stacks / bounties by seat are unchanged on every turn (only the button moves)', () => {
    const c = tcfg({ rotate: true });
    for (let t = 0; t < 8; t++) {
      const p = tablePlan(u1, c, t);
      expect(p.settings.stacks).toEqual(u1.stacks);
      p.seats.forEach((seat, pos) => {
        expect(p.game!.stacks[pos]).toBe(u1.stacks![seat - 1]);
        expect(p.game!.bounty!.units[pos]).toBe(u1.bounties![seat - 1]);
      });
      expect(p.seats[p.hero]).toBe(4);
    }
  });
});

describe('tablePlan edge settings', () => {
  it('hero seat not at the table → error', () => {
    expect(tablePlan({ ...u1, heroSeat: 9 }, tcfg()).errors[0]).toMatch(/ghế 9/);
  });
  it('only open enabled with the hero in the BB: no node, rotate hint', () => {
    const p = tablePlan(u1, tcfg({ nodes: ['open'] }));
    expect(p.nodes).toEqual([]);
    expect(p.errors[0]).toMatch(/thử bật Xoay button$/);
  });
  it('only call enabled: no open node even where the hero could open', () => {
    const p = tablePlan(u1, tcfg({ nodes: ['call'], rotate: true }), 1); // hero SB
    expect(p.nodes.every((x) => x.action === 'call')).toBe(true);
    expect(p.nodes.length).toBe(3);
  });
  it('stack exactly 100bb accepted; 100.5bb names the seat', () => {
    expect(tablePlan({ ...u1, stacks: [45, 12, 28, 8, 100, 19, 33, 15] }, tcfg()).errors).toEqual([]);
    expect(tablePlan({ ...u1, stacks: [45, 12, 28, 8, 100.5, 19, 33, 15] }, tcfg()).errors[0]).toMatch(/ghế 5/);
  });
  it('every seat deeper than 20bb: no node; with rotate on, no rotate hint', () => {
    const deep = { ...u1, stacks: [45, 22, 28, 30, 60, 21, 33, 25] };
    const p = tablePlan(deep, tcfg());
    expect(p.nodes).toEqual([]);
    expect(p.skipped.every((x) => x.reason === 'deep')).toBe(true);
    expect(p.errors).toHaveLength(1);
    expect(tablePlan(deep, tcfg({ rotate: true })).errors[0]).not.toMatch(/Xoay/);
  });
  it('non-bounty event: no bounty in the game even with config PKO on', () => {
    const fz: TournamentSettings = { ...withEventType(u1, 'freezeout'), stacks: u1.stacks, heroSeat: 4, buttonSeat: 2 };
    delete fz.bounties;
    expect(tablePlan(fz, tcfg({ pko: true })).game!.bounty).toBeUndefined();
  });
  it('missing per-seat bounties at the final table default to bountyMean (≈ 11.18), KO to 1', () => {
    const nb: TournamentSettings = { ...u1 };
    delete nb.bounties;
    const units = tablePlan(nb, tcfg()).game!.bounty!.units;
    for (const u of units) expect(u).toBeCloseTo(Math.sqrt(1000 / 8), 9);
    const ko: TournamentSettings = { ...withEventType(u1, 'ko'), stacks: u1.stacks, heroSeat: 4, buttonSeat: 2 };
    delete ko.bounties;
    expect(tablePlan(ko, tcfg()).game!.bounty!.units).toEqual(new Array(8).fill(1));
  });
  it('property: random tables — nodes pass the rule, skipped carry the rule reason, nothing is lost', () => {
    const rand = rng(2026);
    for (let i = 0; i < 400; i++) {
      const n = 2 + Math.floor(rand() * 8);
      const stacks = Array.from({ length: n }, () => Math.round((1 + rand() * 59) * 2) / 2);
      const s: TournamentSettings = {
        ...withStage(sitePreset('gg'), 'finalTable'), stacks, heroSeat: 1 + Math.floor(rand() * n), buttonSeat: 1 + Math.floor(rand() * n), playersLeft: n,
      };
      delete s.bounties;
      const p = tablePlan(s, tcfg({ rotate: true }));
      if (!p.game) continue;
      const g = p.game.stacks;
      for (const x of p.nodes) expect(pushFoldNodeOk(g, x)).toBe(true);
      for (const k of p.skipped) {
        const node = k.pos === p.hero ? open(p.hero) : call(p.hero, k.pos);
        expect(pushFoldSkip(g, node)).toBe(k.reason);
      }
      const expected = (p.hero < n - 1 ? 1 : 0) + p.hero;
      expect(p.nodes.length + p.skipped.length).toBe(expected);
    }
  });
});

describe('generateTableSpot', () => {
  it('candidates are a permutation of the plan nodes; nodeType = first candidate; rotation moves the button', () => {
    const c = tcfg({ rotate: true });
    for (let t = 0; t < 8; t++) {
      const sp = generateTableSpot(u1, c, t, rng(t + 1));
      const plan = tablePlan(u1, c, t);
      const key = (x: StudyNode) => `${x.action}${x.hero}${x.opener}`;
      expect(sp.candidates.map(key).sort()).toEqual(plan.nodes.map(key).sort());
      expect(sp.nodeType).toBe(sp.candidates[0].action);
      expect(sp.settings.buttonSeat).toBe(((2 - 1 + t) % 8) + 1);
      expect(sp.table!.seats).toEqual(plan.seats);
    }
  });
});

describe('satellite draw edge cases', () => {
  it('never throws and every draw passes pushFoldNodeOk at every table size (2..9), both node types', () => {
    const rand = rng(11);
    for (let n = 2; n <= 9; n++) {
      for (const types of [['open'], ['call'], ['open', 'call']] as const) {
        for (let i = 0; i < 300; i++) {
          const d = satelliteDraw(n, 28, types, rand);
          expect(d.stacks).toHaveLength(n);
          expect(pushFoldNodeOk(d.stacks, d.node)).toBe(true);
          expect(d.stacks.every((v) => v >= MIN_BB && v <= 80)).toBe(true);
        }
      }
    }
  });
  it('players left: a field of S + 1 always gives S + 1 (clamped)', () => {
    const s: TournamentSettings = { ...withFieldSize(withEventType(sitePreset('gg'), 'satellite'), 11), seats: 10 };
    const rand = rng(5);
    for (let i = 0; i < 300; i++) expect(satPlayersLeft(s, rand)).toBe(11);
  });
  it('drawFieldStacks: 0.5bb grid, inside [lo, hi], custom bounds respected', () => {
    const rand = rng(8);
    const a = drawFieldStacks(3000, 28, rand);
    expect(a.every((v) => v >= MIN_BB && v <= 80 && Number.isInteger(v * 2))).toBe(true);
    const b = drawFieldStacks(3000, 28, rand, 5, 30);
    expect(b.every((v) => v >= 5 && v <= 30)).toBe(true);
    const mean = a.reduce((x, y) => x + y, 0) / a.length;
    expect(Math.abs(mean - 28)).toBeLessThan(2); // mean-preserving up to the clamps
  });
});

describe('bountyMean / effectiveChoice / bountyRatio edges', () => {
  it('bountyMean: players left ≥ field → 1; progressive clamped to [0, 1]', () => {
    expect(bountyMean(100, 100, 0.5)).toBe(1);
    expect(bountyMean(100, 200, 0.5)).toBe(1);
    expect(bountyMean(1000, 10, 2)).toBeCloseTo(100, 9);
    expect(bountyMean(1000, 10, -1)).toBe(1);
    expect(bountyMeanDrill).toBe(bountyMean);
  });
  it('effectiveChoice returns the same object when nothing changes (per-seat stacks + PKO)', () => {
    const c = { mode: 'icm' as const, stackSource: 'settings' as const, uniformBb: 10, pko: true };
    expect(effectiveChoice(u1, c)).toBe(c);
    const u = { ...c, stackSource: 'uniform' as const, pko: false };
    expect(effectiveChoice(u1, u)).toBe(u);
  });
  it('bountyRatio: empty units → null; a non-bounty event → null', () => {
    expect(bountyRatio(u1, [], 20)).toBeNull();
    expect(bountyRatio(withEventType(u1, 'freezeout'), [1, 2], 20)).toBeNull();
    const r = bountyRatio(u1, [1, 3], 10)!;
    expect(r.meanUnits).toBe(2);
    expect(r.ratio).toBeCloseTo(r.bb / 10, 12);
  });
  it('defaultPko: table source on at every stage of a bounty event; never on a non-bounty event', () => {
    expect(defaultPko(withStage(u1, 'early'), 'table')).toBe(true);
    expect(defaultPko(withStage(u1, 'early'), 'random')).toBe(false);
    expect(defaultPko(withEventType(u1, 'freezeout'), 'table')).toBe(false);
  });
});

describe('premium dealing edges', () => {
  const freq = (f: number) => new Array<number>(N).fill(f);
  it('premiumNode: ICM with play share 4.9% yes, 5.1% no; chipEV / no freq never', () => {
    expect(premiumNode({ mode: 'icm', freq: freq(0.049) })).toBe(true);
    expect(premiumNode({ mode: 'icm', freq: freq(0.051) })).toBe(false);
    expect(premiumNode({ mode: 'chipEV', freq: freq(0) })).toBe(false);
    expect(premiumNode({ mode: 'icm' })).toBe(false);
  });
  it('a non-premium node consumes no PRNG draw and returns deal()', () => {
    let calls = 0;
    const rand = () => { calls++; return 0; };
    const h = { cards: [0, 1] as [number, number], cls: 3, hard: false };
    // B-10: cast (a non-premium node never reads the hard-hand fields diffBb / shown); the test only compiled untyped.
    expect(dealPremium({ mode: 'chipEV', freq: freq(0) } as Parameters<typeof dealPremium>[0], () => h, rand)).toBe(h);
    expect(calls).toBe(0);
  });
});

describe('bounded unit edges', () => {
  const rep = (patch: object = {}) => ({
    mode: 'icm' as const, evFold: new Array<number>(N).fill(0.001), evAction: new Array<number>(N).fill(0.5), freq: new Array<number>(N).fill(1),
    chipValue: 0.01, heroChipValue: 0.01, stacks: [10, 20, 10], node: call(2, 0), ...patch,
  });
  it('call-best side: loss and stake capped at the hero stack in a satellite spot', () => {
    const s = scoreDecision({ ...rep(), sat: 3 }, 0, 'fold');
    expect(s.best).toBe('play');
    expect(s.lossBb).toBe(10);
    expect(s.stakeBb).toBe(10);
  });
  it('ownAvg is null in chipEV, without stacks / node, or with a non-positive EV(fold)', () => {
    expect(ownAvg({ ...rep(), mode: 'chipEV', sat: 3 })).toBeNull();
    expect(ownAvg({ ...rep(), stacks: undefined, sat: 3 })).toBeNull();
    expect(ownAvg({ ...rep({ evFold: new Array<number>(N).fill(0) }), sat: 3 })).toBeNull();
  });
  it('a missing marginal chip value uses the own-average unit (locked stack noise)', () => {
    expect(ownAvg(rep({ heroChipValue: undefined }))).toBeCloseTo(0.001 / 10, 12);
    expect(ownAvg(rep({ heroChipValue: 0 }))).toBeCloseTo(0.001 / 10, 12);
  });
});

describe('B-65(a) tie boundary', () => {
  function report(eq: number, be: number, d: number) {
    const diffBb = new Array<number>(N).fill(-2);
    diffBb[0] = d;
    const equity = new Array<number>(N).fill(0.3);
    equity[0] = eq;
    return {
      node: call(5, 0), labels: ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'], stacks: [10, 10, 10, 10, 10, 10],
      equity, pCalled: null, breakEven: be, mode: 'chipEV' as const, bf: [], diffBb, chipValue: 1,
    };
  }
  it('|d| exactly EV_TIE_BB is not a tie; just under is', () => {
    expect(explainDecision(report(0.5, 0.49, EV_TIE_BB), 0, null, null).join('\n')).toMatch(/→ đủ\./);
    expect(explainDecision(report(0.5, 0.49, -EV_TIE_BB), 0, null, null).join('\n')).toMatch(/→ không đủ\./);
    expect(explainDecision(report(0.5, 0.49, EV_TIE_BB - 1e-9), 0, null, null).join('\n')).toMatch(/ngang EV/);
  });
  it('the verdict follows d even when equity disagrees (equity above break-even, d < 0)', () => {
    const t = explainDecision(report(0.52, 0.48, -0.3), 0, null, null).join('\n');
    expect(t).toMatch(/→ không đủ\./);
    expect(t).toContain('52.0%');
  });
});

describe('table records and replays: edges', () => {
  // A 9-seat FT PKO table, hero SB (button seat 9): open + calls.
  const t9: TournamentSettings = {
    ...withStage(sitePreset('gg'), 'finalTable'), tableSize: 9, playersLeft: 9, stacks: [14, 9, 25, 18, 7, 40, 11, 16, 30],
    bounties: [2.5, 1, 4, 1.5, 1, 6, 2, 1, 3], heroSeat: 1, buttonSeat: 9,
  };
  const c9 = { ...defaultDrillConfig(t9), source: 'table' as const };
  const sp = generateTableSpot(t9, c9, 0, rng(9));
  const node = sp.candidates[0];
  const r = studyReport(m, sp.game, solveMultiPushFold(m, sp.game, STUDY_SOLVE), node);
  const rec = drillRecord(sp, node, 0, scoreDecision(r, 0, 'fold'), 'sess', new Date('2026-12-10T00:00:00Z'), { hard: true, prem: true, level: null });

  it('9-seat PKO record: table keys, prem, JSON well under the 4,000-byte spot cap', () => {
    expect(rec.spot.table!.seats).toHaveLength(9);
    expect(rec.spot.prem).toBe(true);
    expect(JSON.stringify(rec.spot).length).toBeLessThan(4000);
    expect(readRecord(JSON.parse(JSON.stringify(rec)))).not.toBeNull();
  });
  it('9-seat replay deep-equals the original game, hero / button seats restored', () => {
    const it0 = replaySpot(t9, JSON.parse(JSON.stringify(rec)))!;
    expect(it0).not.toBeNull();
    expect(it0.spot.game).toEqual(sp.game);
    expect(it0.spot.settings.heroSeat).toBe(1);
    expect(it0.spot.settings.buttonSeat).toBe(9);
    expect(it0.changed).toBe(false);
  });
  it('a replayed table record groups as replay, not table', () => {
    expect(levelGroupOf({ ...rec, spot: { ...rec.spot, replay: true } })).toBe('replay');
  });
  it('table avg bounds 1 and 1000 accepted; identity seat order accepted', () => {
    const mod = (table: object) => ({ ...rec, spot: { ...rec.spot, table: { ...rec.spot.table!, ...table } } });
    expect(replaySpot(t9, mod({ avg: 1 }))).not.toBeNull();
    expect(replaySpot(t9, mod({ avg: 1000 }))).not.toBeNull();
    expect(replaySpot(t9, mod({ seats: [1, 2, 3, 4, 5, 6, 7, 8, 9] }))).not.toBeNull();
    expect(replaySpot(t9, mod({ seats: [1, 2, 3, 4, 5, 6, 7, 8, 9.5] }))).toBeNull();
  });
  it('a sat key is dropped on replay when the current settings are not a satellite (code-review B-58)', () => {
    const it0 = replaySpot(t9, { ...rec, spot: { ...rec.spot, sat: 4 } })!;
    expect(t9.eventType).not.toBe('satellite');
    expect(it0.spot.sat).toBeUndefined();
  });
});

describe('drillBountyBb uses the graded unit (review: bounded own-average unit)', () => {
  it('a near-locked ICM stack: bounty bb divided by ownAvg, not the marginal chip value', () => {
    const g = { bounty: { units: [1, 1, 1], share: 0.5, progressive: 0.5, buyIn: 0.01 } };
    // own = EV(fold) / hero stack = 0.001 / 10 = 1e-4; marginal 1e-5 → ratio 0.1 < BOUNDED_RATIO.
    const r = {
      mode: 'icm' as const, chipValue: 0.01, heroChipValue: 1e-5, evFold: new Array<number>(169).fill(0.001), stacks: [10, 20, 10],
      node: { action: 'call' as const, hero: 2, opener: 0 },
    };
    const own = ownAvg(r)!;
    expect(own).toBeCloseTo(1e-4, 12);
    expect(drillBountyBb(g, r)).toBeCloseTo(bountyPayoff(g, 1) / own, 9);
  });
});
