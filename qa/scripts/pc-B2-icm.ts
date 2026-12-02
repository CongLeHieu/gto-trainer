// Poker-critic B-2: independent checks of src/lib/icm.ts. Run: npx vite-node qa/scripts/pc-B2-icm.ts [section]
// Sections: brute, field, mc, uneven, merged, sat, pko (default: all).
import { icm, icmEquity, bubbleFactor, bubbleFactorMatrix, icmReport, bountyBuyIns, riskPremiumFromBf, MATRIX_STATE_BUDGET } from '../../src/lib/icm';
import { generatePayouts, PAYOUT_CURVES, satellitePayouts, smallFieldPayouts } from '../../src/lib/tournament';
import { rng } from '../../src/lib/cards';

const only = process.argv[2];
const run = (name: string) => !only || only === name;
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
const f = (x: number, d = 4) => x.toFixed(d);

// Independent oracle 1: permutation recursion (n ≤ 9).
function perm(stacks: number[], pay: number[]): number[] {
  const n = stacks.length, eq = Array(n).fill(0);
  const rec = (left: number[], place: number, prob: number) => {
    if (!left.length || place >= pay.length) return;
    const tot = sum(left.map((i) => stacks[i]));
    for (const i of left) { const p = prob * stacks[i] / tot; eq[i] += p * pay[place]; rec(left.filter((x) => x !== i), place + 1, p); }
  };
  rec([...Array(n).keys()], 0, 1);
  return eq;
}
// Independent oracle 2: memoised "remaining set" recursion (value = expected payout of i given remaining set), n ≤ 16.
function memo(stacks: number[], pay: number[]): number[] {
  const n = stacks.length, full = (1 << n) - 1;
  const cache = new Map<number, number[]>();
  const go = (rem: number): number[] => { // equity vector given players in rem fight for places n-popcount(rem)..
    const c = cache.get(rem); if (c) return c;
    let pc = 0; for (let i = 0; i < n; i++) if (rem >> i & 1) pc++;
    const place = n - pc; const out = Array(n).fill(0);
    if (pc === 0 || place >= pay.length) { cache.set(rem, out); return out; }
    let tot = 0; for (let i = 0; i < n; i++) if (rem >> i & 1) tot += stacks[i];
    for (let i = 0; i < n; i++) if (rem >> i & 1) {
      const p = stacks[i] / tot; const sub = go(rem & ~(1 << i));
      out[i] += p * pay[place]; for (let k = 0; k < n; k++) out[k] += p * sub[k];
    }
    cache.set(rem, out); return out;
  };
  return go(full);
}
// Independent oracle 3: exponential-race MC (own PRNG, common random numbers across calls with same seed).
function mc(stacks: number[], pay: number[], S: number, seed: number, watch: number[]): { mean: number[]; se: number[] } {
  let s = seed >>> 0;
  const rnd = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const n = stacks.length; const sums = watch.map(() => 0), sq = watch.map(() => 0);
  const keys = new Float64Array(n);
  for (let r = 0; r < S; r++) {
    for (let i = 0; i < n; i++) keys[i] = -Math.log(1 - rnd()) / stacks[i];
    watch.forEach((w, wi) => { let place = 0; const kw = keys[w]; for (let i = 0; i < n; i++) if (keys[i] < kw) place++; const v = pay[place] ?? 0; sums[wi] += v; sq[wi] += v * v; });
  }
  return { mean: sums.map((x) => x / S), se: sums.map((x, i) => Math.sqrt(Math.max(0, sq[i] / S - (x / S) ** 2) / S)) };
}
const maxDiff = (a: number[], b: number[]) => Math.max(...a.map((x, i) => Math.abs(x - b[i])));
function bfOracle(stacks: number[], pay: number[], i: number, j: number, eqf = memo) {
  const x = Math.min(stacks[i], stacks[j]);
  const w = stacks.slice(); w[i] += x; w[j] -= x; const l = stacks.slice(); l[i] -= x; l[j] += x;
  // busted player: last place among n (pay[n-1])
  const ev = (s: number[]) => { const alive = s.map((v, k) => [v, k]).filter(([v]) => v > 0); const e = eqf(alive.map(([v]) => v), pay); const idx = alive.findIndex(([, k]) => k === i); return idx >= 0 ? e[idx] : (pay[s.length - 1] ?? 0); };
  const b = ev(stacks); return (b - ev(l)) / (ev(w) - b);
}

