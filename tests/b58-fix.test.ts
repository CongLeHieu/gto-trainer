// B-58 QA fixes (qa/reports/B-58/): bounded unit at risk (P-2), safe-vs-medium satellite spots (P-1), premium dealing
// only where a premium is folded (P-3), rotation past empty turns (R-1 / R-2 / T-1 / T-2 / T-3), record sat range (R-6),
// satellite ranges at any stage average (R-7).
import { describe, expect, it } from 'vitest';
import { rng } from '../src/lib/cards';
import {
  defaultDrillConfig, DrillConfig, drillRecord, DrillSpot, drillStageSettings, heroDiffBb, heroUnit, MIN_BB, ownAvg, pushFoldNodeOk, readRecord, scoreDecision,
} from '../src/lib/drill';
import { icmFloor, withSpotUnits } from '../src/lib/drillUnits';
import { dealPremium, PREMIUM, premiumNode } from '../src/lib/drillPremium';
import { replaySpot, satOf } from '../src/lib/drillReport';
import {
  generateDrillSpot, SAT_MEDIUM, SAT_MAX_BB, satelliteDraw, satelliteSpot, satelliteTable, satRange, SatBucket,
} from '../src/lib/drillSatellite';
import { NO_NODE, rotationNodeCount, tablePlan } from '../src/lib/drillTable';
import { generateTableSpot, nextTableSpot } from '../src/lib/drillTableSpot';
import { planInfo } from '../src/lib/drillTableInfo';
import { positionLabels, solveMultiPushFold } from '../src/lib/pushfoldMulti';
import { STUDY_SOLVE, studyReport } from '../src/lib/study';
import { EventType, sitePreset, TournamentSettings, withEventType, withFieldSize, withStage, withTableSize } from '../src/lib/tournament';
import { idx, shippedMatrix } from './helpers';

const N = 169;

