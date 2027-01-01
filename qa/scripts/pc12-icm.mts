// poker-critic realism 12: realStrategy under ICM, bubble, satellite; how often `off` and how wide
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { rangeWidth, realStrategy } from '../../src/lib/shortRanges';
import { shippedTieMatrix } from '../../tests/helpers';
const m = shippedTieMatrix(), f = (r: any) => r?.length ? rangeWidth(r).toFixed(0) : '-';
const sat = Array(5).fill(0.2), ft = [0.3, 0.2, 0.14, 0.11, 0.09, 0.07, 0.05, 0.04];
for (const [name, stacks, payouts] of [['FT 4bb', Array(8).fill(4), ft], ['FT uneven', [12, 5, 20, 4, 9, 15, 3, 8], ft], ['FT 6bb', Array(8).fill(6), ft], ['satellite 5 seats, 8 left', [4, 4, 4, 4, 4, 4, 4, 4], sat], ['satellite bubble 6 left', [6, 3, 10, 5, 4, 8], sat], ['3 left', [5, 5, 5], [0.5, 0.3, 0.2]], ['HU 5bb', [5, 5], [0.6, 0.4]], ['HU 12/5', [12, 5], [0.6, 0.4]]] as [string, number[], number[]][]) {
  const g = { stacks, ante: { type: 'bb', amount: 1 }, mode: 'icm', payouts } as never, raw = solveMultiPushFold(m, g, { evs: false }) as any, real = realStrategy(g, raw) as any;
  console.log(name, stacks.join('/'), '\n push', raw.push.map(f).join(' '), '->', real.push.map(f).join(' '), 'off', real.off.map(Number).join(''));
  for (const k of [...new Set([0, stacks.length >> 1, stacks.length - 2])]) if (k < stacks.length - 1) console.log(`  call vs ${k}`, raw.call[k].map(f).join(' '), '->', real.call[k].map(f).join(' '));
}