if (run('brute')) {
  console.log('== brute: exact DP vs independent oracles ==');
  console.log('5000/3000/2000 @50/30/20:', icmEquity([5000, 3000, 2000], [.5, .3, .2]).map((x) => f(x, 5)).join(' '), ' perm:', perm([5000, 3000, 2000], [.5, .3, .2]).map((x) => f(x, 5)).join(' '));
  const r = rng(7); let worst = 0;
  for (let t = 0; t < 200; t++) {
    const n = 2 + (t % 8); const st = Array.from({ length: n }, () => 0.5 + r() * 60);
    const k = 1 + Math.floor(r() * n); const raw = Array.from({ length: k }, () => r()).sort((a, b) => b - a); const p = raw.map((x) => x / sum(raw) * 0.97);
    worst = Math.max(worst, maxDiff(icmEquity(st, p), perm(st, p)));
  }
  console.log('random n=2..9, 200 cases, max |DP − permutation| =', worst.toExponential(2));
  const st14 = [31, 2, 17, 9, 44, 5, 12, 26, 3, 8, 15, 21, 1, 38], p14 = generatePayouts(1000, PAYOUT_CURVES.top15).slice(0, 14);
  console.log('n=14 vs memo oracle:', maxDiff(icmEquity(st14, p14), memo(st14, p14)).toExponential(2));
  // table + field (field players explicit in the oracle)
  let wf = 0;
  for (let t = 0; t < 60; t++) {
    const tn = 2 + (t % 5), m = 1 + (t % 7); const st = Array.from({ length: tn }, () => 1 + r() * 40); const so = 1 + r() * 40;
    const k = 1 + Math.floor(r() * (tn + m)); const raw = Array.from({ length: k }, () => r()).sort((a, b) => b - a); const p = raw.map((x) => x / sum(raw));
    const res = icm(st, p, { count: m, stack: so }); const o = memo([...st, ...Array(m).fill(so)], p);
    wf = Math.max(wf, maxDiff(res.equity, o.slice(0, tn)), Math.abs(res.groupEach[0] - o[tn]));
  }
  console.log('table+field exact vs explicit-field oracle (60 cases): max diff =', wf.toExponential(2));
  // bubble factors
  let wb = 0;
  for (let t = 0; t < 60; t++) {
    const n = 3 + (t % 6); const st = Array.from({ length: n }, () => 1 + Math.floor(r() * 40)); const p = smallFieldPayouts(n <= 6 ? 10 : 18);
    const i = t % n, j = (t + 1) % n; const a = bubbleFactor(st, p, i, j), b = bfOracle(st, p.slice(0, n), i, j);
    if (Number.isFinite(a) && Number.isFinite(b)) wb = Math.max(wb, Math.abs(a - b) / b);
  }
  console.log('bubbleFactor vs oracle (60 cases) max rel diff =', wb.toExponential(2));
  // classic SNG bubble references (4 left, 50/30/20)
  for (const st of [[2500, 2500, 2500, 2500], [5000, 2500, 1500, 1000], [4000, 3000, 2000, 1000]]) {
    const p = [.5, .3, .2]; const m = bubbleFactorMatrix(st, p).bf;
    console.log('SNG bubble', st.join('/'), 'eq', icmEquity(st, p).map((x) => f(x)).join(' '), ' BF row0', m[0].map((x) => f(x, 2)).join(' '), ' BF col0 (others vs leader)', m.map((rw) => f(rw[0], 2)).join(' '));
  }
}

