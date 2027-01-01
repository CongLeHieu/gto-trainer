// Push/fold equilibrium with ANY number of callers (equal stacks, chipEV, big blind ante 1bb), by external-sampling CFR over dealt hands.
// Reference for how far the one-caller solution goes wrong with few bb (B-135): npx vite-node qa/scripts/multicall-nash.mts [stackBb] [seats] [deals in millions]
// A decision knows its seat, the opener, how many called before (0, 1, 2, 3+) and the hand class.
import { rng } from '../../src/lib/cards';
import { evaluate } from '../../src/lib/evaluator';
import { classOf, HAND_CLASSES } from '../../src/lib/hands';
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { shippedTieMatrix } from '../../tests/helpers';
const [S, N, M] = [+(process.argv[2] ?? 3), +(process.argv[3] ?? 8), +(process.argv[4] ?? 2)], rand = rng(7), H = 169;
const blind = Array.from({ length: N }, (_, p) => (p === N - 2 ? 0.5 : p === N - 1 ? 1 : 0)), live = blind.map((_, p) => (p === N - 1 ? S - Math.min(1, S - 1) : S)), ante = Math.min(1, S - 1);
// info sets: openers (p), callers (opener, p, k)
const at = (o: number, p: number, k: number) => ((o + 1) * N * 4 + p * 4 + Math.min(3, k)) * H, size = (N + 1) * N * 4 * H;
const R = new Float64Array(size * 2), A = new Float64Array(size * 2);
const freq = (i: number) => { const a = Math.max(0, R[2 * i]), b = Math.max(0, R[2 * i + 1]); return a + b > 0 ? b / (a + b) : 0.5; };
const deck = Int32Array.from({ length: 52 }, (_, i) => i), cls = new Int32Array(N), score = new Float64Array(N);
const pay = (me: number, inn: number[]): number => { // chips won or lost by `me`
  const bet = blind.map((b, p) => (inn.includes(p) ? live[p] : b)), out = -bet[me] - (me === N - 1 ? ante : 0);
  if (!inn.includes(me)) return out;
  if (inn.length === 1) return out + bet.reduce((a, x, p) => a + Math.min(x, live[me]), 0) + ante + bet[me] * 0;
  // BB is a little shorter (his ante): main pot up to his stack, a side pot of the others
  let got = 0, low = 0, left = [...inn], dead = ante;
  for (const lvl of [...new Set(inn.map((p) => live[p]))].sort((a, b) => a - b)) {
    left = inn.filter((p) => live[p] >= lvl);
    const pot = bet.reduce((a, x) => a + Math.max(0, Math.min(x, lvl) - low), 0) + dead; dead = 0; low = lvl;
    const top = Math.max(...left.map((p) => score[p])), w = left.filter((p) => score[p] === top);
    if (w.includes(me)) got += pot / w.length;
  }
  return out + got;
};
let weight = 1;
const walk = (me: number, p: number, opener: number, inn: number[]): number => {
  if (p === N) return pay(me, inn);
  if (opener < 0 && p === N - 1) return pay(me, [p]);
  const i = at(opener, p, opener < 0 ? 0 : inn.length - 1) + cls[p], f = freq(i);
  const go = () => walk(me, p + 1, opener < 0 ? p : opener, [...inn, p]), no = () => walk(me, p + 1, opener, inn);
  if (p === me) {
    const a = no(), b = go(), v = (1 - f) * a + f * b;
    R[2 * i] = Math.max(0, R[2 * i] + a - v); R[2 * i + 1] = Math.max(0, R[2 * i + 1] + b - v);
    return v;
  }
  A[2 * i] += weight * (1 - f); A[2 * i + 1] += weight * f;
  return rand() < f ? go() : no();
};
const t0 = Date.now(), deals = M * 1e6;
for (let d = 0; d < deals; d++) {
  for (let i = 0; i < 2 * N + 5; i++) { const j = i + Math.floor(rand() * (52 - i)), x = deck[i]; deck[i] = deck[j]; deck[j] = x; }
  const board = [deck[2 * N], deck[2 * N + 1], deck[2 * N + 2], deck[2 * N + 3], deck[2 * N + 4]];
  for (let p = 0; p < N; p++) { cls[p] = classOf(deck[2 * p], deck[2 * p + 1]); score[p] = evaluate([deck[2 * p], deck[2 * p + 1], ...board]); }
  weight = (d / deals) ** 2; // late rounds count more: the first ones are noise
  walk(d % N, 0, -1, []);
}
const avg = (i: number) => { const s = A[2 * i] + A[2 * i + 1]; return s ? A[2 * i + 1] / s : 0; };
const pct = (f: (h: number) => number) => (HAND_CLASSES.reduce((a, c, h) => a + f(h) * c.combos.length, 0) / 13.26).toFixed(0);
const one = solveMultiPushFold(shippedTieMatrix(), { stacks: Array(N).fill(S), ante: { type: 'bb', amount: 1 }, mode: 'chipEV' } as never, { evs: false }) as unknown as { push: number[][]; call: number[][][] };
const seats = [...Array(N - 1).keys()];
console.log(`${S}bb ${N} seats ${M}M deals ${((Date.now() - t0) / 1000).toFixed(0)}s`);
console.log(' shove  any callers', seats.map((p) => pct((h) => avg(at(-1, p, 0) + h))).join(' '), '| one caller', seats.map((p) => pct((h) => one.push[p][h])).join(' '));
for (const o of [0, Math.floor(N / 2), N - 3]) console.log(` call vs seat ${o}: first`, [...Array(N - 1 - o).keys()].map((x) => pct((h) => avg(at(o, o + 1 + x, 0) + h))).join(' '), '| one caller', [...Array(N - 1 - o).keys()].map((x) => pct((h) => one.call[o][o + 1 + x][h])).join(' '), '| behind 1', [...Array(Math.max(0, N - 2 - o)).keys()].map((x) => pct((h) => avg(at(o, o + 2 + x, 1) + h))).join(' '), '| behind 2', [...Array(Math.max(0, N - 3 - o)).keys()].map((x) => pct((h) => avg(at(o, o + 3 + x, 2) + h))).join(' '));
if (process.env.HANDS) console.log(' UTG shoves', HAND_CLASSES.map((c, h) => [c.label, avg(at(-1, 0, 0) + h)] as const).filter((x) => x[1] > 0.5).map((x) => x[0]).join(' '));
// DUMP=<file>: the strategies as JSON, read by short-order.mts.
import { writeFileSync } from 'node:fs';
const row = (o: number, p: number, k: number) => HAND_CLASSES.map((_, h) => avg(at(o, p, k) + h));
if (process.env.DUMP) writeFileSync(process.env.DUMP, JSON.stringify({ push: seats.map((p) => row(-1, p, 0)), call: seats.map((o) => [...Array(N).keys()].map((p) => (p > o ? [0, 1, 2].map((k) => row(o, p, k)) : []))) }));
