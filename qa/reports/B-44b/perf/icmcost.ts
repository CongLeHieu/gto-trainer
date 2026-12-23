// B-44b perf: cost of a preflop ICM request (preflopService.getIcm) across tables / stages / stacks / openers.
// Run: ROOT=<checkout> CASES='9,bubble,30,0;...' node --expose-gc node_modules/vite-node/vite-node.mjs qa/reports/B-44b/perf/icmcost.ts
const ROOT = process.env.ROOT!;
const fs = await import('node:fs');
const P = await import(`${ROOT}/src/lib/preflop.ts`);
const I = await import(`${ROOT}/src/lib/preflopIcm.ts`);
const T = await import(`${ROOT}/src/lib/tournament.ts`);
const { preflopService } = await import(`${ROOT}/src/lib/preflopService.ts`);
const { PREFLOP_GRID_ID } = await import(`${ROOT}/src/lib/preflopGridId.ts`);
const { shippedTieMatrix } = await import(`${ROOT}/tests/helpers.ts`);
const m = shippedTieMatrix();
const DIR = `${ROOT}/public/preflop/${PREFLOP_GRID_ID}/`;
const mkSvc = () => preflopService({ m, fetchFile: async (name: string) => JSON.parse(fs.readFileSync(`${DIR}${name}.json`, 'utf8')), saveData: () => true, warn: () => undefined } as any);
const gc = (globalThis as any).gc ?? (() => {});
const memMB = () => { const u = process.memoryUsage(); return (u.heapUsed + u.arrayBuffers) / 2 ** 20; };
const settingsFor = (n: number, stage: string) => {
  let s0 = { ...T.defaultSettings(), tableSize: n, eventType: 'freezeout', bounty: undefined } as any;
  if (process.env.FIELD) s0 = T.withFieldSize(s0, Number(process.env.FIELD));
  return T.withStage(s0, stage);
};
const cases = (process.env.CASES ?? '9,bubble,30,0').split(';').map((c) => { const [n, st, s, k] = c.split(','); return { n: +n, stage: st, stack: +s, k: +k }; });
const mode = process.env.MODE ?? 'both'; // e2e | breakdown | both
for (const c of cases) {
  const s = T.withStage ? settingsFor(c.n, c.stage) : settingsFor(c.n, c.stage);
  const r = I.preflopIcmGame(s, c.stack);
  if (!('game' in r)) { console.log(JSON.stringify({ ...c, reason: r.reason })); continue; }
  const icm = r.game;
  const g = { n: c.n, stackBb: c.stack, ante: s.ante, openBb: s.open.openBb };
  const out: any = { ...c, playersLeft: s.playersLeft, payouts: icm.payouts.length, field: (icm.field ?? []).length };
  if (mode !== 'breakdown') {
    // End to end as the worker answers it (fresh service: grid decode of the spot + later openers included).
    gc(); const m0 = memMB(); let peak = m0;
    const svc = mkSvc();
    const t0 = performance.now();
    const a = await svc.getIcm(g, c.k, icm, () => { peak = Math.max(peak, memMB()); });
    out.e2eMs = Math.round(performance.now() - t0);
    out.iterations = a.iterations; out.converged = a.converged; out.approx = a.icm!.approx; out.chipSrc = a.icm!.chipEv.source;
    out.peakMB = +(peak - m0).toFixed(1);
    gc(); out.retainedMB = +(memMB() - m0).toFixed(1); // service caches (results, payoff ICM table)
    // Same table, the next opener (shared ICM payoff cache).
    if (c.k + 1 <= c.n - 2) { const t1 = performance.now(); await svc.getIcm(g, c.k + 1, icm); out.nextOpenerMs = Math.round(performance.now() - t1); }
  }
  if (mode !== 'e2e') {
    const svc = mkSvc();
    const later: any[] = [];
    for (let j = c.k; j <= c.n - 2; j++) later[j] = await svc.get(g, j);
    let calls = 0, slow = 0, utilMs = 0; const keys = new Set<string>();
    let t = performance.now();
    const pay0 = I.preflopIcmPayoff(icm);
    out.payoffInitMs = Math.round(performance.now() - t);
    const pay = { ...pay0, util: (st: readonly number[], w?: number, l?: number) => { calls++; keys.add([...st].sort((x, y) => x - y).map((x) => (x > 1e-9 ? x : 0).toFixed(9)).join(',')); const t1 = performance.now(); const u = pay0.util(st, w, l); const d = performance.now() - t1; utilMs += d; if (d > 1) slow++; return u; } };
    t = performance.now();
    const fv = I.preflopFoldValue(m, g, c.k, (j: number) => P.resultProfile(later[j]), pay);
    out.chainMs = Math.round(performance.now() - t); out.chainUtilMs = Math.round(utilMs); out.chainCalls = calls; out.chainDistinct = keys.size; out.chainEvals = slow;
    calls = 0; slow = 0; utilMs = 0; const k0 = keys.size;
    t = performance.now();
    const res = P.solvePreflopOpener(m, g, c.k, { payoff: pay, foldValue: fv });
    out.solveMs = Math.round(performance.now() - t); out.solveUtilMs = Math.round(utilMs); out.solveCalls = calls; out.solveNewDistinct = keys.size - k0; out.solveEvals = slow;
    out.solveIt = res.iterations;
    // chipEV solve of the same sub-game for comparison
    t = performance.now(); const ch = P.solvePreflopOpener(m, g, c.k); out.chipSolveMs = Math.round(performance.now() - t); out.chipIt = ch.iterations;
    out.msPerItIcm = +((out.solveMs - out.solveUtilMs) / res.iterations).toFixed(2); out.msPerItChip = +(out.chipSolveMs / ch.iterations).toFixed(2);
  }
  console.log(JSON.stringify(out));
}