if (run('mc')) {
  console.log('== mc: Monte Carlo vs exact ==');
  const r = rng(3); const st = Array.from({ length: 18 }, () => 1 + r() * 50); const p = generatePayouts(200, PAYOUT_CURVES.top10).slice(0, 18);
  const ex = icmEquity(st, p, { method: 'exact' });
  for (const S of [undefined, 20000, 200000]) {
    const m = icm(st, p, undefined, { method: 'montecarlo', samples: S, seed: 11 });
    const z = Math.max(...m.equity.map((x, i) => Math.abs(x - ex[i]))) / m.stdErr;
    console.log(`n=18 samples=${m.samples}: max|err|=${f(maxDiff(m.equity, ex), 5)} reported stdErr(max)=${f(m.stdErr, 5)} worst z≈${f(z, 2)}  sum=${f(sum(m.equity), 5)} vs ${f(sum(p), 5)}`);
  }
  // default sample counts for big plain lists
  for (const n of [50, 200, 1000, 5000]) {
    const st2 = Array.from({ length: n }, () => 1 + r() * 50); const p2 = generatePayouts(n * 7, PAYOUT_CURVES.top15).slice(0, n);
    const t0 = performance.now(); const m = icm(st2, p2); const ms = performance.now() - t0;
    const big = st2.indexOf(Math.max(...st2));
    console.log(`plain n=${n}: default samples=${m.samples}, stdErr=${f(m.stdErr * 100, 3)}% pool, chip leader eq=${f(m.equity[big] * 100, 3)}% → rel SE ≈ ${f(m.stdErr / m.equity[big] * 100, 1)}%, ${ms.toFixed(0)} ms`);
  }
}

// Realistic MTT bubble: 1000 entries top10 (100 paid), 101 left, avg 30bb. Hero table of 8 with uneven stacks, field of 93 uneven.
function lognormStacks(n: number, mean: number, cv: number, seed: number) {
  const r = rng(seed); const sg = Math.sqrt(Math.log(1 + cv * cv)); const mu = Math.log(mean) - sg * sg / 2;
  const out = Array.from({ length: n }, () => { const u = 1 - r(), v = r(); return Math.exp(mu + sg * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)); });
  const sc = mean * n / sum(out); return out.map((x) => Math.max(1, x * sc));
}
if (run('uneven')) {
  console.log('== uneven: "rest of field at average stack" vs explicit uneven field (independent MC, 800k samples (200k for 1501 left), CRN) ==');
  for (const [N, curve, left] of [[1000, 'top10', 101], [1000, 'top10', 110], [200, 'top15', 31], [10000, 'top15', 1501]] as const) {
    const pay = generatePayouts(N, PAYOUT_CURVES[curve]).slice(0, left);
    const table = [8, 45, 22, 14, 60, 30, 11, 26];
    const m = left - table.length; const field = lognormStacks(m, 30, 0.8, 5);
    const fieldAvg = sum(field) / m;
    const all = [...table, ...field];
    const approx = icm(table, pay, { count: m, stack: fieldAvg });
    const S = left > 500 ? 200000 : 800000;
    const ex = mc(all, pay, S, 99, [0, 1, 2, 3]);
    console.log(`N=${N} ${curve} paid=${pay.length}… ${left} left, field CV 0.8 (min ${f(Math.min(...field), 1)}bb, ${field.filter((x) => x < 10).length} players <10bb): avg=${f(fieldAvg, 1)}`);
    console.log(`  hero 8bb eq: avg-field ${f(approx.equity[0] * 100, 4)}%  explicit ${f(ex.mean[0] * 100, 4)}% ±${f(ex.se[0] * 100, 4)}   min-cash ${f(pay[pay.length - 1] * 100, 4)}%`);
    // bubble factors: hero(0, 8bb) vs 45bb; 22bb (2) vs 45bb (1); 14bb (3) vs 22bb(2)
    for (const [i, j] of [[0, 1], [2, 1], [3, 2], [1, 2]]) {
      const bA = bubbleFactor(table, pay, i, j, { count: m, stack: fieldAvg }, { stateBudget: 1 << 26 });
      const x = Math.min(all[i], all[j]); const w = all.slice(); w[i] += x; w[j] -= x; const l = all.slice(); l[i] -= x; l[j] += x;
      const base = mc(all, pay, S, 99, [i]).mean[0], win = mc(w, pay, S, 99, [i]).mean[0];
      const lose = l[i] > 0 ? mc(l, pay, S, 99, [i]).mean[0] : (pay[left - 1] ?? 0);
      console.log(`  BF ${table[i]}bb vs ${table[j]}bb: avg-field ${f(bA, 3)}  explicit-field ${f((base - lose) / (win - base), 3)}`);
    }
  }
}

