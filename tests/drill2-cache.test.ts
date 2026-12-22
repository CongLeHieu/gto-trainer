// DRILL-2 Part B (B-25, R-6): the worker's solve cache admits by request kind (main / probation tiers), known games are
// solved in full, the study / drill branches share one path (reportsFor), and sub-game reports have reach NaN.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { rng } from '../src/lib/cards';
import { defaultDrillConfig, DrillConfig, drillStageSettings } from '../src/lib/drill';
import { fieldSpot } from '../src/lib/drillField';
import { drillSolvePlan, solveMultiPushFold } from '../src/lib/pushfoldMulti';
import { cachedSolve, solveCache, Tier } from '../src/lib/solveCache';
import { pickDrillNodes, reportsFor, STUDY_SOLVE, studyReport, StudyNode } from '../src/lib/study';
import { sitePreset, withFieldSize } from '../src/lib/tournament';
import { m } from './helpers';

type Res = { evs: boolean; fromSeat: number; target: number; exploitabilityBySeat: number[] };
type Entry = { res: Res; ms: number };
const newCache = () => solveCache<Entry>({ main: 24, probation: 16 });
/** A stub solver counting its calls. */
const stub = () => {
  const calls: { key: string; fromSeat: number | undefined }[] = [];
  const run = (c: ReturnType<typeof newCache>, key: string, fromSeat: number, tier: Tier) =>
    cachedSolve(c, key, { evs: true, target: 1, fromSeat, tier }, async (f) => {
      calls.push({ key, fromSeat: f });
      return { evs: true, fromSeat: f ?? 0, target: 1, exploitabilityBySeat: [0] };
    });
  return { calls, run };
};

describe('solveCache tiers', () => {
  it('probation evicts its oldest beyond 16; main keeps its own', () => {
    const c = solveCache<number>({ main: 2, probation: 16 });
    c.set('s1', 1, 'main');
    c.set('s2', 2, 'main');
    for (let i = 0; i < 17; i++) c.set(`d${i}`, i, 'probation');
    expect(c.has('d0')).toBe(false);
    expect(c.has('d1')).toBe(true);
    expect(c.has('s1') && c.has('s2')).toBe(true);
  });
  it('a get hit in probation promotes to main (then main\'s LRU applies); set keeps a main key in main', () => {
    const c = solveCache<number>({ main: 2, probation: 2 });
    c.set('a', 1, 'probation');
    expect(c.get('a')).toBe(1); // promoted
    c.set('x', 0, 'probation');
    c.set('y', 0, 'probation');
    c.set('z', 0, 'probation'); // probation evicts x, not a
    expect(c.has('a') && !c.has('x')).toBe(true);
    c.set('a', 2, 'probation'); // stays in main
    c.set('p', 0, 'probation');
    c.set('q', 0, 'probation');
    expect(c.get('a')).toBe(2);
    c.set('m1', 0, 'main');
    c.set('m2', 0, 'main'); // main holds 2: a evicted (oldest)
    expect(c.has('a')).toBe(false);
  });
  it('a miss returns undefined', () => {
    expect(solveCache<number>({ main: 1, probation: 1 }).get('none')).toBeUndefined();
  });
});

describe('Part B AC 2: a rotation is served from the cache', () => {
  it('8 games × 3 rotations with shuffled candidates: ≤ 16 solves, 0 in rotation 3', async () => {
    const c = newCache();
    const { calls, run } = stub();
    const r = rng(5);
    const perRotation: number[] = [];
    for (let rot = 0; rot < 3; rot++) {
      const before = calls.length;
      for (let g = 0; g < 8; g++) await run(c, `game${g}`, Math.floor(r() * 7), 'probation');
      perRotation.push(calls.length - before);
    }
    expect(calls.length).toBeLessThanOrEqual(16);
    expect(perRotation[2]).toBe(0);
    // A 9-max rotation fits in probation too (16 ≥ 9 + pre-solves).
    const c9 = newCache();
    const s9 = stub();
    for (let rot = 0; rot < 3; rot++) for (let g = 0; g < 9; g++) await s9.run(c9, `g${g}`, 1 + (rot + g) % 7, 'probation');
    expect(s9.calls.length).toBe(18);
  });
});