describe('P-2: the bounded unit measures the at-risk average (EV(fold) − floor) and is decided once per node', () => {
  // U-1 (poker-critic): MTT final table, ICM, no PKO; hero seat 4 = 8bb, the shortest stack.
  const u1: TournamentSettings = {
    // B-10: 'mtt' is not an EventType (it only compiled untyped); it acts as a non-bounty event here. Cast, assertions unchanged.
    ...withEventType(withStage(sitePreset('gg'), 'finalTable'), 'mtt' as EventType), stacks: [45, 12, 28, 8, 60, 19, 33, 15], heroSeat: 4, buttonSeat: 2,
  };
  const cfg: DrillConfig = { ...defaultDrillConfig(u1), rotate: true, pko: false };
  const m = shippedMatrix(); // the critic's matrix (no ties): his 1.71bb
  const labels = positionLabels(8);
  const solved = Array.from({ length: 8 }, (_, t) => {
    const p = tablePlan(u1, cfg, t);
    const res = solveMultiPushFold(m, p.game!, STUDY_SOLVE);
    return { p, reports: p.nodes.map((node) => withSpotUnits(studyReport(m, p.game!, res, node), { game: p.game! })) };
  });
  it('the U-1 short stack never gets the own-average unit, on any rotation; grades equal the marginal-unit grades', () => {
    let classes = 0;
    for (const { reports } of solved) {
      for (const r of reports) {
        expect(r.floor).toBeGreaterThan(0); // 8 paid of 8 left: 8th place banked
        expect(ownAvg(r)).toBeNull();
        const marginal = { ...r, stacks: undefined, node: undefined };
        for (let h = 0; h < N; h++) {
          if (!Number.isFinite(r.evAction[h])) continue;
          const wrong = r.evAction[h] >= r.evFold[h] ? 'fold' : 'play';
          const a = scoreDecision(r, h, wrong), b = scoreDecision(marginal, h, wrong);
          expect(a.grade).toBe(b.grade);
          expect(a.lossBb).toBeCloseTo(b.lossBb, 9);
          classes++;
        }
      }
    }
    expect(classes).toBeGreaterThan(3000);
  }, 60_000);
  it('AKs UTG 8bb open, fold: 1.71bb Blunder', () => {
    const { p, reports } = solved.find(({ p }) => p.hero === 0)!;
    expect(labels[p.hero]).toBe('UTG');
    const r = reports.find((x) => x.node.action === 'open')!;
    const s = scoreDecision(r, idx('AKs'), 'fold');
    expect(s.lossBb).toBeCloseTo(1.71, 2);
    expect(s.grade).toBe('blunder');
  });
  it('the old floor-free ratio sat at the 0.3 threshold here (why it flipped); the at-risk ratio is far above it', () => {
    for (const { reports } of solved) {
      for (const r of reports) {
        const mean = r.evFold.reduce((a, b) => a + b, 0) / N;
        const stack = r.stacks[r.node.hero];
        expect(r.heroChipValue / (mean / stack)).toBeLessThan(0.35);
        expect(r.heroChipValue / ((mean - r.floor) / stack)).toBeGreaterThan(0.7);
      }
    }
  });
  it('one unit per node: heroDiffBb / diffBb is the same for every class', () => {
    const evFold = Array.from({ length: N }, (_, h) => 0.05 + h * 1e-4); // EV(fold) varying by class (card removal)
    const r = {
      mode: 'icm' as const, evFold, diffBb: new Array<number>(N).fill(1), chipValue: 0.01, heroChipValue: 1e-5, stacks: [10, 20, 30], node: { action: 'call' as const, hero: 2, opener: 0 },
    };
    const k = heroDiffBb(r, 0);
    for (let h = 1; h < N; h++) expect(heroDiffBb(r, h)).toBeCloseTo(k, 12);
  });
  it('icmFloor: the last paid place among the players left; 0 before the money and in chipEV', () => {
    const g = solved[0].p.game!;
    expect(icmFloor(g)).toBe(g.payouts![7]);
    expect(icmFloor({ ...g, mode: 'chipEV' })).toBe(0);
    const bubble = { ...g, payouts: g.payouts!.slice(0, 5) };
    expect(icmFloor(bubble)).toBe(0);
    // 8 seated + 3 off the table = 11 left, 11 paid: the 11th prize.
    expect(icmFloor({ ...g, payouts: [...g.payouts!, 0.02, 0.015, 0.01], field: [{ count: 3, stack: 10 }] })).toBe(0.01);
  });
  it('PC satellite example (floor 0 on the bubble) still gives 11.7% of a seat, 2.06bb, Blunder', () => {
    const evFold = new Array<number>(N).fill(0.0966), evAction = new Array<number>(N).fill(0.0849);
    const r = {
      mode: 'icm' as const, evFold, evAction, freq: new Array<number>(N).fill(0), chipValue: 0.01, heroChipValue: 0.0003,
      stacks: [10, 20, 17, 30, 8, 25], node: { action: 'call' as const, hero: 2, opener: 0 }, sat: 10, floor: 0,
    };
    const s = scoreDecision(r, 0, 'play');
    expect(s.lossShare! * 10 * 100).toBeCloseTo(11.7, 6);
    expect(s.lossBb).toBeCloseTo(2.06, 2);
    expect(s.grade).toBe('blunder');
  });
  it('a satellite bubble spot gets floor 0 and its sat from withSpotUnits', () => {
    const sat = withFieldSize(withEventType(sitePreset('gg'), 'satellite'), 100);
    const sp = generateDrillSpot(sat, { ...defaultDrillConfig(sat), stage: 'bubble', model: 'icm' }, rng(4));
    const r = withSpotUnits({ x: 1 }, sp);
    expect(r).toEqual({ x: 1, floor: 0, sat: 10 });
  });
});

