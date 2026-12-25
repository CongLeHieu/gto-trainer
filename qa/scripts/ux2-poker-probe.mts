// UX-2 poker-critic: starred (non-monotone) cells vs the chart legend; opponent-range fill vs the "fold" legend; timeout floor.
import { readdirSync, readFileSync } from 'node:fs';
import { CHART_BINS, chartColor, decodeChartFile } from '../../src/lib/nashChart';
import { HAND_CLASSES } from '../../src/lib/hands';
import { m, chip, solve, idx } from '../../tests/helpers';
import { studyReport } from '../../src/lib/study';
import { timeoutScore } from '../../src/lib/drillTimebank';

const dir = new URL('../../src/lib/nash-charts/', import.meta.url).pathname;
let star = 0, zero = 0, misbin = 0, cells = 0; const ex: string[] = [];
for (const f of readdirSync(dir)) {
  const c = decodeChartFile(JSON.parse(readFileSync(dir + f, 'utf8')));
  const rows: [string, any][] = [];
  c.push.forEach((r, k) => r && rows.push([`${c.labels[k]} shove`, r]));
  c.call.forEach((rs, k) => rs?.forEach((r: any, j: number) => r && rows.push([`${c.labels[j]} call vs ${c.labels[k]}`, r])));
  for (const [name, r] of rows) for (const h of HAND_CLASSES) {
    cells++;
    const is = r.islands[h.index]; if (!is) continue;
    star++; const v = r.values[h.index], top = Math.max(...is.map((x: number[]) => x[1]));
    if (v === 0) zero++;
    if (chartColor(v) !== chartColor(top)) { misbin++; if (top >= 20 && v <= 8 ) ex.push(`${f} ${name} ${h.label} v=${v} islands=${JSON.stringify(is)}`); }
  }
}
console.log({ cells, star, zero, misbin, deepButDark: ex.length }); console.log(ex.slice(0, 12).join('\n'));
console.log(CHART_BINS.map((b) => b.label).join(' '));

for (const S of [10, 15]) {
  const g = chip([S, S, S, S, S, S]); const res = solve(g);
  for (const op of [0, 3]) {
    const r = studyReport(m, g, res, { action: 'call', opener: op, hero: 5 } as any);
    console.log(S, 'opener', op, ['AA', 'KK', 'AKs', '77', 'A5s'].map((l) => `${l} shoves ${res.push[op][idx(l)]} shown ${r.villainRange![idx(l)]}`).join('; '));
  }
}
