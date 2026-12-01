// poker-critic: brute-force reference evaluator vs src/lib/evaluator on random + crafted hands.
import { evaluate, categoryOf } from '../../src/lib/evaluator';
import { parseCards, rng } from '../../src/lib/cards';

// Reference: rank best 5 of 7 via independent 5-card scoring -> comparable tuple.
function score5(cs: number[]): number[] {
  const ranks = cs.map((c) => c >> 2).sort((a, b) => b - a);
  const suits = cs.map((c) => c & 3);
  const flush = suits.every((s) => s === suits[0]);
  const uniq = [...new Set(ranks)];
  let straight = -1;
  if (uniq.length === 5) {
    if (ranks[0] - ranks[4] === 4) straight = ranks[0];
    else if (ranks.join() === '12,3,2,1,0') straight = 3;
  }
  const cnt = new Map<number, number>();
  ranks.forEach((r) => cnt.set(r, (cnt.get(r) || 0) + 1));
  const groups = [...cnt.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const gr = groups.map((g) => g[0]);
  if (straight >= 0 && flush) return [8, straight];
  if (groups[0][1] === 4) return [7, ...gr];
  if (groups[0][1] === 3 && groups[1][1] === 2) return [6, ...gr];
  if (flush) return [5, ...ranks];
  if (straight >= 0) return [4, straight];
  if (groups[0][1] === 3) return [3, ...gr];
  if (groups[0][1] === 2 && groups[1][1] === 2) return [2, ...gr];
  if (groups[0][1] === 2) return [1, ...gr];
  return [0, ...ranks];
}
const cmp = (a: number[], b: number[]) => { for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (a[i] ?? -1) - (b[i] ?? -1); if (d) return d; } return 0; };
function best(cs: number[]): number[] {
  let b: number[] | null = null;
  const n = cs.length;
  for (let a = 0; a < n; a++) for (let c = a + 1; c < n; c++) {
    const five = cs.filter((_, i) => i !== a && i !== c);
    if (n === 5) { return score5(cs); }
    const s = score5(n === 7 ? five : cs.filter((_, i) => i !== a)); // n==6 handled below
    if (!b || cmp(s, b) > 0) b = s;
  }
  return b!;
}
function best6(cs: number[]) { let b: number[] | null = null; for (let a = 0; a < 6; a++) { const s = score5(cs.filter((_, i) => i !== a)); if (!b || cmp(s, b) > 0) b = s; } return b!; }
const ref = (cs: number[]) => (cs.length === 7 ? best(cs) : cs.length === 6 ? best6(cs) : score5(cs));

const r = rng(42);
function deal(k: number) { const s = new Set<number>(); while (s.size < k) s.add((r() * 52) | 0); return [...s]; }
// Biased deal to over-sample flushes / straights / boats: restrict to few ranks or suits
function dealBiased(k: number) {
  const mode = (r() * 3) | 0;
  const s = new Set<number>();
  while (s.size < k) {
    let c = (r() * 52) | 0;
    if (mode === 0) c = ((((r() * 6) | 0) + (((r() * 2) | 0) ? 8 : 0)) % 13 << 2) | ((r() * 4) | 0); // few ranks incl. A-5 / 9-A
    if (mode === 1) c = (((r() * 13) | 0) << 2) | ((r() * 2) | 0); // 2 suits
    if (mode === 2) c = (((r() * 5) | 0) << 2) | ((r() * 4) | 0); // ranks 2..6 -> wheels/boats
    s.add(c);
  }
  return [...s];
}

let pairs = 0, mismatches = 0;
const catMismatch: string[] = [];
const catCount = new Array(9).fill(0);
for (let t = 0; t < 120000; t++) {
  const k = [5, 6, 7][t % 3];
  const a = t % 2 ? deal(k) : dealBiased(k);
  const b = t % 2 ? deal(k) : dealBiased(k);
  const ea = evaluate(a), eb = evaluate(b);
  const ra = ref(a), rb = ref(b);
  catCount[ea >> 20]++;
  if ((ea >> 20) !== ra[0] && catMismatch.length < 5) catMismatch.push(`${a} lib=${categoryOf(ea)} ref=${ra[0]}`);
  const s1 = Math.sign(ea - eb), s2 = Math.sign(cmp(ra, rb));
  pairs++;
  if (s1 !== s2) { mismatches++; if (mismatches < 6) console.log('ORDER MISMATCH', a, b, ea, eb, ra, rb); }
}
console.log('pairs compared', pairs, 'order mismatches', mismatches, 'category mismatches sample', catMismatch);
console.log('category histogram (lib)', catCount);

const ev = (s: string) => evaluate(parseCards(s));
const checks: [string, string, string][] = [
  // [a, b, expected: '>' '<' '=']
  ['As2d3c4h5s9dJc', '6s2d3c4h5s9dJc', '<'], // wheel < 6-high straight
  ['As2s3s4s5s9dJc', 'KsQsJsTs9s2d3c', '<'], // steel wheel < K-high SF
  ['As2s3s4s5s9dJc', 'AdAhAcAs2c3d4d', '>'], // steel wheel > quads (cards overlap fine for eval)
  ['AsAdAc9h9s9d3c', 'AsAdAc9h9s2d3c', '='], // two trips => AAA99 same as AAA99
  ['KsKdQcQh2s2d3c', 'KsKdQcQh2s2dAc', '<'], // three pairs: kicker A beats 3
  ['KsKdQcQh3s3d2c', 'KsKdQcQh2s2d3c', '='], // three pairs: KKQQ3 both
  ['AsKs9s5s2s3d4d', 'AsKs9s5s2s', '='], // flush beats straight on 7 cards (A-5 straight present) -> flush same
  ['AsKs9s5s2s3d4d', '9d8c7h6s5c2d2h', '>'],
  ['AsKsQs8s6s5s2s', 'AsKsQs8s6s', '='], // 7-card flush takes top 5
  ['AhAs8d8c7h7s2c', 'AhAs8d8c7h7sKc', '<'],
  ['QsQdQcJsJdJh2c', 'QsQdQcJsJd', '='],
  ['7s7d7c7hAsKdQc', '7s7d7c7hAs2c3d', '='], // quads kicker A both
  ['7s7d7c7hKsKdQc', '7s7d7c7hAs2c3d', '<'],
];
let fails = 0;
for (const [a, b, exp] of checks) {
  const d = Math.sign(ev(a) - ev(b));
  const got = d > 0 ? '>' : d < 0 ? '<' : '=';
  if (got !== exp) { fails++; console.log('FAIL', a, exp, b, 'got', got); }
}
console.log('crafted checks', checks.length, 'fails', fails);
