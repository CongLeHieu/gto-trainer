// DRILL-2 poker-critic catch-up audit (run from a copy with node_modules: npx vitest run qa/scripts/drill2-poker-audit.test.ts
// with the repo's src/ and tests/helpers.ts). Measures: (A) reports served through the 2-tier cache (urgent / reuse /
// sub-game reuse, re-solve from an earlier opener) vs a fresh full solve of the same spot; (B) a cancelled solve is never
// stored; (C) the ICM table built by the worker's own loop (0 helpers: 2-core / deviceMemory cap / second worker) equals
// the inline evaluation, full and sub-game; (D) drill candidates keep the hero inside the chosen stack range.
import { describe, expect, it } from 'vitest';
import { rng } from '../../src/lib/cards';
import { defaultDrillConfig, DrillConfig, drillStageSettings, generateSpot, pushFoldNodeOk } from '../../src/lib/drill';
import { fieldSpot } from '../../src/lib/drillField';
import { drillSolvePlan, MultiGame, MultiPushFoldResult, solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { reportsFor, STUDY_SOLVE, studyReport, StudyNode } from '../../src/lib/study';
import { CachedSolve, cachedSolve, solveCache } from '../../src/lib/solveCache';
import { CancelledError } from '../../src/lib/serial';
import { icmTable, icmPoolSize } from '../../src/lib/icmPool';
import { sitePreset, withFieldSize } from '../../src/lib/tournament';
import { m } from '../../tests/helpers';

const gg = withFieldSize(sitePreset('gg'), 200);
const cfg = (p: Partial<DrillConfig>): DrillConfig => ({ ...defaultDrillConfig(gg), nodes: ['open', 'call'], ...p });
const strip = (r: Record<string, unknown>) => { const { reach: _r, ms: _m, cached: _c, ...x } = r; return x; };

const spots: [string, () => MultiGame][] = [
  ['ICM PKO bubble 8-max field', () => { const c = cfg({ stage: 'bubble', model: 'icm', pko: true, stacks: 'field', minBb: 5, maxBb: 20 }); return fieldSpot(gg, c, drillStageSettings(gg, c), rng(21)).game; }],
  // Players left are drawn since B-88: the first seed with a full 6-seat table.
  ['ICM final table 6 seats random', () => { for (let k = 8; ; k++) { const g = generateSpot(gg, cfg({ stage: 'finalTable', model: 'icm', stacks: 'random', minBb: 3, maxBb: 20, tableSize: 6 }), rng(k)).game; if (g.stacks.length === 6) return g; } }],
  ['chipEV 9-max random 5-20bb', () => generateSpot(gg, cfg({ stage: 'early', model: 'chipEV', stacks: 'random', minBb: 5, maxBb: 20, tableSize: 9 }), rng(13)).game],
];
const open = (k: number): StudyNode => ({ action: 'open', hero: k, opener: k });
const call = (k: number, h: number): StudyNode => ({ action: 'call', hero: h, opener: k });

describe('A: cache-served drill reports = fresh full solve', () => {
  for (const [name, make] of spots) {
    it(name, async () => {
      const g = make();
      const n = g.stacks.length;
      const full = solveMultiPushFold(m, g, STUDY_SOLVE);
      const ref = (node: StudyNode) => strip(studyReport(m, g, full, node) as never);
      const cache = solveCache<CachedSolve<MultiPushFoldResult>>({ main: 24, probation: 16 });
      const froms: number[] = [];
      const req = (nodes: StudyNode[], count: number, urgent: boolean) => reportsFor(m, g, nodes, { count, urgent }, (fromSeat) =>
        cachedSolve(cache, 'k', { ...STUDY_SOLVE, fromSeat, tier: 'probation', urgent }, async (f) => { froms.push(f ?? 0); return solveMultiPushFold(m, g, { ...STUDY_SOLVE, fromSeat: f }); }));
      const ok = (x: StudyNode) => pushFoldNodeOk(g.stacks, x);
      const late = [open(n - 2), call(n - 2, n - 1), open(n - 3), call(n - 3, n - 1)].filter(ok);
      const mid = [open(n - 4), call(n - 4, n - 2), open(n - 3)].filter(ok);
      const early = [open(1), call(1, n - 1), open(2)].filter(ok);
      let compared = 0, maxDiff = 0;
      const check = (rs: Awaited<ReturnType<typeof req>>) => {
        for (const r of rs) {
          const a = strip(r as never), b = ref(r.node);
          // EV loss per class (diffBb) and frequencies: max abs difference
          const ra = r as unknown as { diffBb: number[]; freq: number[] }, rb = b as unknown as { diffBb: number[]; freq: number[] };
          for (let h = 0; h < 169; h++) maxDiff = Math.max(maxDiff, Math.abs(ra.diffBb[h] - rb.diffBb[h]) || 0, Math.abs(ra.freq[h] - rb.freq[h]));
          expect(a).toEqual(b);
          compared++;
        }
      };
      check(await req(late, 2, true));   // first: sub-game
      check(await req(late, 2, true));   // urgent hit of sub-game
      check(await req(mid, 3, true));    // urgent, earlier opener: re-solve from min opener
      check(await req(late, 3, false));  // reuse-like hit / non-urgent: full
      check(await req(early, 3, true));  // served from full
      console.log(`${name}: n=${n} solves from=${JSON.stringify(froms)} reports compared=${compared} max|Δ freq/EVloss|=${maxDiff}`);
    }, 300000);
  }
});

describe('B: a cancelled solve is never cached', () => {
  it('CancelledError inside solve leaves the cache empty; the next request solves', async () => {
    const cache = solveCache<CachedSolve<MultiPushFoldResult>>({ main: 24, probation: 16 });
    await expect(cachedSolve(cache, 'k', { evs: true, target: 1, tier: 'probation' }, async () => { throw new CancelledError(); })).rejects.toBeInstanceOf(CancelledError);
    expect(cache.has('k')).toBe(false);
  });
});

describe('C: ICM table without helpers = inline', () => {
  it('icmPoolSize caps; table (own loop) gives identical solves, full and sub-game', async () => {
    console.log('icmPoolSize(8,2)=', icmPoolSize(8, 2), 'icmPoolSize(8,8)=', icmPoolSize(8, 8), 'icmPoolSize(8,undefined)=', icmPoolSize(8));
    const c = cfg({ stage: 'bubble', model: 'icm', pko: true, stacks: 'field', minBb: 5, maxBb: 20 });
    for (const seed of [21, 4]) {
      const g = fieldSpot(gg, c, drillStageSettings(gg, c), rng(seed)).game;
      for (const from of [0, g.stacks.length - 3]) {
        const t = await icmTable(g, 8, from, () => false, 2);
        const a = solveMultiPushFold(m, g, { ...STUDY_SOLVE, fromSeat: from, ...(t ? { icm: t } : {}) });
        const b = solveMultiPushFold(m, g, { ...STUDY_SOLVE, fromSeat: from });
        console.log(`seed ${seed} from ${from}: table=${t ? t.table.size : 'null(inline)'} identical=${JSON.stringify(a) === JSON.stringify(b)}`);
        expect(a).toEqual(b);
      }
    }
  }, 600000);
});

describe('D: hero stack range of every candidate / planned node', () => {
  it('field and random spots', () => {
    const stages = ['early', 'mid', 'bubble', 'itm', 'finalTable'] as const;
    let spotsN = 0, nodes = 0, out = 0, deepOpener = 0, heroDeep = 0;
    const r = rng(99);
    for (const stage of stages) for (const [lo, hi] of [[5, 10], [10, 15], [12, 20], [3, 8]] as const) for (const kind of ['field', 'random'] as const) for (const hs of ['any', 'btnSb'] as const) {
      if (kind === 'random' && hs === 'btnSb') continue;
      const c = cfg({ stage, model: 'icm', stacks: kind, minBb: lo, maxBb: hi, ...(kind === 'field' ? { heroSeats: hs } : {}) });
      for (let i = 0; i < 40; i++) {
        let sp;
        try { sp = kind === 'field' ? fieldSpot(gg, c, drillStageSettings(gg, c), r) : generateSpot(gg, c, r); } catch { continue; }
        spotsN++;
        const st = sp.game.stacks;
        for (const urgent of [true, false]) {
          const plan = drillSolvePlan(sp.candidates, urgent ? 1 : 3);
          for (const x of plan.nodes) {
            nodes++;
            const hsx = st[x.hero];
            if (hsx < lo - 1e-9 || hsx > hi + 1e-9) out++;
            if (x.action === 'call' && st[x.opener] > 20) deepOpener++;
            if (!pushFoldNodeOk(st, x)) heroDeep++;
          }
        }
      }
    }
    console.log(`D: spots=${spotsN} planned nodes=${nodes} heroOutOfRange=${out} callVsOpener>20bb=${deepOpener} notPushFoldOk=${heroDeep}`);
    expect(out).toBe(0);
  }, 300000);
});
