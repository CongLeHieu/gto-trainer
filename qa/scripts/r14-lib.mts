// Independent play-out for realism-14 (own betting order, own side pots; only the 7-card evaluator, the solver ranges and the ICM utility come from src).
import { HAND_CLASSES } from '../../src/lib/hands';
import { rng } from '../../src/lib/cards';
import { evaluate } from '../../src/lib/evaluator';
import { overcallOk, goesOver, callFreq } from '../../src/lib/callRules';
import { gameUtility, solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { realStrategy, rangeWidth } from '../../src/lib/shortRanges';
import { shippedTieMatrix } from '../../tests/helpers';
export { HAND_CLASSES, rng, overcallOk, goesOver, callFreq, rangeWidth, gameUtility };
const m = shippedTieMatrix();
export const idx = (l: string) => HAND_CLASSES.findIndex((h) => h.label === l);
export const CLS = new Int16Array(2704); HAND_CLASSES.forEach((h, i) => h.combos.forEach(([a, b]) => { CLS[a * 52 + b] = CLS[b * 52 + a] = i; }));
export const game = (stacks: number[], icm?: object) => ({ stacks, ante: { type: 'bb', amount: 1 }, mode: 'chipEV', ...icm }) as any;
export const strat = (g: any) => realStrategy(g, solveMultiPushFold(m, g, { evs: false })) as any;
export const far = { mode: 'icm', payouts: Array.from({ length: 30 }, (_, i) => (30 - i) / 465), field: [{ count: 30, stack: 9 }] };
export const bubble = (left: number) => ({ mode: 'icm', payouts: [30, 20, 14, 10, 8, 7, 6, 5].map((x) => x / 100), field: left > 0 ? [{ count: left, stack: 9 }] : [] });
export type Act = 'f' | 'c' | 'o';
/** acts(p, round, ctx): what p does. Returns final stacks (behind + won). BB ante dead. */
export function play(st: number[], k: number, cards: number[][], board: number[], dec: (p: number, x: { to: number; cost: number; price: number; callers: number[]; over: number; first: boolean; round: number; can: boolean }) => Act) {
  const n = st.length, live = st.slice(); live[n - 1] -= 1; const bet = st.map(() => 0); bet[n - 2] = Math.min(.5, live[n - 2]); bet[n - 1] = Math.min(1, live[n - 1]);
  const inn = st.map(() => false), callers: number[] = []; let to = Math.max(1, live[k]), over = -1, first = false; bet[k] = live[k]; inn[k] = true;
  for (let round = 0; round < 2; round++) for (let p = k + 1; p < n; p++) {
    const need = Math.min(to, live[p]) - bet[p]; if (round && (!inn[p] || need <= 1e-9)) continue;
    const pot = 1 + bet.reduce((a, b) => a + Math.min(b, live[p]), 0), can = over < 0 && live[p] > to + 1e-9 && round === 0 && live.some((x, q) => q > k && q !== p && (q > p || inn[q]) && x > to + 1e-9);
    const a = dec(p, { to, cost: need, price: need / (pot + need), callers: callers.filter((c) => c !== p), over, first, round, can });
    if (a === 'f') { inn[p] = false; continue; }
    if (a === 'o' && can) { to = live[p]; over = p; first = !callers.length; }
    bet[p] = Math.min(to, live[p]); inn[p] = true; if (!callers.includes(p)) callers.push(p);
  }
  const fin = live.map((x, p) => x - bet[p]), sc = cards.map((c, p) => (inn[p] ? evaluate([...c, ...board]) : -1)), lv = [...new Set(bet.filter((b) => b > 0))].sort((a, b) => a - b);
  let prev = 0, carry = 1, avail = 0; const ht: number[] = [];
  for (const l of lv) {
    let pot = carry; bet.forEach((b) => { pot += Math.max(0, Math.min(b, l) - prev); });
    const el = inn.map((x, p) => (x && bet[p] >= l - 1e-9 ? p : -1)).filter((p) => p >= 0);
    if (!el.length) { carry = pot; prev = l; continue; } carry = 0;
    const best = Math.max(...el.map((p) => sc[p])), w = el.filter((p) => sc[p] === best); w.forEach((p) => { fin[p] += pot / w.length; }); prev = l;
  }
  return { fin, inn, bet, over };
}
/** The rule of the run for villain p. */
export const ruleAct = (g: any, s: any, k: number, p: number, cls: number, u: number, x: any): Act => {
  const f = callFreq(s, k, p, cls, x.price); if (x.cost <= 1e-9) return 'c';
  const go = x.callers.length || x.over >= 0 ? overcallOk(cls, f, u, x.price, x.over < 0 && g.mode === 'chipEV' && x.callers.length === 1, x.over < 0 ? null : x.first ? 'first' : 'later', g.mode === 'icm') : u < f;
  return !go ? 'f' : x.can && goesOver(cls, x.callers.length > 0) ? 'o' : 'c';
};