describe('P-1: satellite "safe vs medium shover" draws', () => {
  const A = 28;
  it('hero 1.0–1.3·A and the deepest seat, shover 0.55–0.75 × hero (≤ 20bb), ≥ 2 short stacks, node passes the rule', () => {
    const rand = rng(31);
    let medium = 0, tiny = 0;
    for (let i = 0; i < 3000; i++) {
      const d = satelliteDraw([6, 8, 9][i % 3], A, ['call'], rand);
      if (d.bucket !== 'safe') continue;
      const hs = d.stacks[d.node.hero], sh = d.stacks[d.node.opener];
      expect(pushFoldNodeOk(d.stacks, d.node)).toBe(true);
      if (d.medium) {
        medium++;
        expect(hs).toBeGreaterThanOrEqual(A - 0.25);
        expect(hs).toBeLessThanOrEqual(1.3 * A + 0.25);
        expect(Math.max(...d.stacks)).toBe(hs);
        expect(sh).toBeGreaterThanOrEqual(Math.min(20, SAT_MEDIUM.shoverLo * hs) - 0.25);
        expect(sh).toBeLessThanOrEqual(Math.min(20, SAT_MEDIUM.shoverHi * hs) + 0.25);
        expect(d.stacks.filter((x, k) => k !== d.node.hero && x <= 0.35 * A).length).toBeGreaterThanOrEqual(2);
      } else {
        tiny++;
        expect(sh).toBeLessThanOrEqual(0.3 * A + 0.25);
      }
    }
    // Half of the safe calls each (the safe bucket is 35%).
    expect(medium).toBeGreaterThan(400);
    expect(tiny).toBeGreaterThan(400);
  });
  const sat = withFieldSize(withEventType(sitePreset('gg'), 'satellite'), 100);
  const c = { ...defaultDrillConfig(sat), stage: 'bubble' as const, model: 'icm' as const, nodes: ['call' as const] };
  const stage = drillStageSettings(sat, c);
  /** The shipped satelliteSpot of the next safe-vs-medium table drawn from `rand` (its PRNG draws recorded and replayed). */
  function mediumSpot(rand: () => number): DrillSpot {
    for (;;) {
      const seq: number[] = [];
      const { draw } = satelliteTable(stage, c, () => { const x = rand(); seq.push(x); return x; });
      if (!draw.medium) continue;
      let i = 0;
      return satelliteSpot(sat, c, stage, () => (i < seq.length ? seq[i++] : rand()));
    }
  }
  it('safe-vs-medium tables are dealt on the stone bubble (S + 1 left); other tables keep the drawn players left', () => {
    const rand = rng(8);
    const left = new Set<number>();
    for (let i = 0; i < 600; i++) {
      const t = satelliteTable(stage, c, rand);
      if (t.draw.medium) expect(t.left).toBe(11);
      else left.add(t.left);
    }
    expect(left).toEqual(new Set([11, 12, 13]));
    const sp = mediumSpot(rng(3));
    expect(sp.settings.playersLeft).toBe(11);
    expect(sp.sat).toBe(10);
  });
  it('over 10 solved safe-vs-medium spots (fixture seed), AA calls at most 30% of the time', () => {
    const m = shippedMatrix();
    const rand = rng(99);
    let calls = 0;
    for (let i = 0; i < 10; i++) {
      const sp = mediumSpot(rand);
      const node = sp.candidates[0];
      const r = studyReport(m, sp.game, solveMultiPushFold(m, sp.game, STUDY_SOLVE), node);
      if (r.freq[idx('AA')] >= 0.5) calls++;
    }
    expect(calls).toBeLessThanOrEqual(3);
  }, 120_000);
});

