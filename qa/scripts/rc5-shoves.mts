// Round 5: hands whose all-in for 40bb+ is graded right (preflopReport + the import's thresholds) with a short seat behind. npx vite-node qa/scripts/rc5-shoves.mts <n> <deep> <short,...>
import { solvePreflopOpener, tableDepth } from '../../src/lib/preflop';
import { preflopReport, besideShort } from '../../src/lib/preflopStudy';
import { scorePreflop } from '../../src/lib/hhAnalysis';
import { HAND_CLASSES } from '../../src/lib/hands';
import { positionLabels } from '../../src/lib/pushfoldMulti';
import { shippedTieMatrix } from '../../tests/helpers';
const m = shippedTieMatrix(), n = +process.argv[2], D = +process.argv[3], xs = process.argv[4].split(',').map(Number), L = positionLabels(n);
const run = (st: number[]) => { for (let k = Math.max(0, n - 4); k < n - 1; k++) { if (st[k] < 25) continue;
  const r: any = besideShort(solvePreflopOpener(m, { n, stackBb: tableDepth(st), stacks: st, ante: { type: 'bb', amount: 1 }, openBb: 2, sbLimp: true } as never, k) as any);
  for (let j = k; j < n; j++) { if (j > k && (st[j] < 25 || !r.vsRaise[j])) continue;
    const q: any = preflopReport(r, { kind: j === k ? 'rfi' : 'vsRaise', hero: j, opener: k } as any), a = q.actions.indexOf('allin'); if (a < 0) continue;
    const g = HAND_CLASSES.map((c, h) => [c.label, ((s: any) => s.grade ?? 'none')(scorePreflop({ node: q.node, cls: h, action: 'allin', notes: [] } as any, q))] as const), pick = (w: string) => g.filter((x) => x[1] === w).map((x) => x[0]);
    const s = q.summary.map((x: any) => `${x.action} ${x.pct.toFixed(1)}`).join(' ');
    console.log(`[${st}] ${j === k ? `${L[k]} first in` : `${L[j]} vs ${L[k]}`}: ${s} || all-in graded best: ${pick('best').join(' ')} | correct: ${pick('correct').join(' ')} | star: ${HAND_CLASSES.filter((_, h) => q.best[h] === a).map((c) => c.label).join(' ')}`); } } };
run(Array(n).fill(D));
for (const x of xs) for (let s = Math.max(1, n - 3); s < n; s++) { const st = Array(n).fill(D); st[s] = x; run(st); }
