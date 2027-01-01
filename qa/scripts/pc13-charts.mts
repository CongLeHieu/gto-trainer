import { shippedChart } from '../../tests/helpers';
import { CHART_GRID } from '../../src/lib/nashChart';
import { HAND_CLASSES } from '../../src/lib/hands';
import { w, f } from './pc13-lib.mts';
const inn = (r: any, h: number, s: number) => r.values[h] >= s || (r.islands[h] ?? []).some(([a, b]: number[]) => s >= a && s <= b);
const S = [1,1.5,2,2.5,3,3.5,4,4.5,5,5.5,6,6.5,7,7.5,8,9,10];
for (const key of ['8|bb|1', '8|none|0', '8|classic|0.125', '6|bb|1']) { const c: any = shippedChart(key), n = c.n; console.log(key, 'stacks', S.join(' '));
  const line = (nm: string, r: any) => { const isl = Object.entries(r.islands).filter(([, v]: any) => v.some(([a]: number[]) => a < 9)); console.log(' ', nm, S.map((s) => f(w(HAND_CLASSES.map((_, h) => inn(r, h, s) ? 1 : 0)))).join(' '), '| islands under 9bb:', isl.length, isl.slice(0, 8).map(([h, v]: any) => `${HAND_CLASSES[+h].label}:${r.values[+h]}+${v.map((x: any) => x.join('-')).join('/')}`).join(' ')); };
  for (const k of [0, Math.floor((n - 1) / 2), n - 3, n - 2]) line(c.labels[k] + ' shove', c.push[k]);
  for (const [k, j] of [[0, 1], [0, n - 2], [0, n - 1], [n - 3, n - 2], [n - 3, n - 1]]) line(`${c.labels[j]} v ${c.labels[k]}`, c.call[k][j]); }
