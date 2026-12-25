// B-60: satellite scenarios — players-left gradient, hero buckets, spot shape, premium dealing, bounded unit, "% ghế".
import { describe, expect, it } from 'vitest';
import { rng } from '../src/lib/cards';
import {
  dealHand, defaultDrillConfig, DrillConfig, drillRecord, drillStageSettings, generateSpot as plainSpot, heroUnit, MIN_BB, pushFoldNodeOk, scoreDecision,
} from '../src/lib/drill';
import {
  generateDrillSpot as generateSpot, satelliteDraw, satPlayersLeft, satRange, SatBucket, SAT_BUCKETS,
} from '../src/lib/drillSatellite';
import { dealAt as dealForLevel, PREMIUM } from '../src/lib/drillPremium';
import { solveMultiPushFold } from '../src/lib/pushfoldMulti';
import { pickDrillNodes, STUDY_SOLVE, studyReport } from '../src/lib/study';
import { sitePreset, withEventType, withFieldSize } from '../src/lib/tournament';
import { m } from './helpers';

const N = 169;
const sat = withFieldSize(withEventType(sitePreset('gg'), 'satellite'), 100); // 10 seats
const cfg = (patch: Partial<DrillConfig> = {}): DrillConfig => ({ ...defaultDrillConfig(sat), stage: 'bubble', model: 'icm', ...patch });
const A = 28;

describe('AC 1: players left', () => {
  it('S = 10: 2,000 draws in 11..13, share of 11 in [0.45, 0.55]', () => {
    expect(sat.seats).toBe(10);
    const st = drillStageSettings(sat, cfg());
    const rand = rng(11);
    const xs = Array.from({ length: 2000 }, () => satPlayersLeft(st, rand));
    expect(xs.every((x) => x >= 11 && x <= 13)).toBe(true);
    const share = xs.filter((x) => x === 11).length / xs.length;
    expect(share).toBeGreaterThanOrEqual(0.45);
    expect(share).toBeLessThanOrEqual(0.55);
    expect(new Set(xs)).toEqual(new Set([11, 12, 13]));
  });
});

describe('AC 2–3: buckets and spot shape', () => {
  const rand = rng(21);
  const draws = Array.from({ length: 3000 }, (_, i) => ({ n: [6, 8, 9][i % 3], d: satelliteDraw([6, 8, 9][i % 3], A, ['open', 'call'], rand) }));
  it('bucket shares within ±0.04 of the weights; each hero stack inside its bucket range', () => {
    for (const b of Object.keys(SAT_BUCKETS) as SatBucket[]) {
      const share = draws.filter((x) => x.d.bucket === b).length / draws.length;
      expect(Math.abs(share - SAT_BUCKETS[b].w), b).toBeLessThanOrEqual(0.04);
    }
    for (const { d } of draws) {
      // QA B-58 P-1: a safe hero facing a medium shover is 1.0–1.3·A (SAT_MEDIUM), the others in their bucket range.
      const [lo, hi] = satRange(d.bucket, A, !!d.medium);
      const h = d.stacks[d.node.hero];
      expect(h).toBeGreaterThanOrEqual(lo - 0.25);
      expect(h).toBeLessThanOrEqual(hi + 0.25);
    }
    expect(draws.some((x) => x.d.stacks[x.d.node.hero] > A)).toBe(true);
  });
  it('shape rules: positions, shovers, short stacks at a safe table, open > 20bb only into ≤ 20bb, pushFoldNodeOk', () => {
    let tinyAA = 0, medium = 0;
    for (const { n, d } of draws) {
      const { node, stacks, bucket } = d;
      expect(stacks).toHaveLength(n);
      expect(stacks.every((x) => x >= MIN_BB && x <= 80)).toBe(true);
      expect(pushFoldNodeOk(stacks, node)).toBe(true);
      if (node.action === 'open') {
        expect(node.hero).toBeLessThanOrEqual(n - 2);
        if (bucket === 'safe') expect([n - 3, n - 2]).toContain(node.hero);
        if (stacks[node.hero] > 20) expect(stacks.slice(node.hero + 1).every((x) => x <= 20)).toBe(true);
      } else {
        expect(node.hero).toBeGreaterThanOrEqual(1);
        expect(node.opener).toBeLessThan(node.hero);
        expect(stacks[node.opener]).toBeLessThanOrEqual(20);
        if (bucket === 'safe') {
          const sh = stacks[node.opener];
          if (sh <= 0.3 * A + 0.25) { expect(d.medium).toBeUndefined(); tinyAA++; } else {
            // QA B-58 P-1: the medium shover is 0.55–0.75 × the hero (≤ 20bb).
            expect(d.medium).toBe(true);
            const hs = stacks[node.hero];
            expect(sh).toBeGreaterThanOrEqual(Math.min(20, 0.55 * hs) - 0.25);
            expect(sh).toBeLessThanOrEqual(Math.min(20, 0.75 * hs) + 0.25);
            medium++;
          }
        }
      }
      if (bucket === 'safe') expect(stacks.filter((x, i) => i !== node.hero && x <= 0.35 * A).length).toBeGreaterThanOrEqual(2);
    }
    expect(tinyAA).toBeGreaterThan(100);
    expect(medium).toBeGreaterThan(100);
  });
  it('generateSpot: designated node first, same-hero candidates passing the rule, sat = 10, players left 11..13', () => {
    const r = rng(5);
    for (let i = 0; i < 300; i++) {
      const sp = generateSpot(sat, cfg({ tableSize: [6, 8, 9][i % 3] as DrillConfig['tableSize'] }), r);
      expect(sp.sat).toBe(10);
      expect(sp.settings.playersLeft).toBeGreaterThanOrEqual(11);
      expect(sp.settings.playersLeft).toBeLessThanOrEqual(13);
      const hero = sp.candidates[0].hero;
      for (const x of sp.candidates) {
        expect(x.hero).toBe(hero);
        expect(pushFoldNodeOk(sp.game.stacks, x)).toBe(true);
      }
    }
  });
  it('drill.ts generateSpot itself is unchanged (no scenario); equal stacks and other stages: no sat', () => {
    expect(plainSpot(sat, cfg(), rng(1)).sat).toBeUndefined();
    expect(generateSpot(sat, cfg({ stacks: 'equal' }), rng(1)).sat).toBeUndefined();
    expect(generateSpot(sat, cfg({ stage: 'itm' }), rng(1)).sat).toBeUndefined();
  });
});

