// poker-critic realism 12: independent any-callers push/fold CFR for UNEVEN stacks, compared with realStrategy and the one-caller solution.
// npx vite-node qa/scripts/pc12-ref.mts 12,12,12,12,12,4,12,12 [M deals] [bb ante] ; stacks in action order, BB last
import { rng } from '../../src/lib/cards';
import { evaluate } from '../../src/lib/evaluator';
import { classOf, HAND_CLASSES } from '../../src/lib/hands';
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { rangeWidth, realStrategy } from '../../src/lib/shortRanges';
import { shippedTieMatrix } from '../../tests/helpers';
const st = process.argv[2].split(',').map(Number), N = st.length, M = +(process.argv[3] ?? 5), anteBb = +(process.argv[4] ?? 1), rand = rng(11);
const blind = st.map((s, p) => Math.min(s, p === N - 1 ? 1 : p === N - 2 ? 0.5 : 0)), ante = Math.min(st[N - 1] - blind[N - 1], anteBb), live = st.map((s, p) => s - (p === N - 1 ? ante : 0));
const ix = (o: number, p: number, k: number, c: number) => (((o + 1) * N + p) * 3 + Math.min(2, k)) * 169 + c, size = (N + 1) * N * 3 * 169;
const reg = new Float64Array(size), A0 = new Float64Array(size), A1 = new Float64Array(size), R0 = new Float64Array(size);
const sc = new Int32Array(N), cl = new Int32Array(N), levels = [...new Set(live)].sort((a, b) => a - b);
const pay = (me: number, mask: number): number => { // final chips - starting chips, by side-pot layers; an unmatched top layer comes back
  const put = (p: number) => (mask >> p & 1 ? live[p] : blind[p]);
  if (!(mask >> me & 1)) { return -put(me) - (me === N - 1 ? ante : 0); }
  let low = 0, got = 0, dead = ante;
  for (const hi of levels) {
    if (live[me] < hi) break;
    let pot = dead, top = -1, n = 0, best = false;
    dead = 0;
    for (let p = 0; p < N; p++) {
      pot += Math.max(0, Math.min(put(p), hi) - low);
      if (mask >> p & 1 && live[p] >= hi) { if (sc[p] > top) { top = sc[p]; n = 1; best = p === me; } else if (sc[p] === top) { n++; if (p === me) best = true; } }
    }
    if (best) got += pot / n;
    low = hi;
  }
  return got - live[me] - (me === N - 1 ? ante : 0);
};
let w = 0;
const walk = (me: number, p: number, o: number, mask: number, k: number): number => {
  if (p === N) return pay(me, mask);
  if (o < 0 && p === N - 1) return pay(me, 1 << p);
  const i = ix(o, p, k, cl[p]), a = Math.max(0, R0[i]), b = Math.max(0, reg[i]), f = a + b > 0 ? b / (a + b) : 0.5;
  const go = () => walk(me, p + 1, o < 0 ? p : o, mask | 1 << p, o < 0 ? 0 : k + 1), no = () => walk(me, p + 1, o, mask, k);
  if (p === me) { const x = no(), y = go(), v = x + f * (y - x); R0[i] = a + x - v > 0 ? a + x - v : 0; reg[i] = b + y - v > 0 ? b + y - v : 0; return v; }
  A0[i] += w * (1 - f); A1[i] += w * f;
  return rand() < f ? go() : no();
};
const deck = Int32Array.from({ length: 52 }, (_, i) => i), T = M * 1e6, hand = new Array(7);
for (let d = 0; d < T; d++) {
  for (let i = 0; i < 2 * N + 5; i++) { const j = i + Math.floor(rand() * (52 - i)), x = deck[i]; deck[i] = deck[j]; deck[j] = x; }
  for (let i = 0; i < 5; i++) hand[i + 2] = deck[2 * N + i];
  for (let p = 0; p < N; p++) { hand[0] = deck[2 * p]; hand[1] = deck[2 * p + 1]; cl[p] = classOf(hand[0], hand[1]); sc[p] = evaluate(hand); }
  w = (d / T) ** 2;
  walk(d % N, 0, -1, 0, 0);
}
const row = (o: number, p: number, k: number) => HAND_CLASSES.map((_, h) => { const i = ix(o, p, k, h), s = A0[i] + A1[i]; return s ? A1[i] / s : 0; }), f = (r: any) => (r?.length ? rangeWidth(r).toFixed(0) : '-').padStart(4);
const g = { stacks: st, ante: { type: 'bb', amount: anteBb }, mode: 'chipEV' } as never, raw = solveMultiPushFold(shippedTieMatrix(), g, { evs: false }) as any, real = realStrategy(g, raw) as any;
const S = [...Array(N - 1).keys()];
console.log(`== ${st.join('/')} ante ${anteBb} ${M}M`); console.log('shove ref', S.map((p) => f(row(-1, p, 0))).join('')); console.log('      one', S.map((p) => f(raw.push[p])).join('')); console.log('      cut', S.map((p) => f(real.push[p])).join(''), 'off', real.off.map(Number).join(''));
for (const o of S) { const Q = S.map((x) => x + 1).filter((x) => x > o), pad = '    '.repeat(o + 1); console.log(`vs ${o} ref`, pad + Q.map((p) => f(row(o, p, 0))).join(''), ' behind1', Q.slice(1).map((p) => f(row(o, p, 1))).join('')); console.log(`     one`, pad + Q.map((p) => f(raw.call[o][p])).join('')); console.log(`     cut`, pad + Q.map((p) => f(real.call[o][p])).join('')); }
if (process.env.DIFF) for (const p of S) { const r = row(-1, p, 0); console.log(p, 'ref only', HAND_CLASSES.filter((_, h) => r[h] > 0.6 && real.push[p][h] < 0.4).map((c) => c.label).join(' '), '| cut only', HAND_CLASSES.filter((_, h) => r[h] < 0.4 && real.push[p][h] > 0.6).map((c) => c.label).join(' ')); }