describe('Part B AC 3: Study keeps its solves', () => {
  it('24 study entries, then 200 distinct drill solves: all 24 still hit', async () => {
    const c = newCache();
    const { calls, run } = stub();
    for (let i = 0; i < 24; i++) await run(c, `study${i}`, 0, 'main');
    for (let i = 0; i < 200; i++) await run(c, `drill${i}`, 3, 'probation');
    const n = calls.length;
    for (let i = 0; i < 24; i++) expect((await run(c, `study${i}`, 0, 'main')).cached).toBe(true);
    expect(calls.length).toBe(n);
  });
});

describe('Part B AC 4: no caller cache flag', () => {
  it('WorkerRequest, ReplayItem and DrillRun have no `cache` field', () => {
    const src = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
    expect(src('lib/worker.ts')).not.toMatch(/\bcache\??:/);
    expect(src('components/DrillRun.tsx')).not.toMatch(/\bcache\??:/);
    const replayItem = src('lib/drillReport.ts').match(/export interface ReplayItem \{[^}]*\}/)![0];
    expect(replayItem).not.toMatch(/\bcache\b/);
  });
});

describe('Part B AC 5 / R-6: one solve path, same reports', () => {
  const pko = withFieldSize(sitePreset('gg'), 200);
  const c: DrillConfig = { ...defaultDrillConfig(pko), stage: 'bubble', model: 'icm', pko: true, minBb: 5, maxBb: 20 };
  const g = fieldSpot(pko, c, drillStageSettings(pko, c), rng(1)).game;
  const n = g.stacks.length;
  const open = (k: number): StudyNode => ({ action: 'open', hero: k, opener: k });
  const call = (k: number, hero: number): StudyNode => ({ action: 'call', hero, opener: k });
  const solve = (fromSeat: number) => Promise.resolve({ res: solveMultiPushFold(m, g, { ...STUDY_SOLVE, fromSeat }), ms: 1, cached: false });
  /** The DRILL-1 `drillReports` body (before the merge). */
  const before = (nodes: StudyNode[], count: number, urgent: boolean) => {
    const plan = drillSolvePlan(nodes, urgent ? 1 : count);
    const res = solveMultiPushFold(m, g, { ...STUDY_SOLVE, fromSeat: plan.fromSeat });
    return { plan, reports: pickDrillNodes(plan.nodes, (node) => studyReport(m, g, res, node), count).map((r) => ({ ...r, ms: 1, cached: false })) };
  };

  it('ICM PKO bubble 8-max: fromSeat 0 deep-equal; fromSeat > 0 deep-equal except reach = NaN', async () => {
    expect(g.mode).toBe('icm');
    expect(g.bounty).toBeDefined();
    const full = [open(0), open(3), call(3, n - 1), open(n - 3)];
    const old0 = before(full, 3, false);
    expect(old0.plan.fromSeat).toBe(0);
    expect(await reportsFor(m, g, full, { count: 3 }, solve)).toEqual(old0.reports);
    const sub = [open(n - 3), call(n - 3, n - 1), open(n - 2)];
    const old1 = before(sub, 2, true);
    expect(old1.plan.fromSeat).toBe(n - 3);
    const now = await reportsFor(m, g, sub, { count: 2, urgent: true }, solve);
    expect(now.length).toBeGreaterThan(0);
    for (const r of now) expect(r.reach).toBeNaN();
    expect(now.map(({ reach: _r, ...x }) => x)).toEqual(old1.reports.map(({ reach: _r, ...x }) => x));
  }, 120000);
  it('Study (pick null): the node\'s report of a full solve, finite reach', async () => {
    const node = call(3, n - 1);
    const [r] = await reportsFor(m, g, [node], null, solve);
    expect(r).toEqual({ ...studyReport(m, g, solveMultiPushFold(m, g, STUDY_SOLVE), node), ms: 1, cached: false });
    expect(Number.isFinite(r.reach)).toBe(true);
  }, 120000);
});
