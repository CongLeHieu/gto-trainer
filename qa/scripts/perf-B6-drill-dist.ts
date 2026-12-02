// B-6 perf review (scratch, not part of npm run bench): distribution of drill spot cost (generate + solve + pick) per
// config over many seeds, the null-spot rate (prepare() retries), and the size of the stored record.
import { rng } from '../../src/lib/cards';
import { withFieldSize, sitePreset } from '../../src/lib/tournament';
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { studyReport, STUDY_SOLVE } from '../../src/lib/study';
import { defaultDrillConfig, DrillConfig, generateSpot, pickDrillNode, dealHand, drillRecord, scoreDecision } from '../../src/lib/drill';
import { shippedTieMatrix } from '../../tests/helpers';

const m = shippedTieMatrix();
const base = withFieldSize(sitePreset('gg'), 1000);
const cfg = (p: Partial<DrillConfig>): DrillConfig => ({ ...defaultDrillConfig(base), ...p });
const N = Number(process.env.N ?? 8);
const ALL: [string, DrillConfig][] = [
  ['8max chipEV early random', cfg({ stage: 'early', tableSize: 8, pko: false })],
  ['9max ICM bubble random', cfg({ stage: 'bubble', tableSize: 9, pko: false, stacks: 'random', minBb: 5, maxBb: 15 })],
  ['9max ICM PKO bubble random', cfg({ stage: 'bubble', tableSize: 9, pko: true, stacks: 'random', minBb: 5, maxBb: 15 })],
  ['9max ICM finalTable random 2-20', cfg({ stage: 'finalTable', tableSize: 9, pko: false, stacks: 'random', minBb: 2, maxBb: 20 })],
  ['6max ICM itm random', cfg({ stage: 'itm', tableSize: 6, pko: false, stacks: 'random', minBb: 5, maxBb: 15 })],
];
const cases = process.env.ONLY ? ALL.filter(([n]) => n.includes(process.env.ONLY!)) : ALL;
for (const [name, c] of cases) {
  const ts: number[] = []; let nulls = 0; let iters: number[] = []; let recBytes = 0;
  for (let s = 0; s < N; s++) {
    const t0 = performance.now();
    const sp = generateSpot(base, c, rng(100 + s));
    const res = solveMultiPushFold(m, sp.game, STUDY_SOLVE);
    const r = pickDrillNode(sp.candidates, (n) => studyReport(m, sp.game, res, n));
    ts.push(performance.now() - t0);
    iters.push((res as any).iterations ?? NaN);
    if (!r) { nulls++; continue; }
    const d = dealHand(r, c.hardShare, rng(s));
    const rec = drillRecord(sp, r.node, d.cls, scoreDecision(r, d.cls, 'fold', sp.stage, sp.pool), '00000000-0000-0000-0000-000000000000');
    recBytes = Math.max(recBytes, JSON.stringify(rec).length);
  }
  ts.sort((a, b) => a - b);
  const q = (p: number) => ts[Math.min(ts.length - 1, Math.floor(p * ts.length))].toFixed(0);
  console.log(`${name}: n=${N} p50=${q(0.5)} p90=${q(0.9)} max=${q(1)} ms; null spots=${nulls}; iters=${iters.join(',')}; record JSON max ${recBytes} B`);
}
