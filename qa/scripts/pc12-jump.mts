// poker-critic realism 12, second look: one stack moves by small steps; where do widths jump?
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { rangeWidth, realStrategy, secondCaller } from '../../src/lib/shortRanges';
import { shippedTieMatrix } from '../../tests/helpers';
const m = shippedTieMatrix(), f = (r: any) => (r?.length ? rangeWidth(r).toFixed(0) : '-'), ft = [0.3, 0.2, 0.14, 0.11, 0.09, 0.07, 0.05, 0.04];
const go = (name: string, k: number, mk: (x: number) => number[], xs: number[], icm = false) => { console.log(name); for (const x of xs) { const s = mk(x), g = { stacks: s, ante: { type: 'bb', amount: 1 }, mode: icm ? 'icm' : 'chipEV', ...(icm ? { payouts: ft } : {}) } as never, raw = solveMultiPushFold(m, g, { evs: false }) as any, r = realStrategy(g, raw) as any, n = s.length;
  console.log(`  x=${x} P2 ${(100 * secondCaller(raw, k, n)).toFixed(1)}% shove ${f(raw.push[k])}->${f(r.push[k])} SB ${f(raw.call[k][n - 2])}->${f(r.call[k][n - 2])} BB ${f(raw.call[k][n - 1])}->${f(r.call[k][n - 1])} off ${+r.off[k]}`); } };
go('ICM final table 7/18/10/8/4/x/4/8, BTN shoves', 5, (x) => [7, 18, 10, 8, 4, x, 4, 8], [8, 10, 12, 14, 17, 21], true);
go('ICM 7/18/10/8/4/21/x/8, BTN shoves', 5, (x) => [7, 18, 10, 8, 4, 21, x, 8], [3, 4, 4.5, 5, 5.5, 6, 7], true);
go('chipEV all x, UTG shoves', 0, (x) => Array(8).fill(x), [4, 4.5, 4.8, 5, 5.2, 5.5, 5.8, 6, 6.5]);
go('chipEV all x, BTN shoves', 5, (x) => Array(8).fill(x), [4, 4.5, 5, 5.2, 5.5, 6, 6.5, 7]);
go('chipEV 10bb table, BB x, UTG shoves', 0, (x) => [10, 10, 10, 10, 10, 10, 10, x], [2.5, 3, 3.5, 4, 5, 6, 7]);
go('chipEV 10bb table, SB x, UTG shoves', 0, (x) => [10, 10, 10, 10, 10, 10, x, 10], [2, 2.5, 3, 4, 5, 6, 7]);