describe('R-7: satellite ranges never invert, any stage average A = 2..100', () => {
  it('satRange lo ≤ hi inside [MIN_BB, SAT_MAX_BB]; every draw in range and passing the node rule', () => {
    const rand = rng(17);
    for (let A = 2; A <= 100; A++) {
      for (const b of ['safe', 'avg', 'short'] as SatBucket[]) {
        for (const medium of [false, true]) {
          const [lo, hi] = satRange(b, A, medium);
          expect(lo).toBeLessThanOrEqual(hi);
          expect(lo).toBeGreaterThanOrEqual(MIN_BB);
          expect(hi).toBeLessThanOrEqual(SAT_MAX_BB);
        }
      }
      for (const n of [2, 6, 9]) {
        for (const types of [['open'], ['call'], ['open', 'call']] as const) {
          for (let i = 0; i < 8; i++) {
            const d = satelliteDraw(n, A, types, rand);
            expect(d.stacks.every((v) => v >= MIN_BB && v <= SAT_MAX_BB), `A=${A} ${d.stacks}`).toBe(true);
            expect(pushFoldNodeOk(d.stacks, d.node)).toBe(true);
            if (d.bucket !== 'short') {
              const [lo, hi] = satRange(d.bucket, A, !!d.medium);
              const h = d.stacks[d.node.hero];
              expect(h).toBeGreaterThanOrEqual(lo - 0.25);
              expect(h).toBeLessThanOrEqual(hi + 0.25);
            }
          }
        }
      }
    }
  });
});

describe('P-3: premium dealing only where a premium is folded; hard from hardClasses', () => {
  const freq = (f: number) => new Array<number>(N).fill(f);
  it('a tight node that calls every premium deals no premium (no PRNG draw)', () => {
    const f = freq(0);
    for (const h of PREMIUM) f[h] = 1;
    expect(premiumNode({ mode: 'icm', freq: f })).toBe(false);
    let calls = 0;
    const hand = { cards: [0, 1] as [number, number], cls: 3, hard: false };
    expect(dealPremium({ mode: 'icm', freq: f, diffBb: freq(-3), shown: f, chipValue: 1 }, () => hand, () => { calls++; return 0; })).toBe(hand);
    expect(calls).toBe(0);
  });
  it('a node folding a premium (AA called, KK folded) deals premiums; hard only for hardClasses members', () => {
    const f = freq(0);
    f[idx('AA')] = 1;
    expect(premiumNode({ mode: 'icm', freq: f })).toBe(true);
    const diffBb = freq(-3);
    diffBb[idx('KK')] = -0.1; // KK: a near-indifferent fold, hard
    diffBb[idx('AA')] = 2;
    const r = { mode: 'icm' as const, freq: f, diffBb, shown: f, chipValue: 1 };
    const rand = rng(6);
    const deals = Array.from({ length: 2000 }, () => dealPremium(r, () => ({ cards: [0, 1] as [number, number], cls: 3, hard: false }), rand)).filter((d) => d.prem);
    expect(deals.length).toBeGreaterThan(800);
    for (const d of deals) expect(d.hard).toBe(d.cls === idx('KK'));
    expect(deals.some((d) => d.cls === idx('AA'))).toBe(true);
  });
});

