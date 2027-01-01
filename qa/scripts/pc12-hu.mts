// poker-critic realism 12: last two seats are the heads-up game, where the one-caller solution is exact: what realStrategy does to it
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { HAND_CLASSES } from '../../src/lib/hands';
import { rangeWidth, realStrategy } from '../../src/lib/shortRanges';
import { shippedTieMatrix } from '../../tests/helpers';
const m = shippedTieMatrix(), f = (r: any) => r ? rangeWidth(r).toFixed(0) : '-';
const show = (name: string, stacks: number[], ante: any = { type: 'bb', amount: 1 }, extra: any = { mode: 'chipEV' }) => {
  const g = { stacks, ante, ...extra } as never, raw = solveMultiPushFold(m, g, { evs: false }) as any, real = realStrategy(g, raw) as any;
  console.log(name, stacks.join('/'), '\n  push raw', raw.push.map(f).join(' '), '\n  push cut', real.push.map(f).join(' '), ' off', real.off.map((x: boolean) => +x).join(''));
  for (const k of [...new Set([0, stacks.length >> 1, stacks.length - 2])]) if (k < stacks.length - 1) console.log(`  call vs ${k} raw`, raw.call[k].map(f).join(' '), '| cut', real.call[k].map(f).join(' '));
  if (stacks.length === 2) console.log('  raw SB folds:', HAND_CLASSES.filter((_, h) => raw.push[0][h] < 0.5).map((c) => c.label).join(' '), '| BB folds:', HAND_CLASSES.filter((_, h) => raw.call[0][1][h] < 0.5).map((c) => c.label).join(' '));
};
for (const s of [2, 3, 4, 5, 6, 7, 8, 10]) show('HU bb ante', [s, s]);
for (const s of [3, 5]) show('HU no ante', [s, s], { type: 'bb', amount: 0 });
for (const s of [4, 5, 6, 7, 8]) show('3-max', [s, s, s]);
show('4-max', [5, 5, 5, 5]);
for (const s of [5.5, 6, 6.3, 7, 8, 9, 14]) show('8 seats', Array(8).fill(s));
show('8 seats none', Array(8).fill(4), { type: 'bb', amount: 0 });
show('8 seats classic', Array(8).fill(4), { type: 'classic', amount: 0.125 });
show('8 seats classic', Array(8).fill(8), { type: 'classic', amount: 0.125 });
show('uneven', [12, 12, 12, 12, 12, 4, 12, 12]); show('uneven', [4, 12, 12, 12, 12, 12, 12, 12]); show('uneven', [10, 7, 14, 6, 9, 12, 8, 11]); show('uneven', [14, 9, 6, 7, 13, 10, 3, 9]);
show('BB on post', [8, 8, 8, 8, 8, 8, 8, 1]); show('SB on post', [8, 8, 8, 8, 8, 8, 0.5, 8]); show('short BB', [10, 10, 10, 10, 10, 10, 10, 3]); show('deep vs short', [14, 5, 5, 5, 5, 5, 5, 5]);
