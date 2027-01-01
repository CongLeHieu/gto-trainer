// QA realism-9: callPrice checked against an independent Malmuth-Harville, by hand-sized tables; multiway split of the pot.
import { callPrice } from '../../src/lib/play/callPrice';
import { gameUtility } from '../../src/lib/pushfoldMulti';
const mh = (st: number[], pay: number[], hero: number): number => {
  const rec = (live: number[], k: number): number => { if (k >= pay.length || !live.length) return 0; const T = live.reduce((a, p) => a + st[p], 0); let u = 0;
    for (const p of live) { const pr = T > 0 ? st[p] / T : 1 / live.length; if (!pr) continue; u += pr * (p === hero ? pay[k] : rec(live.filter((q) => q !== p), k + 1)); } return u; };
  return rec(st.map((_, i) => i), 0);
};
const pay = [0.5, 0.3, 0.2];
const row = (name: string, s: any) => {
  const { util } = gameUtility({ stacks: s.behind.map((x: number, i: number) => x + s.paid[i]), ante: { type: 'bb', amount: 1 }, mode: 'icm', payouts: pay } as any);
  const chip = callPrice(s, (f) => f[s.hero]).need, app = callPrice(s, (f) => util(f)[s.hero]).need, ind = callPrice(s, (f) => mh(f, pay, s.hero)).need;
  // rivals: one of them wins the whole pot (each half the time), not a split
  const top = s.paid[s.hero] + s.call, pot = s.antes + s.paid.reduce((a: number, x: number) => a + Math.min(x, top), 0);
  const avg = (calls: boolean) => s.rivals.reduce((a: number, r: number) => a + mh(s.behind.map((x: number, p: number) => x + Math.max(0, s.paid[p] - top) - (p === s.hero && calls ? s.call : 0) + (p === r ? pot + (calls ? s.call : 0) : 0)), pay, s.hero), 0) / s.rivals.length;
  const win = mh(s.behind.map((x: number, p: number) => x + Math.max(0, s.paid[p] - top) + (p === s.hero ? pot : 0)), pay, s.hero), f = avg(false), l = avg(true);
  const bf = (app / (1 - app)) * ((1 - chip) / chip);
  console.log(name, `chip ${(100 * chip).toFixed(1)} app ICM ${(100 * app).toFixed(1)} independent ${(100 * ind).toFixed(1)} one-winner ${(100 * (f - l) / (win - l)).toFixed(1)} | bubble factor ${bf.toFixed(2)}`);
};
row('HU pot, 4 left 3 paid, even 20bb, hero calls off 15  ', { hero: 0, rivals: [1], behind: [15, 0, 20, 20], paid: [5, 20, 0, 0], antes: 1, call: 15 });
row('same, short stack 4bb at the table                   ', { hero: 0, rivals: [1], behind: [15, 0, 30, 4], paid: [5, 20, 0, 0], antes: 1, call: 15 });
row('hero covers: 45 against 20                           ', { hero: 0, rivals: [1], behind: [40, 0, 20, 10], paid: [5, 20, 0, 0], antes: 1, call: 15 });
row('two rivals all-in 20 each, hero 20, 5th 20            ', { hero: 0, rivals: [1, 2], behind: [15, 0, 0, 20, 20], paid: [5, 20, 20, 0, 0], antes: 1, call: 15 });
row('two rivals all-in, 4 left 3 paid (fold = in the money)', { hero: 0, rivals: [1, 2], behind: [15, 0, 0, 20], paid: [5, 20, 20, 0], antes: 1, call: 15 });
row('same, hero covers (40)                               ', { hero: 0, rivals: [1, 2], behind: [35, 0, 0, 20], paid: [5, 20, 20, 0], antes: 1, call: 15 });
row('two rivals, one all-in, river                        ', { hero: 0, rivals: [1, 2], behind: [15, 0, 25, 20], paid: [5, 20, 20, 0], antes: 1, call: 15 });