if (run('merged')) {
  console.log('== merged: bubble-factor matrix approximation vs exact (default MATRIX_STATE_BUDGET =', MATRIX_STATE_BUDGET, ') ==');
  for (const [N, left] of [[10000, 1501], [10000, 1200], [5000, 751]] as const) {
    const pay = generatePayouts(N, PAYOUT_CURVES.top15).slice(0, left);
    const table = [8, 45, 22, 14, 60, 30, 11, 26, 35]; const others = { count: left - 9, stack: 30 };
    const rep = icmReport({ stacks: table, payouts: pay, others });
    const ex = bubbleFactorMatrix(table, pay, others, { stateBudget: 1 << 26 });
    let worst = 0, at = '';
    for (let i = 0; i < 9; i++) for (let j = 0; j < 9; j++) if (i !== j) { const d = Math.abs(rep.matrix.bf[i][j] - ex.bf[i][j]); if (d > worst) { worst = d; at = `${table[i]}v${table[j]}: ${f(rep.matrix.bf[i][j], 3)} vs ${f(ex.bf[i][j], 3)}`; } }
    console.log(`N=${N} ${left} left (paid ${pay.length}): report matrix method=${rep.matrix.method} equity method=${rep.method}; worst |ΔBF|=${f(worst, 4)} (${at})`);
  }
  // force merged on a small final-table bubble to show what the approximation does when the field is NOT large
  const pay = smallFieldPayouts(45); const table = [8, 45, 22, 14, 60, 30, 11, 26];
  const ex = icm(table, pay, { count: 1, stack: 30 }); const mg = icm(table, pay, { count: 1, stack: 30 }, { stateBudget: 1 });
  console.log('forced merged on 9-left (small field): max |Δeq| =', f(maxDiff(ex.equity, mg.equity) * 100, 3), '% pool');
}

if (run('sat')) {
  console.log('== sat: satellite bubble ==');
  const pay = satellitePayouts(10);
  for (const st of [[30, 25, 20, 15, 10, 8, 5, 3, 2, 1.5, 0.5].map((x) => x * 10), Array(11).fill(20)]) {
    const eq = icmEquity(st, pay); const bf = bubbleFactorMatrix(st, pay).bf;
    console.log('stacks', st.join('/'), '\n  eq% ', eq.map((x) => f(x * 100, 2)).join(' '));
    console.log('  BF big(0) vs 2nd(1):', f(bf[0][1], 2), ' 2nd vs leader:', f(bf[1][0], 2), ' mid(4) vs shortest(10):', f(bf[4][10], 2), ' shortest vs leader:', f(bf[10][0], 2), ' RP shortest:', f(riskPremiumFromBf(bf[10][0]) * 100, 1) + '%');
  }
  // Satellite with field: 100 entries, 10 seats, 11 left; seat value
  const rep = icmReport({ stacks: [40, 5, 20, 12, 30, 8, 25, 10, 15], payouts: satellitePayouts(10), others: { count: 2, stack: 15 } });
  console.log('9-table + 2 others, 10 seats: BF 40 vs 5 =', f(rep.matrix.bf[0][1], 2), ' 5 vs 40 =', f(rep.matrix.bf[1][0], 2), ' eq40=', f(rep.equity[0] * 100, 3));
}

if (run('pko')) {
  console.log('== pko ==');
  console.log('bountyBuyIns(units=2, share=0.5) =', bountyBuyIns(2, 0.5), '(head value in buy-ins; cash collected on bust in PKO = half of it =', bountyBuyIns(2, 0.5) * 0.5, ')');
}
