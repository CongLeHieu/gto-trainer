// poker-critic B-45: simulate prepare() + dealPreflop exactly as PreflopDrill does (grid path), and measure what a student
// meets: narrow villain ranges, hands where the solver's own most-played action (or any action it plays >= 25%) is graded
// Inaccuracy or worse, the failure rate of narrow kind sets.
import { readFileSync } from 'node:fs';
import { loadEquityMatrix } from '../../../src/lib/pushfold';
import { withTies } from '../../../src/lib/pushfoldMulti';
import matrixData from '../../../src/lib/equity-matrix.json';
import tieData from '../../../src/lib/equity-ties.json';
import { preflopService } from '../../../src/lib/preflopService';
import { PREFLOP_GRID_ID } from '../../../src/lib/preflopGridId';
import { rng } from '../../../src/lib/cards';
import { HAND_CLASSES } from '../../../src/lib/hands';
import { candidateNodes, dealPreflop, drawNode, drawStack, PFD_KINDS, scorePreflop, usableReport } from '../../../src/lib/drillPreflop';
const m = withTies(loadEquityMatrix(matrixData as any), tieData as any);
const DIR = new URL(`../../../public/preflop/${PREFLOP_GRID_ID}/`, import.meta.url);
const svc = preflopService({ m: m as any, fetchFile: async (n: string) => JSON.parse(readFileSync(new URL(`${n}.json`, DIR), 'utf8')), warn: () => undefined });
const n = +(process.argv[2] ?? 8);
const kinds = (process.argv[3] && process.argv[3] !== 'all' ? process.argv[3].split(',') : PFD_KINDS.map(([k]) => k)) as any[];
const stacks = (process.argv[4] ?? '15,20,25,30,40,50,60').split(',').map(Number);
const share = +(process.argv[5] ?? 0.6);
(async () => {
  const subs = new Map<string, any>();
  for (const S of stacks) for (let k = 0; k <= n - 2; k++) subs.set(`${S}|${k}`, await svc.get({ n, stackBb: S, ante: { type: 'bb', amount: 1 }, openBb: 2 }, k));
  const rand = rng(99);
  const T = 20000;
  let fails = 0, narrow = 0, unfairTop = 0, unfair25 = 0, trivial = 0, got = 0;
  const ex: string[] = [];
  const byKind: Record<string, [number, number]> = {};
  for (let t = 0; t < T; t++) {
    let done = false;
    for (let i = 0; i < 8 && !done; i++) {
      const S = drawStack({ stacks }, rand);
      const first = drawNode(n, { kinds }, rand);
      const res = subs.get(`${S}|${first.opener}`);
      for (const node of candidateNodes(n, { kinds }, first, rand)) {
        const u = usableReport(res, node, res.equities);
        if (!u) continue;
        const d = dealPreflop(u.r, share, rand, u.hard);
        const r = u.r, h = d.cls;
        got++; done = true;
        if (r.narrow) narrow++;
        let top = 0; r.actions.forEach((_, a) => { if (r.freq[a][h] > r.freq[top][h]) top = a; });
        const sTop = scorePreflop(r, h, top);
        const bk = (byKind[node.kind] ??= [0, 0]); bk[0]++;
        if (sTop.grade !== 'best' && sTop.grade !== 'correct') {
          unfairTop++; bk[1]++;
          if (ex.length < 12) ex.push(`${S}bb ${r.labels[node.hero]} ${node.kind} (opener ${r.labels[node.opener]}) ${HAND_CLASSES[h].label}: solver ${r.actions[top]} ${(100 * r.freq[top][h]).toFixed(0)}% -> ${sTop.grade} loss ${sTop.lossBb.toFixed(2)}bb${r.narrow ? ' [narrow]' : ''} reach ${r.reach ? r.reach[h].toFixed(3) : 1}`);
        }
        if (r.actions.some((_, a) => r.freq[a][h] >= 0.25 && !['best', 'correct'].includes(scorePreflop(r, h, a).grade))) unfair25++;
        const s = scorePreflop(r, h, 0); if (d.hard && r.freq[top][h] >= 0.99) { (globalThis as any).pure = ((globalThis as any).pure ?? 0) + 1; if (r.actions[top] === "fold") (globalThis as any).pf = ((globalThis as any).pf ?? 0) + 1; } if (d.hard) (globalThis as any).hd = ((globalThis as any).hd ?? 0) + 1;
        if (s.stakeBb < 0.05) trivial++;
        break;
      }
    }
    if (!done) fails++;
  }
  const p = (x: number) => `${(100 * x / got).toFixed(2)}%`;
  console.log(`${n}-max kinds=${process.argv[3] ?? 'all'} stacks=${stacks} share=${share}: hands ${got}, draw failures ${(100 * fails / T).toFixed(2)}% of hands`);
  console.log(`  narrow-villain nodes ${p(narrow)}; solver's most-played action graded < Correct ${p(unfairTop)}; some action played >=25% graded < Correct ${p(unfair25)}; stake < 0.05bb ${p(trivial)}`);
  console.log('  by kind (top action < Correct):', Object.entries(byKind).map(([k, [a, b]]) => `${k} ${(100 * b / a).toFixed(1)}%`).join(', '));
  console.log("hard deals", (globalThis as any).hd, "pure>=99%", (globalThis as any).pure, "pure fold", (globalThis as any).pf);
})();
