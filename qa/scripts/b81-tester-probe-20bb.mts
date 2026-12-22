// B-81 tester probe: Nash push range grows from 19.5bb to 20bb (classes in at 20 but not at 19.5) — data or chartRangeAt?
import { shippedChart } from '../../tests/helpers';
import { CHART_PLUS, chartRangeAt, formatRanges } from '../../src/lib/nashChart';
import { HAND_CLASSES as HANDS } from '../../src/lib/hands';
for (const k of ['8|bb|1', '9|bb|1', '6|bb|1', '9|none|0']) {
  const c = shippedChart(k);
  c.push.forEach((row, p) => {
    if (!row) return;
    const a = chartRangeAt(row, 19.5), b = chartRangeAt(row, 20);
    const gained = b.map((x, h) => (x && !a[h] ? h : -1)).filter((h) => h >= 0);
    if (gained.length) console.log(k, 'push', p, gained.map((h) => `${HANDS[h].label} v=${row.values[h]} isl=${JSON.stringify(row.islands[h] ?? [])} fmt="${formatRanges(row.values[h], row.islands[h])}"`).join(' ; '));
  });
}
console.log('CHART_PLUS', CHART_PLUS);