describe('AC 5: premium dealing', () => {
  const fold = { freq: new Array<number>(N).fill(0), diffBb: new Array<number>(N).fill(-5), shown: new Array<number>(N).fill(0), chipValue: 1 };
  const prem = new Set(PREMIUM);
  it('ICM node that plays ≤ 5%, Tự chọn, hardShare 0.6: premium share in [0.47, 0.60] over 4,000 deals', () => {
    const rand = rng(3);
    const deals = Array.from({ length: 4000 }, () => dealForLevel({ ...fold, mode: 'icm' }, null, 0.6, rand));
    const share = deals.filter((d) => prem.has(d.cls)).length / deals.length;
    expect(share).toBeGreaterThanOrEqual(0.47);
    expect(share).toBeLessThanOrEqual(0.6);
    // QA B-58 P-3: a premium deal is hard only when hardClasses has it (here every |diff| = 5bb: none is).
    expect(deals.filter((d) => d.prem).every((d) => !d.hard && prem.has(d.cls))).toBe(true);
  });
  it('chipEV or Cấp 1: the old dealing (same PRNG sequence)', () => {
    const a = rng(9), b = rng(9);
    for (let i = 0; i < 500; i++) expect(dealForLevel({ ...fold, mode: 'chipEV' }, null, 0.6, a)).toEqual(dealHand({ ...fold, mode: 'chipEV' }, 0.6, b));
    const c = rng(4), d = rng(4);
    for (let i = 0; i < 500; i++) expect(dealForLevel({ ...fold, mode: 'icm' }, 1, 0.6, c)).toEqual(dealForLevel({ ...fold, mode: 'chipEV' }, 1, 0.6, d));
  });
});

describe('AC 6–7: bounded unit, % ghế, the sat key', () => {
  const rep = (patch: object = {}) => {
    const evFold = new Array<number>(N).fill(0.0966), evAction = new Array<number>(N).fill(0.0849);
    return {
      mode: 'icm' as const, evFold, evAction, freq: new Array<number>(N).fill(0), chipValue: 0.01, heroChipValue: 0.0003,
      stacks: [10, 20, 17, 30, 8, 25], node: { action: 'call' as const, hero: 2, opener: 0 }, ...patch,
    };
  };
  it('PC example: S = 10, hero 17bb, EV fold 0.0966 / call 0.0849 → 11.7% ghế, ≈ 2.06bb, Blunder', () => {
    const s = scoreDecision({ ...rep(), sat: 10 }, 0, 'play');
    expect(s.lossShare! * 10 * 100).toBeCloseTo(11.7, 6);
    expect(s.lossBb).toBeCloseTo(2.06, 2);
    expect(s.grade).toBe('blunder');
    expect(0.0117 / heroUnit(rep())).toBeGreaterThan(20); // the marginal unit: tens of bb
  });
  it('non-satellite ICM: own-average unit only below the 0.3 ratio', () => {
    const own = 0.0966 / 17;
    expect(scoreDecision(rep({ heroChipValue: 0.2 * own }), 0, 'play').lossBb).toBeCloseTo(0.0117 / own, 6);
    expect(scoreDecision(rep({ heroChipValue: 0.5 * own }), 0, 'play').lossBb).toBeCloseTo(0.0117 / (0.5 * own), 6);
  });
  it('property: solved satellite spots never lose more bb than the hero stack; records keep sat', () => {
    const rand = rng(77);
    for (let i = 0; i < 4; i++) {
      const sp = generateSpot(sat, cfg({ tableSize: 6 }), rand);
      const res = solveMultiPushFold(m, sp.game, STUDY_SOLVE);
      const rs = pickDrillNodes(sp.candidates, (nd) => studyReport(m, sp.game, res, nd), 3).map((r) => ({ ...r, sat: sp.sat }));
      for (const r of rs) {
        for (let h = 0; h < N; h++) {
          for (const a of ['play', 'fold'] as const) {
            const s = scoreDecision(r, h, a);
            expect(s.lossBb).toBeLessThanOrEqual(r.stacks[r.node.hero] + 1e-9);
          }
        }
        const rec = drillRecord(sp, r.node, 0, scoreDecision(r, 0, 'fold'), 's');
        expect(rec.spot.sat).toBe(10);
      }
    }
  }, 30_000); // four full solves: 4-6 s, around the default limit of 5 s
});