describe('R-1 / R-2 / T-1 / T-2 / T-3: rotation skips turns without a node', () => {
  // Reviewer fixture: 6-max, every stack 15bb, hero seat 1, button seat 1.
  const flat: TournamentSettings = { ...withTableSize(sitePreset('gg'), 6), stacks: [15, 15, 15, 15, 15, 15], heroSeat: 1, buttonSeat: 1 };
  const cfg = (patch: Partial<DrillConfig> = {}): DrillConfig => ({ ...defaultDrillConfig(flat), rotate: true, ...patch });
  it('the fixture has an empty turn (hero UTG at 15bb: no open, nothing to call)', () => {
    const counts = Array.from({ length: 6 }, (_, t) => tablePlan(flat, cfg(), t).nodes.length);
    expect(counts).toContain(0);
    expect(() => generateTableSpot(flat, cfg(), counts.indexOf(0))).toThrow(NO_NODE);
  });
  it('12 consecutive turns all yield a spot; the empty turn is skipped', () => {
    const empty = Array.from({ length: 6 }, (_, t) => tablePlan(flat, cfg(), t).nodes.length).indexOf(0);
    let turn = 0;
    const dealt: number[] = [];
    for (let i = 0; i < 12; i++) {
      const { spot, turn: t } = nextTableSpot(flat, cfg(), turn, rng(i));
      expect(spot.candidates.length).toBeGreaterThan(0);
      expect(t % 6).not.toBe(empty);
      dealt.push(t);
      turn = t + 1;
    }
    expect(dealt.slice(0, 6)).toEqual([0, 1, 2, 3, 4, 5, 6].filter((t) => t !== empty).slice(0, 6));
  });
  it('a starting button with no node starts at the next turn with one', () => {
    const empty = Array.from({ length: 6 }, (_, t) => tablePlan(flat, cfg(), t).nodes.length).indexOf(0);
    const s = { ...flat, buttonSeat: ((flat.buttonSeat - 1 + empty) % 6) + 1 }; // turn 0 = the empty turn
    expect(tablePlan(s, cfg()).nodes).toEqual([]);
    expect(nextTableSpot(s, cfg(), 0).turn).toBe(1);
    // R-2 / T-2: planInfo does not block the start with rotation on; it does without rotation (the hint helps there).
    const info = planInfo(s, cfg());
    expect(info.errors).toEqual([]);
    expect(info.summary).toContain(`${rotationNodeCount(s, cfg())} tình huống`);
    expect(planInfo(s, cfg({ rotate: false })).errors[0]).toBe(`${NO_NODE} — thử bật Xoay button`);
  });
  it('every turn empty: nextTableSpot throws NO_NODE, planInfo keeps the error, and no rotate hint (T-3)', () => {
    const deep = { ...flat, stacks: [45, 22, 28, 30, 60, 21] };
    expect(rotationNodeCount(deep, cfg())).toBe(0);
    expect(() => nextTableSpot(deep, cfg(), 3)).toThrow(NO_NODE);
    expect(planInfo(deep, cfg()).errors).toEqual([NO_NODE]);
    expect(tablePlan(deep, cfg({ rotate: false })).errors).toEqual([NO_NODE]);
    expect(planInfo(deep, cfg({ rotate: false })).errors).toEqual([NO_NODE]);
  });
  it('without rotation nextTableSpot is generateTableSpot of the same turn', () => {
    const c = cfg({ rotate: false });
    expect(nextTableSpot(flat, c, 4, rng(2))).toEqual({ spot: generateTableSpot(flat, c, 4, rng(2)), turn: 4 });
  });
});

describe('R-6: record sat is range-checked (1 ≤ sat < players left)', () => {
  const sat = withFieldSize(withEventType(sitePreset('gg'), 'satellite'), 100);
  const sp = generateDrillSpot(sat, { ...defaultDrillConfig(sat), stage: 'bubble', model: 'icm' }, rng(12));
  const s = { action: 'fold' as const, best: 'fold' as const, evPlay: 0, evFold: 0.1, freqChosen: 1, lossBb: 0, stakeBb: 0.1, lossShare: 0, grade: 'best' as const };
  const rec = drillRecord(sp, sp.candidates[0], 0, s, 'sess');
  const withSat = (v: unknown) => readRecord(JSON.parse(JSON.stringify({ ...rec, spot: { ...rec.spot, sat: v } })))!;
  it('a valid sat is read and replayed', () => {
    expect(satOf(rec)).toBe(10);
    expect(replaySpot(sat, rec)!.spot.sat).toBe(10);
  });
  it.each([0, -3, 1e9, 2.5, rec.spot.playersLeft, '10'])('sat %s is ignored (no bounded unit, no "% ghế")', (v) => {
    const r = withSat(v);
    expect(r).not.toBeNull();
    expect(satOf(r)).toBeUndefined();
    expect(replaySpot(sat, r)!.spot.sat).toBeUndefined();
  });
});

// Keep heroUnit in the import list used (marginal unit when ownAvg is null).
it('heroUnit is the marginal unit when ownAvg does not apply', () => {
  expect(heroUnit({ mode: 'icm', chipValue: 0.01, heroChipValue: 0.002 })).toBe(0.002);
});
